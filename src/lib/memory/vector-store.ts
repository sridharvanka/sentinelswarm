import { cosineSimilarity, embed, embedMany } from 'ai';
import { getSql } from '@/lib/db/store';
import { listRepoFiles, readRepoFile } from '@/lib/repo/git';
import { resolveEmbeddingModel, hasAiGatewayAuth } from '@/lib/swarm/models';
import type { AdrHit } from '@/lib/swarm/types';

export interface KnowledgeDoc {
  id: string;
  title: string;
  kind: 'adr' | 'postmortem';
  path: string;
  content: string;
  embedding?: number[];
}

interface CachedMemoryIndex {
  mode: 'ai-embeddings' | 'lexical-vector';
  docs: KnowledgeDoc[];
}

let _memoryCache: CachedMemoryIndex | null = null;
let _pgvectorChecked = false;
let _pgvectorAvailable = false;

function extractTitle(content: string, fallback: string): string {
  const line = content.split('\n').find((l) => l.startsWith('# '));
  return line ? line.replace(/^#\s+/, '').trim() : fallback;
}

/**
 * Deterministic hashed bag-of-words / trigram vector (256 dims) used as a zero-key
 * fallback so ADR vector search still works locally even before AI Gateway keys are configured.
 */
function lexicalVector(text: string, dims = 256): number[] {
  const vec = new Array<number>(dims).fill(0);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  for (const token of tokens) {
    let hash = 2166136261;
    for (let i = 0; i < token.length; i++) {
      hash ^= token.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const idx = Math.abs(hash) % dims;
    vec[idx] += 1;
  }

  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vec.map((v) => v / norm);
}

async function loadRawKnowledgeDocs(): Promise<KnowledgeDoc[]> {
  const docPaths = await listRepoFiles('docs/');
  const docs: KnowledgeDoc[] = [];

  for (const docPath of docPaths) {
    if (!docPath.endsWith('.md')) continue;
    const content = await readRepoFile(docPath);
    const id = docPath.split('/').pop()?.replace(/\.md$/, '') || docPath;
    docs.push({
      id,
      title: extractTitle(content, id),
      kind: docPath.includes('postmortem') ? 'postmortem' : 'adr',
      path: docPath,
      content,
    });
  }

  return docs;
}

async function trySyncPgVector(docs: KnowledgeDoc[]): Promise<void> {
  const sql = getSql();
  if (!sql) return;

  try {
    if (!_pgvectorChecked) {
      await sql`CREATE EXTENSION IF NOT EXISTS vector`;
      await sql`
        CREATE TABLE IF NOT EXISTS knowledge_docs (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          kind TEXT NOT NULL,
          path TEXT NOT NULL,
          content TEXT NOT NULL,
          embedding vector(1536),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      _pgvectorAvailable = true;
      _pgvectorChecked = true;
    }

    if (!_pgvectorAvailable) return;

    for (const doc of docs) {
      if (!doc.embedding || doc.embedding.length !== 1536) continue;
      const vectorLiteral = `[${doc.embedding.join(',')}]`;
      await sql`
        INSERT INTO knowledge_docs (id, title, kind, path, content, embedding, updated_at)
        VALUES (${doc.id}, ${doc.title}, ${doc.kind}, ${doc.path}, ${doc.content}, ${vectorLiteral}::vector, NOW())
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          content = EXCLUDED.content,
          embedding = EXCLUDED.embedding,
          updated_at = NOW()
      `;
    }
  } catch {
    // Gracefully fall back to in-memory cosine similarity if pgvector extension isn't enabled
    _pgvectorChecked = true;
    _pgvectorAvailable = false;
  }
}

export async function getKnowledgeIndex(forceRefresh = false): Promise<CachedMemoryIndex> {
  if (_memoryCache && !forceRefresh) {
    return _memoryCache;
  }

  const docs = await loadRawKnowledgeDocs();

  if (hasAiGatewayAuth() && docs.length > 0) {
    try {
      const { embeddings } = await embedMany({
        model: resolveEmbeddingModel(),
        values: docs.map((d) => `${d.title}\n\n${d.content}`),
      });
      docs.forEach((doc, idx) => {
        doc.embedding = embeddings[idx];
      });
      await trySyncPgVector(docs);
      _memoryCache = { mode: 'ai-embeddings', docs };
      return _memoryCache;
    } catch {
      // Fallback to deterministic lexical vectors if gateway embedding call fails
    }
  }

  docs.forEach((doc) => {
    doc.embedding = lexicalVector(`${doc.title} ${doc.content}`);
  });
  _memoryCache = { mode: 'lexical-vector', docs };
  return _memoryCache;
}

export async function searchLongTermMemory(
  query: string,
  topK = 3
): Promise<{ mode: 'ai-embeddings' | 'lexical-vector'; hits: AdrHit[] }> {
  const index = await getKnowledgeIndex();

  let queryEmbedding: number[];
  if (index.mode === 'ai-embeddings' && hasAiGatewayAuth()) {
    try {
      const res = await embed({
        model: resolveEmbeddingModel(),
        value: query,
      });
      queryEmbedding = res.embedding;
    } catch {
      queryEmbedding = lexicalVector(query);
    }
  } else {
    queryEmbedding = lexicalVector(query);
  }

  // If pgvector is populated with 1536-dim embeddings, execute native Postgres vector search
  const sql = getSql();
  if (sql && _pgvectorAvailable && queryEmbedding.length === 1536) {
    try {
      const vectorLiteral = `[${queryEmbedding.join(',')}]`;
      const rows = await sql`
        SELECT id, title, path, content, 1 - (embedding <=> ${vectorLiteral}::vector) AS score
        FROM knowledge_docs
        ORDER BY embedding <=> ${vectorLiteral}::vector
        LIMIT ${topK}
      `;
      return {
        mode: 'ai-embeddings',
        hits: rows.map((r) => ({
          id: String(r.id),
          title: String(r.title),
          path: String(r.path),
          score: Number(Number(r.score).toFixed(3)),
          excerpt: String(r.content).slice(0, 420),
        })),
      };
    } catch {
      // Fall through to in-memory cosine similarity
    }
  }

  const scored = index.docs
    .map((doc) => {
      const docVec =
        doc.embedding && doc.embedding.length === queryEmbedding.length
          ? doc.embedding
          : lexicalVector(`${doc.title} ${doc.content}`, queryEmbedding.length);
      const score = cosineSimilarity(queryEmbedding, docVec);
      return {
        id: doc.id,
        title: doc.title,
        path: doc.path,
        score: Number(score.toFixed(3)),
        excerpt: doc.content.slice(0, 420),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  return { mode: index.mode, hits: scored };
}

export async function listAllKnowledgeDocs(): Promise<{
  mode: 'ai-embeddings' | 'lexical-vector';
  docs: Array<Omit<KnowledgeDoc, 'embedding'>>;
}> {
  const index = await getKnowledgeIndex();
  return {
    mode: index.mode,
    docs: index.docs.map(({ embedding: _e, ...rest }) => rest),
  };
}
