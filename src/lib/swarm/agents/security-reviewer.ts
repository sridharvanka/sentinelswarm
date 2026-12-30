import { generateText, Output } from 'ai';
import { z } from 'zod';
import { runStaticSecurityAudit } from '@/lib/repo/guardrails';
import { extractTokenCount, getAgentModelProfiles, resolveLanguageModel } from '../models';
import type { ReviewFinding, SwarmTicketState } from '../types';
import type { EmitFn } from './tech-lead';

const ReviewVerdictSchema = z.object({
  verdict: z.enum(['APPROVED', 'CHANGES_REQUESTED']),
  summary: z.string(),
  findings: z.array(
    z.object({
      severity: z.enum(['critical', 'warning', 'info']),
      category: z.enum(['security', 'edge-case', 'style', 'adr-compliance']),
      file: z.string(),
      message: z.string(),
    })
  ),
});

export interface SecurityReviewResult {
  verdict: 'APPROVED' | 'CHANGES_REQUESTED';
  summary: string;
  findings: ReviewFinding[];
  sastPassed: boolean;
  tokens: number;
}

/**
 * Security & Style Reviewer (Context-Isolated Audit Gate):
 * Reads ONLY crash_context, the final unified diff, ADR conventions, and SAST report —
 * never sees failed patch attempts or intermediate debug noise.
 */
export async function runSecurityReviewer(
  state: SwarmTicketState,
  emit: EmitFn,
  apiKeyOverride?: string
): Promise<SecurityReviewResult> {
  const profile = getAgentModelProfiles().security_reviewer;

  emit({
    agent: 'security_reviewer',
    type: 'status',
    title: 'Running SAST static analysis & isolated diff audit',
    detail: `Model: ${profile.modelId} — inspecting diff only (isolated from failed attempts)`,
  });

  // 1. Deterministic SAST scan
  const sast = runStaticSecurityAudit(state.patch.file_contents);

  // 2. LLM Security, Edge-Case & ADR Compliance Audit
  const { output, totalUsage } = await generateText({
    model: resolveLanguageModel(profile.modelId, apiKeyOverride),
    output: Output.object({ schema: ReviewVerdictSchema }),
    system: `You are the Security & Style Reviewer in a production software engineering swarm.
You operate in an ISOLATED audit gate: you only see the crash summary, the final diff, ADR rules, and SAST results.
Audit for:
1. Security regressions (auth bypass, injection, unsafe dynamic code, secret leaks).
2. Edge cases introduced or left unhandled by the patch.
3. Compliance with the team's Architecture Decision Records (ADRs).
4. Clean, minimal TypeScript style (no unsafe casts or test weakening).

Approve ("APPROVED") if the patch cleanly fixes the bug, passes SAST, respects ADRs, and has no critical security/edge-case flaws.
Request changes ("CHANGES_REQUESTED") ONLY if there is a genuine security flaw, broken edge case, SAST failure, or ADR violation.`,
    prompt: JSON.stringify(
      {
        crash_context: {
          service: state.crash_context.service,
          error: state.crash_context.error,
          file: state.crash_context.file,
          line: state.crash_context.line,
        },
        files_modified: state.patch.files_modified,
        diff: state.patch.diff,
        sast_report: sast,
        typecheck_passed: state.patch.typecheck_passed,
        adr_rules: (state.explorer_findings?.adrs_retrieved ?? []).map((a) => ({
          id: a.id,
          title: a.title,
          excerpt: a.excerpt,
        })),
      },
      null,
      2
    ),
  });

  const combinedFindings: ReviewFinding[] = [...sast.findings, ...output.findings];
  const finalVerdict: 'APPROVED' | 'CHANGES_REQUESTED' =
    !sast.passed || combinedFindings.some((f) => f.severity === 'critical')
      ? 'CHANGES_REQUESTED'
      : output.verdict;

  const tokens = extractTokenCount(totalUsage);

  emit({
    agent: 'security_reviewer',
    type: 'review',
    title:
      finalVerdict === 'APPROVED'
        ? `Audit Gate APPROVED (SAST clean, ${combinedFindings.length} notes)`
        : `Audit Gate CHANGES_REQUESTED (${combinedFindings.length} findings)`,
    detail: output.summary,
    metadata: { verdict: finalVerdict, sastPassed: sast.passed, tokens },
  });

  return {
    verdict: finalVerdict,
    summary: output.summary,
    findings: combinedFindings,
    sastPassed: sast.passed,
    tokens,
  };
}
