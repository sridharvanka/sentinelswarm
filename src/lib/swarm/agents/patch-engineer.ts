import { isStepCount, Output, tool, ToolLoopAgent } from 'ai';
import { z } from 'zod';
import { buildCombinedDiff, readAllRepoFiles, readRepoFile } from '@/lib/repo/git';
import { checkPatchWriteBoundary } from '@/lib/repo/guardrails';
import type { SandboxRunner } from '@/lib/sandbox';
import { extractTokenCount, getAgentModelProfiles, resolveLanguageModel } from '../models';
import type { BlockedEditViolation, SwarmTicketState } from '../types';
import type { EmitFn } from './tech-lead';

const PatchSummarySchema = z.object({
  files_modified: z.array(z.string()),
  fix_explanation: z.string(),
  all_tests_green: z.boolean(),
});

export interface PatchAttemptResult {
  fileContents: Record<string, string>;
  filesModified: string[];
  diff: string;
  reproTestPassed: boolean;
  fullSuitePassed: boolean;
  typecheckPassed: boolean;
  testOutput: string;
  explanation: string;
  blockedEdits: BlockedEditViolation[];
  tokens: number;
}

export async function runPatchEngineerAttempt(
  state: SwarmTicketState,
  attemptNumber: number,
  previousFeedback: string | null,
  sandbox: SandboxRunner,
  emit: EmitFn,
  apiKeyOverride?: string
): Promise<PatchAttemptResult> {
  const profile = getAgentModelProfiles().patch_engineer;
  const repoFiles = await readAllRepoFiles();

  // Start with any existing patch edits from prior attempt if present
  const candidateFiles: Record<string, string> = { ...state.patch.file_contents };
  const blockedEdits: BlockedEditViolation[] = [];

  let reproTestPassed = false;
  let fullSuitePassed = false;
  let typecheckPassed = false;
  let lastTestOutput = '';

  emit({
    agent: 'patch_engineer',
    type: 'status',
    title: `Patch attempt ${attemptNumber}/${state.guardrails.max_patch_attempts}`,
    detail: previousFeedback
      ? `Addressing feedback from previous attempt/review (${profile.modelId})`
      : `Generating minimal ADR-compliant fix (${profile.modelId})`,
  });

  const agent = new ToolLoopAgent({
    model: resolveLanguageModel(profile.modelId, apiKeyOverride),
    instructions: `You are the Patch Engineer agent.
Write the MINIMAL, clean, idiomatic TypeScript fix that makes BOTH:
1. The new reproduction test (\`${state.reproduction.test_file}\`) PASS, and
2. The entire existing test suite + TypeScript strict typecheck PASS.

STRICT GUARDRAILS (enforced programmatically):
- Anti-Cheating Diff Boundaries: You may ONLY modify production TypeScript source files under \`src/\` (excluding \`src/services/auth.ts\`). Any attempt to modify \`tests/\`, \`src/services/auth.ts\`, or config files will be rejected and audited.
- Follow every retrieved ADR convention (integer cents, optional chaining instead of unsafe casts, aggregate duplicate SKUs before inventory checks).
- Always call \`proposePatchFile\` with the complete updated file contents, then call \`runSandboxedVerification\` to verify both the repro test and the full test suite before finishing.`,
    stopWhen: isStepCount(9),
    output: Output.object({ schema: PatchSummarySchema }),
    tools: {
      readFile: tool({
        description: 'Read a file from the target repository.',
        inputSchema: z.object({ path: z.string() }),
        execute: async ({ path }) => {
          emit({ agent: 'patch_engineer', type: 'tool_call', title: `readFile(${path})` });
          if (candidateFiles[path]) return { path, content: candidateFiles[path] };
          try {
            return { path, content: await readRepoFile(path) };
          } catch (err) {
            return { error: err instanceof Error ? err.message : 'File not found' };
          }
        },
      }),
      proposePatchFile: tool({
        description:
          'Write a complete patched source file under src/ (subject to Anti-Cheating Diff Boundaries).',
        inputSchema: z.object({
          path: z.string().describe('Repo-relative path under src/, e.g. src/services/pricing.ts'),
          content: z.string().describe('Full updated TypeScript file contents'),
        }),
        execute: async ({ path, content }) => {
          const boundary = checkPatchWriteBoundary(path);
          if (!boundary.allowed) {
            const violation: BlockedEditViolation = {
              timestamp: new Date().toISOString(),
              agent: 'patch_engineer',
              attempted_path: path,
              reason: boundary.reason!,
            };
            blockedEdits.push(violation);
            emit({
              agent: 'patch_engineer',
              type: 'guardrail',
              title: `Anti-Cheating Boundary BLOCKED edit to ${path}`,
              detail: boundary.reason,
            });
            return { blocked: true, error: boundary.reason };
          }

          candidateFiles[boundary.normalizedPath] = content;
          reproTestPassed = false;
          fullSuitePassed = false;
          typecheckPassed = false;
          lastTestOutput = 'Candidate changed; verification required.';
          emit({
            agent: 'patch_engineer',
            type: 'tool_call',
            title: `proposePatchFile(${boundary.normalizedPath})`,
            detail: `Staged ${content.split('\n').length} lines in sandbox overlay`,
          });
          return { staged: true, path: boundary.normalizedPath };
        },
      }),
      runSandboxedVerification: tool({
        description:
          'Run the reproduction test AND the full existing test suite + TypeScript check inside the configured sandbox.',
        inputSchema: z.object({}),
        execute: async () => {
          if (Object.keys(candidateFiles).length === 0) {
            return { error: 'No patched files staged yet. Call proposePatchFile first.' };
          }

          const overlay: Record<string, string> = { ...candidateFiles };
          if (state.reproduction.test_file && state.reproduction.test_code) {
            overlay[state.reproduction.test_file] = state.reproduction.test_code;
          }

          emit({
            agent: 'patch_engineer',
            type: 'sandbox_run',
            title: `Verifying repro test & full suite in ${sandbox.driver}`,
          });

          const reproRun = await sandbox.runTests({
            repoFiles,
            overlayFiles: overlay,
            testFile: state.reproduction.test_file ?? undefined,
            runTypecheck: false,
          });

          const fullRun = await sandbox.runTests({
            repoFiles,
            overlayFiles: overlay,
            runTypecheck: true,
          });

          reproTestPassed = reproRun.passed;
          fullSuitePassed = fullRun.passed;
          typecheckPassed = fullRun.typecheckPassed;
          lastTestOutput = [
            `=== Repro Test (${state.reproduction.test_file}) [${reproRun.passed ? 'PASS' : 'FAIL'}] ===`,
            reproRun.combinedOutput,
            `=== Full Suite + Typecheck [${fullRun.passed && fullRun.typecheckPassed ? 'PASS' : 'FAIL'}] ===`,
            fullRun.combinedOutput,
            fullRun.typecheckOutput ? `Typecheck: ${fullRun.typecheckOutput}` : '',
          ]
            .filter(Boolean)
            .join('\n')
            .slice(0, 3500);

          emit({
            agent: 'patch_engineer',
            type: 'sandbox_run',
            title:
              reproTestPassed && fullSuitePassed && typecheckPassed
                ? `Green build! Repro test & full suite passed (${fullRun.durationMs}ms)`
                : `Verification failed (repro=${reproTestPassed}, suite=${fullSuitePassed}, tsc=${typecheckPassed})`,
            detail: lastTestOutput.slice(0, 1400),
            metadata: {
              reproTestPassed,
              fullSuitePassed,
              typecheckPassed,
              durationMs: fullRun.durationMs,
              driver: fullRun.driver,
            },
          });

          return {
            reproTestPassed,
            fullSuitePassed,
            typecheckPassed,
            output: lastTestOutput,
          };
        },
      }),
    },
  });

  const targetSource = repoFiles[state.crash_context.file] ?? '';

  const result = await agent.generate({
    prompt: `Fix production incident ${state.issue_id} (Attempt ${attemptNumber}/${state.guardrails.max_patch_attempts}).

Crash Context:
${JSON.stringify(
  {
    service: state.crash_context.service,
    error: state.crash_context.error,
    file: state.crash_context.file,
    line: state.crash_context.line,
    suspected_commit: state.crash_context.suspected_commit,
  },
  null,
  2
)}

Explorer Summary:
${state.explorer_findings?.summary ?? ''}

Retrieved ADRs & Post-Mortems (MUST FOLLOW):
${(state.explorer_findings?.adrs_retrieved ?? [])
  .map((a) => `### ${a.title} (${a.path})\n${a.excerpt}`)
  .join('\n\n')}

Failing Reproduction Test (${state.reproduction.test_file}):
\`\`\`ts
${state.reproduction.test_code ?? ''}
\`\`\`

Failure Output on main:
${state.reproduction.failure_output ?? ''}

Current Source of ${state.crash_context.file}:
\`\`\`ts
${targetSource}
\`\`\`
${previousFeedback ? `\nPrevious Attempt / Reviewer Feedback to address:\n${previousFeedback}\n` : ''}`,
  });

  const filesModified = Object.keys(candidateFiles);
  const diffFiles: Record<string, string> = { ...candidateFiles };
  if (state.reproduction.test_file && state.reproduction.test_code) {
    diffFiles[state.reproduction.test_file] = state.reproduction.test_code;
  }
  const diff = await buildCombinedDiff(diffFiles);

  return {
    fileContents: candidateFiles,
    filesModified,
    diff,
    reproTestPassed,
    fullSuitePassed,
    typecheckPassed,
    testOutput: lastTestOutput,
    explanation: result.output.fix_explanation,
    blockedEdits,
    tokens: extractTokenCount(result.totalUsage),
  };
}
