import { generateText, Output } from 'ai';
import { z } from 'zod';
import { extractTokenCount, getAgentModelProfiles, resolveLanguageModel } from '../models';
import type { SwarmEvent, SwarmTicketState } from '../types';

export type EmitFn = (event: Omit<SwarmEvent, 'id' | 'timestamp'>) => void;

const TriageSchema = z.object({
  normalized_service: z.string(),
  target_file: z.string(),
  target_line: z.number().nullable(),
  error_summary: z.string(),
  hypothesis: z.string(),
  explorer_instructions: z.string(),
});

export type TriageOutput = z.infer<typeof TriageSchema>;

export async function runTechLeadTriage(
  state: SwarmTicketState,
  emit: EmitFn,
  apiKeyOverride?: string
): Promise<{ triage: TriageOutput; tokens: number }> {
  const profile = getAgentModelProfiles().tech_lead;

  emit({
    agent: 'tech_lead',
    type: 'status',
    title: 'Parsing production crash payload & stack trace',
    detail: `Model: ${profile.modelId} — extracting failing frame and scoping Explorer investigation.`,
  });

  const { output, totalUsage } = await generateText({
    model: resolveLanguageModel(profile.modelId, apiKeyOverride),
    output: Output.object({ schema: TriageSchema }),
    system: `You are the Tech Lead (Supervisor) of an automated production bug triage swarm.
Parse the incoming crash payload cleanly. Extract the exact repo-relative source file path (e.g. "src/services/pricing.ts"), line number, concise hypothesis, and focused read-only investigation instructions for the Codebase Explorer.
Remember: enforce the "reproduce before patching" rule — never propose code changes during triage.`,
    prompt: JSON.stringify(
      {
        issue_id: state.issue_id,
        crash_context: state.crash_context,
      },
      null,
      2
    ),
  });

  const tokens = extractTokenCount(totalUsage);

  emit({
    agent: 'tech_lead',
    type: 'handoff',
    title: `Triage complete → dispatching Codebase Explorer`,
    detail: `${output.target_file}${output.target_line ? `:${output.target_line}` : ''} — ${output.hypothesis}`,
    metadata: { tokens, model: profile.modelId },
  });

  return { triage: output, tokens };
}

const PrDraftSchema = z.object({
  title: z.string().describe('Concise PR title under 72 characters'),
  body: z
    .string()
    .describe(
      'Markdown PR description with sections: Crash Summary, Root Cause, Reproduction Test, Minimal Patch, ADR Compliance, and Verification.'
    ),
});

export async function runTechLeadDraftPr(
  state: SwarmTicketState,
  emit: EmitFn,
  apiKeyOverride?: string
): Promise<{ title: string; body: string; tokens: number }> {
  const profile = getAgentModelProfiles().tech_lead;

  emit({
    agent: 'tech_lead',
    type: 'status',
    title: 'Drafting Human-in-the-Loop Pull Request summary',
    detail: `Synthesizing crash context, reproduction test, verified diff, and Security & Style audit.`,
  });

  const { output, totalUsage } = await generateText({
    model: resolveLanguageModel(profile.modelId, apiKeyOverride),
    output: Output.object({ schema: PrDraftSchema }),
    system: `You are the Tech Lead (Supervisor) preparing a ready-to-review Draft PR for a human engineer.
Write a crisp, factual markdown Pull Request body grounded strictly in the observed stack trace, ADR references, passing test verification, and security audit.`,
    prompt: JSON.stringify(
      {
        issue_id: state.issue_id,
        crash_context: {
          service: state.crash_context.service,
          error: state.crash_context.error,
          file: state.crash_context.file,
          line: state.crash_context.line,
          suspected_commit: state.crash_context.suspected_commit,
        },
        reproduction: {
          test_file: state.reproduction.test_file,
          failed_on_main: state.reproduction.failed_on_main,
        },
        patch: {
          files_modified: state.patch.files_modified,
          diff: state.patch.diff,
          repro_test_passed: state.patch.repro_test_passed,
          full_suite_passed: state.patch.full_suite_passed,
          security_review: state.patch.security_review,
          review_summary: state.patch.review_summary,
        },
        adrs: state.explorer_findings?.adrs_retrieved.map((a) => ({
          id: a.id,
          title: a.title,
        })),
        guardrails: state.guardrails,
      },
      null,
      2
    ),
  });

  return {
    title: output.title,
    body: output.body,
    tokens: extractTokenCount(totalUsage),
  };
}
