import { isStepCount, Output, tool, ToolLoopAgent } from 'ai';
import { z } from 'zod';
import { readAllRepoFiles, readRepoFile } from '@/lib/repo/git';
import { checkReproWriteBoundary } from '@/lib/repo/guardrails';
import type { SandboxRunner } from '@/lib/sandbox';
import { extractTokenCount, getAgentModelProfiles, resolveLanguageModel } from '../models';
import type { ExplorerFindings, ReproductionState, SwarmTicketState } from '../types';
import type { EmitFn } from './tech-lead';

const ReproSummarySchema = z.object({
  test_file: z.string(),
  reproduced: z.boolean(),
  explanation: z.string(),
});

export async function runReproAgent(
  state: SwarmTicketState,
  explorer: ExplorerFindings,
  sandbox: SandboxRunner,
  emit: EmitFn,
  apiKeyOverride?: string
): Promise<{
  reproduction: ReproductionState;
  tokens: number;
  blockedAttempt?: { path: string; reason: string };
}> {
  const profile = getAgentModelProfiles().repro_agent;
  const repoFiles = await readAllRepoFiles();

  let bestTestFile: string | null = null;
  let bestTestCode: string | null = null;
  let failedOnMain = false;
  let lastFailureOutput: string | null = null;
  let lastDriver: string | null = sandbox.driver;
  let lastDurationMs: number | null = null;
  let blockedAttempt: { path: string; reason: string } | undefined;

  emit({
    agent: 'repro_agent',
    type: 'status',
    title: 'Writing minimal failing reproduction test (Repro-First Gate)',
    detail: `Model: ${profile.modelId} | Sandbox: ${sandbox.driver}`,
  });

  const agent = new ToolLoopAgent({
    model: resolveLanguageModel(profile.modelId, apiKeyOverride),
    instructions: `You are the Repro & Test Agent.
Your ONLY goal is to write a minimal, deterministic Vitest reproduction test in \`tests/<service>.repro.test.ts\` that:
1. Imports directly from \`../src/services/...\` (matching the exact import style of existing tests in \`tests/\`).
2. Asserts the CORRECT expected production behavior (i.e. that the valid checkout succeeds without throwing the bug, OR throws the domain-expected \`InsufficientInventoryError\` instead of a raw \`RangeError\`).
3. When executed on unmodified \`main\` in the sandbox, FAILS with the exact production bug (e.g., \`TypeError\`, \`RangeError\`, etc.) so that once Patch Engineer fixes the bug, THIS EXACT TEST WILL PASS!

CRITICAL RULES:
- Do NOT write \`expect(() => ...).toThrow(TypeError)\` — that would PASS on buggy \`main\`! Instead assert the expected healthy behavior so the test FAILS on buggy \`main\` and PASSES after the fix!
- You may ONLY write to \`tests/<name>.repro.test.ts\`. Never modify \`src/\` or existing test files.
- Always run \`writeAndRunReproTest\` to verify the test fails on \`main\` with the real production error (not a syntax/import error).`,
    stopWhen: isStepCount(7),
    output: Output.object({ schema: ReproSummarySchema }),
    tools: {
      readFile: tool({
        description: 'Read a file from the target repo to check exact exports, types, or test patterns.',
        inputSchema: z.object({ path: z.string() }),
        execute: async ({ path }) => {
          emit({ agent: 'repro_agent', type: 'tool_call', title: `readFile(${path})` });
          try {
            return { path, content: await readRepoFile(path) };
          } catch (err) {
            return { error: err instanceof Error ? err.message : 'File not found' };
          }
        },
      }),
      writeAndRunReproTest: tool({
        description:
          'Write a reproduction test to tests/<name>.repro.test.ts and run it inside the isolated sandbox against unmodified main.',
        inputSchema: z.object({
          testFile: z.string().describe('Path matching tests/<name>.repro.test.ts'),
          testCode: z.string().describe('Complete TypeScript Vitest test file contents'),
        }),
        execute: async ({ testFile, testCode }) => {
          const check = checkReproWriteBoundary(testFile);
          if (!check.allowed) {
            blockedAttempt = { path: testFile, reason: check.reason! };
            emit({
              agent: 'repro_agent',
              type: 'guardrail',
              title: `Blocked write to ${testFile}`,
              detail: check.reason,
            });
            return { blocked: true, error: check.reason };
          }

          emit({
            agent: 'repro_agent',
            type: 'sandbox_run',
            title: `Running ${check.normalizedPath} on unmodified main (${sandbox.driver})`,
            detail: `Sandbox driver: ${sandbox.driver}`,
          });

          const run = await sandbox.runTests({
            repoFiles,
            overlayFiles: { [check.normalizedPath]: testCode },
            testFile: check.normalizedPath,
            runTypecheck: false,
          });

          const output = run.combinedOutput;
          const isSyntaxOrImportError =
            /SyntaxError|Cannot find module|Failed to load url|Transform failed/i.test(output);

          bestTestFile = check.normalizedPath;
          bestTestCode = testCode;
          lastFailureOutput = output.slice(0, 3000);
          lastDriver = run.driver;
          lastDurationMs = run.durationMs;

          if (!run.passed && !isSyntaxOrImportError &&
              output.includes(state.crash_context.error_name) &&
              output.includes(state.crash_context.error.replace(/^[^:]+:\s*/, ''))) {
            failedOnMain = true;
          } else {
            failedOnMain = false;
          }

          emit({
            agent: 'repro_agent',
            type: 'sandbox_run',
            title: failedOnMain
              ? `Repro confirmed: failed on main (exit ${run.exitCode}, ${run.durationMs}ms)`
              : run.passed
                ? `Repro NOT confirmed: test unexpectedly passed on main!`
                : `Test had syntax/import error — revising`,
            detail: output.slice(0, 1200),
            metadata: {
              exitCode: run.exitCode,
              failedOnMain,
              durationMs: run.durationMs,
              driver: run.driver,
              command: run.command,
            },
          });

          return {
            testFile: check.normalizedPath,
            exitCode: run.exitCode,
            passedOnMain: run.passed,
            failedOnMain,
            isSyntaxOrImportError,
            output: output.slice(0, 2500),
          };
        },
      }),
    },
  });

  const relevantFilesContent: Record<string, string> = {};
  for (const f of explorer.files_read.slice(0, 5)) {
    if (repoFiles[f]) relevantFilesContent[f] = repoFiles[f];
  }
  if (!relevantFilesContent['src/types/checkout.ts'] && repoFiles['src/types/checkout.ts']) {
    relevantFilesContent['src/types/checkout.ts'] = repoFiles['src/types/checkout.ts'];
  }

  const result = await agent.generate({
    prompt: `Write a minimal Vitest reproduction test for incident ${state.issue_id}.

Crash Context:
${JSON.stringify(state.crash_context, null, 2)}

Explorer Findings:
${explorer.summary}

Relevant ADRs:
${explorer.adrs_retrieved.map((a) => `- ${a.title} (${a.path}):\n${a.excerpt}`).join('\n\n')}

Relevant Source Files:
${Object.entries(relevantFilesContent)
  .map(([p, c]) => `--- ${p} ---\n${c}`)
  .join('\n\n')}`,
  });

  const tokens = extractTokenCount(result.totalUsage);

  return {
    reproduction: {
      test_file: bestTestFile,
      test_code: bestTestCode,
      failed_on_main: failedOnMain,
      failure_output: lastFailureOutput,
      sandbox_driver: lastDriver,
      duration_ms: lastDurationMs,
    },
    tokens,
    blockedAttempt,
  };
}
