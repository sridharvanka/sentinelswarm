'use client';

import { useEffect, useState } from 'react';
import { BookOpen, Cpu, Loader2, Search, Sparkles } from 'lucide-react';
import type { RoleModelProfile } from '@/lib/swarm/models';

interface KnowledgeDocItem {
  id: string;
  title: string;
  kind: 'adr' | 'postmortem';
  path: string;
  content: string;
}

interface SearchHit {
  id: string;
  title: string;
  path: string;
  score: number;
  excerpt: string;
}

interface MemoryExplorerProps {
  agents: RoleModelProfile[];
  embeddingModel: string;
}

export function MemoryExplorer({ agents, embeddingModel }: MemoryExplorerProps) {
  const [docs, setDocs] = useState<KnowledgeDocItem[]>([]);
  const [mode, setMode] = useState<string>('loading');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    fetch('/api/memory/search')
      .then((r) => r.json())
      .then((data) => {
        setDocs(data.docs ?? []);
        setMode(data.mode ?? 'lexical-vector');
      })
      .catch(() => {});
  }, []);

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) {
      setHits(null);
      return;
    }
    setSearching(true);
    try {
      const res = await fetch(`/api/memory/search?q=${encodeURIComponent(query.trim())}`);
      const data = await res.json();
      setHits(data.hits ?? []);
      setMode(data.mode ?? mode);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Multi-Model Swarm Topology Table */}
      <div className="rounded-xl border border-slate-800/90 bg-[#0b0f17] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Multi-Model AI Gateway Routing Table
            </h2>
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            Embeddings: {embeddingModel}
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-2.5 pr-4">Agent</th>
                <th className="py-2.5 pr-4">Model Profile</th>
                <th className="py-2.5 pr-4">Live AI Gateway Model</th>
                <th className="py-2.5">Scoped Permissions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {agents.map((a) => (
                <tr key={a.role} className="align-top">
                  <td className="py-3 pr-4">
                    <div className="font-semibold text-slate-100">{a.displayName}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{a.responsibility}</div>
                  </td>
                  <td className="py-3 pr-4 text-slate-300">{a.profileLabel}</td>
                  <td className="py-3 pr-4">
                    <span className="rounded border border-cyan-500/30 bg-cyan-950/30 px-2 py-0.5 font-mono text-[11px] text-cyan-200">
                      {a.modelId}
                    </span>
                  </td>
                  <td className="py-3 text-slate-300">{a.permissions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Long-Term Memory Vector Search (ADRs & Post-Mortems) */}
      <div className="rounded-xl border border-slate-800/90 bg-[#0b0f17] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Long-Term Memory — ADR & Post-Mortem Vector Index
            </h2>
          </div>
          <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 font-mono text-[10px] text-slate-300">
            Vector Engine: {mode === 'ai-embeddings' ? 'AI SDK Embeddings + pgvector/cosine' : 'Local Cosine Vector Index'}
          </span>
        </div>

        <form onSubmit={runSearch} className="mt-4 flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Try semantic query: "undefined discountCode guest checkout" or "duplicate SKU stock underflow"'
              className="w-full rounded-lg border border-slate-800 bg-[#07090d] py-2 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Query Index
          </button>
        </form>

        {hits && (
          <div className="mt-4 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
              Top Semantic Matches
            </div>
            {hits.map((hit) => (
              <div
                key={hit.id}
                className="rounded-lg border border-cyan-500/30 bg-cyan-950/15 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-100">{hit.title}</span>
                  <span className="font-mono text-[11px] text-cyan-300">
                    cosine similarity: {hit.score}
                  </span>
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-500">{hit.path}</div>
                <pre className="mt-2 whitespace-pre-wrap font-sans text-xs text-slate-300">
                  {hit.excerpt}
                </pre>
              </div>
            ))}
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
          {docs.map((doc) => (
            <div
              key={doc.id}
              className="rounded-lg border border-slate-800 bg-[#0d1117] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">{doc.title}</span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                    doc.kind === 'postmortem'
                      ? 'bg-rose-950/60 text-rose-300'
                      : 'bg-emerald-950/60 text-emerald-300'
                  }`}
                >
                  {doc.kind}
                </span>
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-500">{doc.path}</div>
              <pre className="mt-2.5 max-h-48 overflow-auto whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-slate-400">
                {doc.content}
              </pre>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
