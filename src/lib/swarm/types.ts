export type AgentRole =
  | 'tech_lead'
  | 'codebase_explorer'
  | 'repro_agent'
  | 'patch_engineer'
  | 'security_reviewer';

export type TicketStatus =
  | 'QUEUED'
  | 'TRIAGING'
  | 'EXPLORING'
  | 'REPRODUCING'
  | 'REPRO_FAILED'
  | 'PATCHING'
  | 'REVIEWING'
  | 'PATCH_VERIFIED'
  | 'PR_OPENED'
  | 'MERGED'
  | 'ESCALATED';

export interface CrashContext {
  service: string;
  error: string;
  error_name: string;
  file: string;
  line: number | null;
  suspected_commit: string;
  stack_trace: string;
  request_payload?: Record<string, unknown>;
  affected_session_rate?: string;
}

export interface AdrHit {
  id: string;
  title: string;
  path: string;
  score: number;
  excerpt: string;
}

export interface ExplorerFindings {
  summary: string;
  files_read: string[];
  blame_info: string;
  recent_commits: string[];
  related_types: string;
  adrs_retrieved: AdrHit[];
}

export interface ReproductionState {
  test_file: string | null;
  test_code: string | null;
  failed_on_main: boolean;
  failure_output: string | null;
  sandbox_driver: string | null;
  duration_ms: number | null;
}

export interface ReviewFinding {
  severity: 'critical' | 'warning' | 'info';
  category: 'security' | 'edge-case' | 'style' | 'adr-compliance';
  file: string;
  message: string;
}

export interface PatchState {
  files_modified: string[];
  file_contents: Record<string, string>;
  diff: string;
  repro_test_passed: boolean;
  full_suite_passed: boolean;
  typecheck_passed: boolean;
  test_output: string | null;
  security_review: 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED';
  review_summary: string | null;
  review_findings: ReviewFinding[];
  sast_checks_passed: boolean;
}

export interface PullRequestState {
  mode: 'github' | 'local';
  branch: string;
  pr_number: number | null;
  pr_url: string | null;
  title: string;
  body: string;
  status: 'DRAFT' | 'MERGED' | 'CLOSED';
  created_at: string;
  merged_at: string | null;
}

export interface BlockedEditViolation {
  timestamp: string;
  agent: AgentRole;
  attempted_path: string;
  reason: string;
}

export interface GuardrailsState {
  patch_attempts: number;
  max_patch_attempts: number;
  tokens_used: number;
  token_budget: number;
  repro_gate_passed: boolean;
  blocked_edits: BlockedEditViolation[];
  sandbox_network_policy: 'deny-all' | 'unrestricted';
  escalation_reason: string | null;
}

export interface SwarmEvent {
  id: string;
  timestamp: string;
  agent: AgentRole | 'system';
  type:
    | 'status'
    | 'handoff'
    | 'tool_call'
    | 'sandbox_run'
    | 'guardrail'
    | 'review'
    | 'pr'
    | 'error'
    | 'complete';
  title: string;
  detail?: string;
  metadata?: Record<string, unknown>;
}

export interface SwarmTicketState {
  issue_id: string;
  created_at: string;
  updated_at: string;
  status: TicketStatus;
  crash_context: CrashContext;
  explorer_findings: ExplorerFindings | null;
  reproduction: ReproductionState;
  patch: PatchState;
  pr: PullRequestState | null;
  guardrails: GuardrailsState;
  events: SwarmEvent[];
}

/**
 * Compact Shared State view matching the canonical architecture schema
 * (omits verbose raw file bodies and event logs so engineers & agents see
 * the crisp single-source-of-truth JSON payload).
 */
export function toCanonicalSharedState(state: SwarmTicketState) {
  return {
    issue_id: state.issue_id,
    status: state.status,
    crash_context: {
      service: state.crash_context.service,
      error: state.crash_context.error,
      file: state.crash_context.line
        ? `${state.crash_context.file}:${state.crash_context.line}`
        : state.crash_context.file,
      suspected_commit: state.crash_context.suspected_commit,
    },
    reproduction: {
      test_file: state.reproduction.test_file,
      failed_on_main: state.reproduction.failed_on_main,
    },
    patch: {
      files_modified: state.patch.files_modified,
      repro_test_passed: state.patch.repro_test_passed,
      full_suite_passed: state.patch.full_suite_passed,
      security_review: state.patch.security_review,
    },
    guardrails: {
      patch_attempts: state.guardrails.patch_attempts,
      max_patch_attempts: state.guardrails.max_patch_attempts,
      tokens_used: state.guardrails.tokens_used,
      token_budget: state.guardrails.token_budget,
      blocked_edits: state.guardrails.blocked_edits.length,
    },
  };
}
