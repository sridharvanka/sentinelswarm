import { localLabUnavailable } from '@/lib/public-demo';
import { getSandboxNetworkPolicy } from '@/lib/sandbox';
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { listTicketStates, saveTicketState } from '@/lib/db/store';
import { getHeadCommitShort } from '@/lib/repo/git';
import type { SwarmTicketState } from '@/lib/swarm/types';

export async function GET() {
  const unavailable = localLabUnavailable();
  if (unavailable) return unavailable;
  const tickets = await listTicketStates();
  return NextResponse.json({ tickets });
}

/**
 * Sentry / Datadog compatible webhook endpoint to ingest a custom crash alert directly.
 */
export async function POST(request: Request) {
  const unavailable = localLabUnavailable();
  if (unavailable) return unavailable;
  const body = (await request.json()) as {
    issue_id?: string;
    service?: string;
    error: string;
    file?: string;
    line?: number | null;
    stack_trace?: string;
    request_payload?: Record<string, unknown>;
  };

  if (!body.error?.trim()) {
    return NextResponse.json({ error: '`error` field is required' }, { status: 400 });
  }

  const now = new Date().toISOString();
  const issueId =
    body.issue_id?.trim() || `SENTRY-${crypto.randomUUID()}`;
  const headCommit = await getHeadCommitShort();

  const ticket: SwarmTicketState = {
    issue_id: issueId,
    created_at: now,
    updated_at: now,
    status: 'QUEUED',
    crash_context: {
      service: body.service || 'checkout-api',
      error: body.error.trim(),
      error_name: body.error.split(':')[0]?.trim() || 'Error',
      file: body.file || 'src/services/pricing.ts',
      line: body.line ?? null,
      suspected_commit: headCommit,
      stack_trace: body.stack_trace || body.error,
      request_payload: body.request_payload,
      affected_session_rate: '1.4% of checkout sessions',
    },
    explorer_findings: null,
    reproduction: {
      test_file: null,
      test_code: null,
      failed_on_main: false,
      failure_output: null,
      sandbox_driver: null,
      duration_ms: null,
    },
    patch: {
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
    },
    pr: null,
    guardrails: {
      patch_attempts: 0,
      max_patch_attempts: 3,
      tokens_used: 0,
      token_budget: 80000,
      repro_gate_passed: false,
      blocked_edits: [],
      sandbox_network_policy: getSandboxNetworkPolicy(),
      escalation_reason: null,
    },
    events: [
      {
        id: crypto.randomUUID(),
        timestamp: now,
        agent: 'system',
        type: 'error',
        title: `Crash alert ingested (${issueId})`,
        detail: body.error.trim(),
      },
    ],
  };

  await saveTicketState(ticket);
  return NextResponse.json({ ticket }, { status: 201 });
}
