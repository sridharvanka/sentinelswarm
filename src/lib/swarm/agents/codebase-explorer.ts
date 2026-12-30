import { isStepCount, Output, tool, ToolLoopAgent } from 'ai';
import { z } from 'zod';
import { searchLongTermMemory } from '@/lib/memory/vector-store';
import {
  gitBlameFile,
  gitLogRepo,
  listRepoFiles,
  readRepoFile,
  searchRepoCode,
} from '@/lib/repo/git';
import { extractTokenCount, getAgentModelProfiles, resolveLanguageModel } from '../models';
import type { AdrHit, ExplorerFindings, SwarmTicketState } from '../types';
import type { EmitFn, TriageOutput } from './tech-lead';

const ExplorerOutputSchema = z.object({
  summary: z.string(),
  suspected_commit: z.string(),
  blame_info: z.string(),
  related_types: z.string(),
});

export async function runCodebaseExplorer(
  state: SwarmTicketState,
  triage: TriageOutput,
  emit: EmitFn,
  apiKeyOverride?: string
): Promise<{ findings: ExplorerFindings; suspectedCommit: string; tokens: number }> {
  const profile = getAgentModelProfiles().codebase_explorer;
  const filesRead = new Set<string>();
  const recentCommits: string[] = [];
  let retrievedAdrs: AdrHit[] = [];

  emit({
    agent: 'codebase_explorer',
    type: 'status',
    title: 'Exploring codebase, git blame & ADR memory (read-only)',
    detail: `Model: ${profile.modelId} — inspecting ${triage.target_file}`,
  });

  const agent = new ToolLoopAgent({
    model: resolveLanguageModel(profile.modelId, apiKeyOverride),
    instructions: `You are the Codebase Explorer agent (READ-ONLY permissions).
Your job:
1. Read the failing source file and its related type definitions (e.g. src/types/checkout.ts).
2. Run gitBlame and gitLog on the failing file to identify the suspected commit.
3. Search the long-term memory ADR/post-mortem index using searchAdrs to retrieve relevant engineering conventions.
4. Inspect existing tests for the failing service to understand test setup patterns.
Be thorough but concise — stop once you have read the relevant files, blame, and ADRs.`,
    stopWhen: isStepCount(9),
    output: Output.object({ schema: ExplorerOutputSchema }),
    tools: {
      listFiles: tool({
        description: 'List files in the target repository (optionally filtered by prefix like "src/" or "tests/").',
        inputSchema: z.object({ prefix: z.string().optional() }),
        execute: async ({ prefix }) => {
          emit({
            agent: 'codebase_explorer',
            type: 'tool_call',
            title: `listFiles(${prefix ?? 'all'})`,
          });
          return { files: await listRepoFiles(prefix) };
        },
      }),
      readFile: tool({
        description: 'Read a source or test file from the repository (read-only).',
        inputSchema: z.object({ path: z.string() }),
        execute: async ({ path }) => {
          emit({
            agent: 'codebase_explorer',
            type: 'tool_call',
            title: `readFile(${path})`,
          });
          try {
            const content = await readRepoFile(path);
            filesRead.add(path);
            return { path, content };
          } catch (err) {
            return { error: err instanceof Error ? err.message : 'File not found' };
          }
        },
      }),
      searchCode: tool({
        description: 'Search for a symbol or string across the repository.',
        inputSchema: z.object({ query: z.string() }),
        execute: async ({ query }) => {
          emit({
            agent: 'codebase_explorer',
            type: 'tool_call',
            title: `searchCode("${query}")`,
          });
          return { matches: await searchRepoCode(query) };
        },
      }),
      gitBlame: tool({
        description: 'Run git blame on a source file around a target line number.',
        inputSchema: z.object({
          path: z.string(),
          line: z.number().optional(),
        }),
        execute: async ({ path, line }) => {
          emit({
            agent: 'codebase_explorer',
            type: 'tool_call',
            title: `gitBlame(${path}${line ? `:${line}` : ''})`,
          });
          return gitBlameFile(path, line);
        },
      }),
      gitLog: tool({
        description: 'View recent git commits for the repository or a specific file.',
        inputSchema: z.object({ path: z.string().optional() }),
        execute: async ({ path }) => {
          emit({
            agent: 'codebase_explorer',
            type: 'tool_call',
            title: `gitLog(${path ?? 'repo'})`,
          });
          const commits = await gitLogRepo(path, 6);
          commits.forEach((c) => {
            if (!recentCommits.includes(c)) recentCommits.push(c);
          });
          return { commits };
        },
      }),
      searchAdrs: tool({
        description: 'Query the vector index of Architecture Decision Records (ADRs) and past post-mortems.',
        inputSchema: z.object({ query: z.string() }),
        execute: async ({ query }) => {
          emit({
            agent: 'codebase_explorer',
            type: 'tool_call',
            title: `searchAdrs("${query}")`,
          });
          const res = await searchLongTermMemory(query, 3);
          retrievedAdrs = res.hits;
          return res;
        },
      }),
    },
  });

  const result = await agent.generate({
    prompt: `Investigate production incident ${state.issue_id}:
- Error: ${state.crash_context.error}
- Target file: ${triage.target_file}${triage.target_line ? `:${triage.target_line}` : ''}
- Stack trace:\n${state.crash_context.stack_trace}
- Request payload:\n${JSON.stringify(state.crash_context.request_payload ?? {}, null, 2)}
- Supervisor instructions: ${triage.explorer_instructions}`,
  });

  // Ensure ADR memory is always queried even if model skipped calling searchAdrs
  if (retrievedAdrs.length === 0) {
    const fallbackMem = await searchLongTermMemory(
      `${state.crash_context.error} ${triage.target_file}`,
      3
    );
    retrievedAdrs = fallbackMem.hits;
  }

  const tokens = extractTokenCount(result.totalUsage);
  const suspectedCommit =
    result.output.suspected_commit || state.crash_context.suspected_commit || 'a8f31c9';

  const findings: ExplorerFindings = {
    summary: result.output.summary,
    files_read: Array.from(filesRead),
    blame_info: result.output.blame_info,
    recent_commits: recentCommits.length ? recentCommits : await gitLogRepo(undefined, 5),
    related_types: result.output.related_types,
    adrs_retrieved: retrievedAdrs,
  };

  emit({
    agent: 'codebase_explorer',
    type: 'handoff',
    title: `Context mapped (${findings.files_read.length} files, ${findings.adrs_retrieved.length} ADRs) → Repro & Test Agent`,
    detail: `Suspected commit ${suspectedCommit}: ${findings.summary.slice(0, 220)}`,
    metadata: { tokens, suspectedCommit, adrs: findings.adrs_retrieved.map((a) => a.id) },
  });

  return { findings, suspectedCommit, tokens };
}
