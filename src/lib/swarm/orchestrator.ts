import crypto from 'node:crypto';
import { requireLocalPatchLab } from '../public-demo';
import { metric } from '@vercel/functions';
import { saveTicketState } from '@/lib/db/store';
import { createDraftPullRequest } from '@/lib/pr/manager';
import { createSandboxRunner, getSandboxNetworkPolicy } from '@/lib/sandbox';
import { runCodebaseExplorer } from './agents/codebase-explorer';
import { runPatchEngineerAttempt } from './agents/patch-engineer';
import { runReproAgent } from './agents/repro-agent';
import { runSecurityReviewer } from './agents/security-reviewer';
import { runTechLeadDraftPr, runTechLeadTriage } from './agents/tech-lead';
import { hasAiGatewayAuth } from './models';
import type { SwarmEvent, SwarmTicketState } from './types';

export interface SwarmRunCallbacks {
  onEvent: (event: SwarmEvent) => void;
  onStateUpdate: (state: SwarmTicketState) => void;
}

/**
 * Executes the full Hierarchical Supervisor + Sequential Reproduce-Patch-Verify Loop
 * + Context-Isolated Audit Gate + HITL Draft PR pipeline for a production crash ticket.
 */
export async function executeSwarmPipeline(
  initialState: SwarmTicketState,
  callbacks: SwarmRunCallbacks,
  apiKeyOverride?: string
): Promise<SwarmTicketState> {
  requireLocalPatchLab();
  const startedAt = Date.now();
  const state: SwarmTicketState = structuredClone(initialState);

  const emit = (partial: Omit<SwarmEvent, 'id' | 'timestamp'>) => {
    const event: SwarmEvent = {
      ...partial,
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    };
    state.events.push(event);
    callbacks.onEvent(event);
  };

  const checkpoint = async () => {
    await saveTicketState(state);
    callbacks.onStateUpdate(structuredClone(state));
  };

  if (!hasAiGatewayAuth(apiKeyOverride)) {
    emit({
      agent: 'system',
      type: 'error',
      title: 'AI provider authentication required',
      detail:
        'Set OPENAI_API_KEY in .env.local or provide an OpenAI session key using AI Key.',
    });
    throw new Error(
      'Missing credentials for the selected AI provider.'
    );
  }

  const sandbox = createSandboxRunner();
  state.guardrails.sandbox_network_policy = getSandboxNetworkPolicy();

  // Reset run fields if re-running a ticket
  state.guardrails.patch_attempts = 0;
  state.guardrails.tokens_used = 0;
  state.guardrails.repro_gate_passed = false;
  state.guardrails.blocked_edits = [];
  state.guardrails.escalation_reason = null;
  state.reproduction = {
    test_file: null,
    test_code: null,
    failed_on_main: false,
    failure_output: null,
    sandbox_driver: sandbox.driver,
    duration_ms: null,
  };
  state.patch = {
    files_modified: [],
    file_contents: {},
    diff: '',
    repro_test_passed: false,
    full_suite_passed: false,
    typecheck_passed: false,
    test_output: null,
    security_review: 'PENDING',
    review_summary: null,
    review_findings: [],
    sast_checks_passed: false,
  };
  state.pr = null;

  const checkTokenBudget = (phase: string): boolean => {
    if (state.guardrails.tokens_used >= state.guardrails.token_budget) {
      const reason = `Token budget exhausted during ${phase} (${state.guardrails.tokens_used.toLocaleString()} / ${state.guardrails.token_budget.toLocaleString()} tokens). Escalating to human engineer with collected artifacts.`;
      state.status = 'ESCALATED';
      state.guardrails.escalation_reason = reason;
      emit({
        agent: 'tech_lead',
        type: 'guardrail',
        title: 'Token budget guardrail triggered → ESCALATED',
        detail: reason,
      });
      return false;
    }
    return true;
  };

  try {
    // =========================================================================
    // PHASE 1A: TRIAGE (Tech Lead Supervisor)
    // =========================================================================
    state.status = 'TRIAGING';
    await checkpoint();

    const { triage, tokens: triageTokens } = await runTechLeadTriage(
      state,
      emit,
      apiKeyOverride
    );
    state.guardrails.tokens_used += triageTokens;
    if (triage.target_file) state.crash_context.file = triage.target_file;
    if (triage.target_line) state.crash_context.line = triage.target_line;
    if (triage.normalized_service) state.crash_context.service = triage.normalized_service;

    if (!checkTokenBudget('TRIAGING')) {
      await checkpoint();
      return state;
    }

    // =========================================================================
    // PHASE 1B: CODEBASE EXPLORATION (Codebase Explorer — Read-Only)
    // =========================================================================
    state.status = 'EXPLORING';
    await checkpoint();

    const { findings, suspectedCommit, tokens: explorerTokens } =
      await runCodebaseExplorer(state, triage, emit, apiKeyOverride);
    state.guardrails.tokens_used += explorerTokens;
    state.explorer_findings = findings;
    state.crash_context.suspected_commit = suspectedCommit;

    if (!checkTokenBudget('EXPLORING')) {
      await checkpoint();
      return state;
    }

    // =========================================================================
    // PHASE 2: REPRODUCE FIRST GATE (Repro & Test Agent in Isolated Sandbox)
    // =========================================================================
    state.status = 'REPRODUCING';
    await checkpoint();

    const {
      reproduction,
      tokens: reproTokens,
      blockedAttempt,
    } = await runReproAgent(state, findings, sandbox, emit, apiKeyOverride);
    state.guardrails.tokens_used += reproTokens;
    state.reproduction = reproduction;
    if (blockedAttempt) {
      state.guardrails.blocked_edits.push({
        timestamp: new Date().toISOString(),
        agent: 'repro_agent',
        attempted_path: blockedAttempt.path,
        reason: blockedAttempt.reason,
      });
    }

    if (!reproduction.failed_on_main) {
      const reason =
        'Repro-First Gate halted pipeline: Repro & Test Agent could not confirm a failing test on main. Production code was NOT modified.';
      state.status = 'REPRO_FAILED';
      state.guardrails.repro_gate_passed = false;
      state.guardrails.escalation_reason = reason;
      emit({
        agent: 'tech_lead',
        type: 'guardrail',
        title: 'Repro-First Gate HALTED pipeline',
        detail: reason,
      });
      await checkpoint();
      metric('swarm.run_duration_ms', Date.now() - startedAt, { outcome: 'repro_failed' });
      return state;
    }

    state.guardrails.repro_gate_passed = true;
    emit({
      agent: 'tech_lead',
      type: 'handoff',
      title: 'Repro-First Gate PASSED → dispatching Patch Engineer',
      detail: `${reproduction.test_file} reliably fails on main (${reproduction.sandbox_driver}, network: ${state.guardrails.sandbox_network_policy}).`,
    });

    if (!checkTokenBudget('REPRODUCING')) {
      await checkpoint();
      return state;
    }

    // =========================================================================
    // PHASE 3 & 4: SEQUENTIAL PATCH-VERIFY LOOP + ISOLATED SECURITY AUDIT GATE
    // =========================================================================
    let feedbackForPatch: string | null = null;
    let verified = false;

    for (let attempt = 1; attempt <= state.guardrails.max_patch_attempts; attempt++) {
      if (!checkTokenBudget(`PATCH_ATTEMPT_${attempt}`)) {
        await checkpoint();
        return state;
      }

      state.guardrails.patch_attempts = attempt;
      state.status = 'PATCHING';
      await checkpoint();

      const patchResult = await runPatchEngineerAttempt(
        state,
        attempt,
        feedbackForPatch,
        sandbox,
        emit,
        apiKeyOverride
      );

      state.guardrails.tokens_used += patchResult.tokens;
      state.guardrails.blocked_edits.push(...patchResult.blockedEdits);
      state.patch = {
        ...state.patch,
        files_modified: patchResult.filesModified,
        file_contents: patchResult.fileContents,
        diff: patchResult.diff,
        repro_test_passed: patchResult.reproTestPassed,
        full_suite_passed: patchResult.fullSuitePassed,
        typecheck_passed: patchResult.typecheckPassed,
        test_output: patchResult.testOutput,
      };
      await checkpoint();

      if (
        !patchResult.reproTestPassed ||
        !patchResult.fullSuitePassed ||
        !patchResult.typecheckPassed ||
        patchResult.filesModified.length === 0
      ) {
        feedbackForPatch = `Sandbox verification failed on attempt ${attempt}:\n${patchResult.testOutput || 'No source files were modified.'}`;
        emit({
          agent: 'tech_lead',
          type: 'handoff',
          title:
            attempt < state.guardrails.max_patch_attempts
              ? `Build red on attempt ${attempt}/${state.guardrails.max_patch_attempts} → looping errors back to Patch Engineer`
              : `Build still red after ${attempt} attempts`,
          detail: feedbackForPatch.slice(0, 600),
        });
        continue;
      }

      if (!checkTokenBudget('PATCHING')) { await checkpoint(); return state; }

      // Build is green → enter isolated Security & Style Audit Gate
      state.status = 'REVIEWING';
      await checkpoint();

      const review = await runSecurityReviewer(state, emit, apiKeyOverride);
      state.guardrails.tokens_used += review.tokens;
      state.patch.security_review = review.verdict;
      state.patch.review_summary = review.summary;
      state.patch.review_findings = review.findings;
      state.patch.sast_checks_passed = review.sastPassed;
      await checkpoint();

      if (!checkTokenBudget('REVIEWING')) { await checkpoint(); return state; }

      if (review.verdict === 'APPROVED' && review.sastPassed) {
        verified = true;
        state.status = 'PATCH_VERIFIED';
        emit({
          agent: 'tech_lead',
          type: 'handoff',
          title: 'Patch verified & Security Review APPROVED → creating Draft PR',
          detail: `Resolved in ${attempt} attempt(s), ${state.guardrails.tokens_used.toLocaleString()} tokens used.`,
        });
        await checkpoint();
        break;
      }

      // Reviewer requested changes → loop back to Patch Engineer if retries remain
      feedbackForPatch = `Security & Style Reviewer requested changes:\n${review.summary}\n${review.findings
        .map((f) => `- [${f.severity.toUpperCase()}][${f.category}] ${f.file}: ${f.message}`)
        .join('\n')}`;
      emit({
        agent: 'tech_lead',
        type: 'handoff',
        title: `Security Reviewer requested changes → returning to Patch Engineer`,
        detail: review.summary,
      });
    }

    if (!verified) {
      const reason = `Retry cap reached (${state.guardrails.max_patch_attempts} attempts). Escalating reproduction test (${state.reproduction.test_file}) and diagnostic logs to a human engineer.`;
      state.status = 'ESCALATED';
      state.guardrails.escalation_reason = reason;
      emit({
        agent: 'tech_lead',
        type: 'guardrail',
        title: 'Strict retry cap reached → ESCALATED to Human Engineer',
        detail: reason,
      });
      await checkpoint();
      metric('swarm.run_duration_ms', Date.now() - startedAt, { outcome: 'escalated' });
      return state;
    }

    // =========================================================================
    // PHASE 5: HUMAN-IN-THE-LOOP DRAFT PR
    // =========================================================================
    if (!checkTokenBudget('PR_DRAFT')) { await checkpoint(); return state; }

    const { title, body, tokens: prTokens } = await runTechLeadDraftPr(
      state,
      emit,
      apiKeyOverride
    );
    state.guardrails.tokens_used += prTokens;

    if (!checkTokenBudget('PR_DRAFT')) { await checkpoint(); return state; }

    const pr = await createDraftPullRequest(state, title, body);
    state.pr = pr;
    state.status = 'PR_OPENED';

    emit({
      agent: 'tech_lead',
      type: 'pr',
      title:
        pr.mode === 'github'
          ? `Opened GitHub Draft PR #${pr.pr_number} (${pr.branch})`
          : `Created Draft PR #${pr.pr_number} on branch ${pr.branch} (ready for HITL review)`,
      detail: pr.pr_url || `Review the verified diff and click Approve & Merge to patch the live storefront.`,
      metadata: { pr_number: pr.pr_number, branch: pr.branch, mode: pr.mode, pr_url: pr.pr_url },
    });

    emit({
      agent: 'system',
      type: 'complete',
      title: `Swarm completed successfully in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
      detail: `${state.guardrails.tokens_used.toLocaleString()} / ${state.guardrails.token_budget.toLocaleString()} tokens used.`,
    });

    await checkpoint();
    metric('swarm.run_duration_ms', Date.now() - startedAt, { outcome: 'pr_opened' });
    metric('swarm.tokens_used', state.guardrails.tokens_used, { outcome: 'pr_opened' });
    return state;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    state.status = 'ESCALATED';
    state.guardrails.escalation_reason = `Runtime error: ${message}`;
    emit({
      agent: 'system',
      type: 'error',
      title: 'Swarm execution encountered an error',
      detail: message,
    });
    await checkpoint();
    metric('swarm.run_duration_ms', Date.now() - startedAt, { outcome: 'error' });
    throw err;
  }
}
