'use client';

import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Code2,
  Database,
  GitPullRequest,
  Lock,
  Play,
  ShieldAlert,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toCanonicalSharedState, type SwarmTicketState } from '@/lib/swarm/types';
import { SwarmTopology } from './SwarmTopology';

interface MissionControlProps {
  tickets: SwarmTicketState[];
  activeTicket: SwarmTicketState | null;
  onSelectTicket: (id: string) => void;
  onDeleteTicket: (id: string) => void;
  onRunSwarm: (id: string) => void;
  onOpenPrTab: () => void;
  onGoToStorefront: () => void;
  isRunning: boolean;
  aiGatewayReady: boolean;
  onOpenSettings: () => void;
}

const AGENT_BADGE: Record<string, string> = {
  tech_lead: 'bg-cyan-950/70 text-cyan-300 border-cyan-500/30',
  codebase_explorer: 'bg-sky-950/70 text-sky-300 border-sky-500/30',
  repro_agent: 'bg-violet-950/70 text-violet-300 border-violet-500/30',
  patch_engineer: 'bg-amber-950/70 text-amber-300 border-amber-500/30',
  security_reviewer: 'bg-emerald-950/70 text-emerald-300 border-emerald-500/30',
  system: 'bg-slate-800/80 text-slate-300 border-slate-700',
};

const STATUS_BADGE: Record<string, string> = {
  QUEUED: 'bg-slate-800 text-slate-300',
  TRIAGING: 'bg-cyan-950 text-cyan-300',
  EXPLORING: 'bg-sky-950 text-sky-300',
  REPRODUCING: 'bg-violet-950 text-violet-300',
  REPRO_FAILED: 'bg-rose-950 text-rose-300',
  PATCHING: 'bg-amber-950 text-amber-300',
  REVIEWING: 'bg-indigo-950 text-indigo-300',
  PATCH_VERIFIED: 'bg-emerald-950 text-emerald-300',
  PR_OPENED: 'bg-emerald-950 text-emerald-300',
  MERGED: 'bg-emerald-500/20 text-emerald-200',
  ESCALATED: 'bg-rose-950 text-rose-300',
};

export function MissionControl({
  tickets,
  activeTicket,
  onSelectTicket,
  onDeleteTicket,
  onRunSwarm,
  onOpenPrTab,
  onGoToStorefront,
  isRunning,
  aiGatewayReady,
  onOpenSettings,
}: MissionControlProps) {
  if (!activeTicket) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 bg-[#0b0f17] p-12 text-center">
        <Activity className="mx-auto h-8 w-8 text-slate-600" />
        <h3 className="mt-3 text-sm font-semibold text-slate-200">
          No Production Incident Tickets Captured Yet
        </h3>
        <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-400">
          Trigger a real unhandled crash in the Live Storefront (e.g. Guest Checkout &gt; $100 with no promo code) to capture a stack trace and launch the 5-agent swarm.
        </p>
        <button
          type="button"
          onClick={onGoToStorefront}
          className="mt-4 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
        >
          Go to Live Storefront
        </button>
      </div>
    );
  }

  const canonicalState = toCanonicalSharedState(activeTicket);
  const tokenPct = Math.min(
    100,
    Math.round(
      (activeTicket.guardrails.tokens_used / Math.max(1, activeTicket.guardrails.token_budget)) * 100
    )
  );

  return (
    <div className="space-y-5">
      {/* Ticket Selector Bar + Run Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0b0f17] p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          {tickets.map((t) => (
            <div
              key={t.issue_id}
              className={`group flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                t.issue_id === activeTicket.issue_id
                  ? 'border-cyan-500/70 bg-cyan-950/30 text-cyan-100'
                  : 'border-slate-800 bg-[#0d1117] text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectTicket(t.issue_id)}
                className="flex items-center gap-2 font-mono"
              >
                <span className="font-semibold">{t.issue_id}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] ${STATUS_BADGE[t.status] ?? 'bg-slate-800 text-slate-300'}`}
                >
                  {t.status}
                </span>
              </button>
              {!isRunning && (
                <button
                  type="button"
                  title="Delete ticket"
                  onClick={() => onDeleteTicket(t.issue_id)}
                  className="ml-1 text-slate-600 opacity-0 transition hover:text-rose-400 group-hover:opacity-100"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {!aiGatewayReady && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="rounded-lg border border-amber-500/50 bg-amber-950/30 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-950/50"
            >
              Set AI Gateway Key
            </button>
          )}
          {activeTicket.pr && (
            <button
              type="button"
              onClick={onOpenPrTab}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-950/30 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-950/50"
            >
              <GitPullRequest className="h-3.5 w-3.5" />
              Review Draft PR #{activeTicket.pr.pr_number}
            </button>
          )}
          <button
            type="button"
            disabled={isRunning}
            onClick={() => onRunSwarm(activeTicket.issue_id)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {isRunning
              ? 'Swarm Running Live...'
              : activeTicket.status === 'QUEUED'
                ? 'Launch 5-Agent Swarm'
                : 'Re-Run Swarm'}
          </button>
        </div>
      </div>

      {/* Live 5-Agent Topology Graph */}
      <SwarmTopology
        status={activeTicket.status}
        patchAttempts={activeTicket.guardrails.patch_attempts}
        maxAttempts={activeTicket.guardrails.max_patch_attempts}
        reproGatePassed={activeTicket.guardrails.repro_gate_passed}
        securityVerdict={activeTicket.patch.security_review}
      />

      {/* Escalation / Repro-Failed Banner if applicable */}
      {activeTicket.guardrails.escalation_reason && (
        <div className="flex items-start gap-3 rounded-xl border border-rose-500/50 bg-rose-950/25 p-4">
          <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-rose-300">
              Guardrail Escalation ({activeTicket.status})
            </h4>
            <p className="mt-1 text-xs leading-relaxed text-rose-100/90">
              {activeTicket.guardrails.escalation_reason}
            </p>
          </div>
        </div>
      )}

      {/* Main Split: Live Agent Timeline & Terminal (Left 7) + Shared State & Guardrails (Right 5) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Live Execution Stream + Sandbox Output */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-slate-800/90 bg-[#0b0f17] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <Terminal className="h-4 w-4 text-cyan-400" />
                Live Agent Execution & Sandbox Stream ({activeTicket.events.length} events)
              </h3>
              <span className="font-mono text-[11px] text-slate-500">
                {activeTicket.crash_context.file}
                {activeTicket.crash_context.line ? `:${activeTicket.crash_context.line}` : ''}
              </span>
            </div>

            <div className="max-h-[540px] space-y-2.5 overflow-y-auto pr-1">
              {activeTicket.events.map((ev) => (
                <div
                  key={ev.id}
                  className={`rounded-lg border p-3 ${
                    ev.type === 'guardrail' || ev.type === 'error'
                      ? 'border-rose-500/40 bg-rose-950/15'
                      : ev.type === 'sandbox_run'
                        ? 'border-violet-500/30 bg-[#090d16]'
                        : ev.type === 'complete' || ev.type === 'pr'
                          ? 'border-emerald-500/40 bg-emerald-950/15'
                          : 'border-slate-800/90 bg-[#0d1117]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                          AGENT_BADGE[ev.agent] ?? AGENT_BADGE.system
                        }`}
                      >
                        {ev.agent}
                      </span>
                      <span className="text-xs font-medium text-slate-100">{ev.title}</span>
                    </div>
                    <span className="font-mono text-[10px] text-slate-500">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  {ev.detail && (
                    <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-[#06080c] p-2.5 font-mono text-[11px] leading-relaxed text-slate-300">
                      {ev.detail}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Explorer ADR & Blame Summary when available */}
          {activeTicket.explorer_findings && (
            <div className="rounded-xl border border-slate-800/90 bg-[#0b0f17] p-4">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <Code2 className="h-4 w-4 text-sky-400" />
                Codebase Explorer Findings & Retrieved ADRs
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">
                {activeTicket.explorer_findings.summary}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {activeTicket.explorer_findings.adrs_retrieved.map((adr) => (
                  <span
                    key={adr.id}
                    className="rounded-md border border-cyan-500/30 bg-cyan-950/30 px-2 py-1 font-mono text-[10px] text-cyan-200"
                  >
                    {adr.id} (sim {adr.score})
                  </span>
                ))}
              </div>
              {activeTicket.explorer_findings.blame_info && (
                <pre className="mt-3 max-h-32 overflow-auto rounded-lg bg-[#06080c] p-2.5 font-mono text-[10px] text-slate-400">
                  {activeTicket.explorer_findings.blame_info}
                </pre>
              )}
            </div>
          )}
        </div>

        {/* Right: Structured Shared State JSON + Production Guardrails */}
        <div className="space-y-4 lg:col-span-5">
          {/* Structured Shared State JSON (Exact Spec Schema) */}
          <div className="rounded-xl border border-slate-800/90 bg-[#0b0f17] p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <Database className="h-4 w-4 text-emerald-400" />
                Structured Shared State (Single Source of Truth)
              </h3>
              <span className="font-mono text-[10px] text-slate-500">JSONB</span>
            </div>
            <pre className="max-h-72 overflow-auto rounded-lg border border-slate-800/80 bg-[#06080c] p-3 font-mono text-[11px] leading-relaxed text-emerald-200/95">
              {JSON.stringify(canonicalState, null, 2)}
            </pre>
          </div>

          {/* 4 Production Guardrails Telemetry */}
          <div className="rounded-xl border border-slate-800/90 bg-[#0b0f17] p-4">
            <h3 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <Lock className="h-4 w-4 text-amber-400" />
              Production Guardrails Telemetry
            </h3>

            <div className="space-y-3 text-xs">
              {/* 1. Repro-First Gate */}
              <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0d1117] px-3 py-2.5">
                <div>
                  <div className="font-medium text-slate-200">1. Repro-First Gate</div>
                  <div className="font-mono text-[10px] text-slate-500">
                    {activeTicket.reproduction.test_file ?? 'Awaiting failing test on main'}
                  </div>
                </div>
                {activeTicket.guardrails.repro_gate_passed ? (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-950/60 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" /> failed_on_main: true
                  </span>
                ) : activeTicket.status === 'REPRO_FAILED' ? (
                  <span className="inline-flex items-center gap-1 rounded bg-rose-950/60 px-2 py-0.5 font-mono text-[10px] text-rose-300">
                    <XCircle className="h-3 w-3" /> HALTED
                  </span>
                ) : (
                  <span className="font-mono text-[10px] text-slate-500">PENDING</span>
                )}
              </div>

              {/* 2. Anti-Cheating Diff Boundaries */}
              <div className="rounded-lg border border-slate-800 bg-[#0d1117] px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <div className="font-medium text-slate-200">2. Anti-Cheating Diff Boundaries</div>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[10px] ${
                      activeTicket.guardrails.blocked_edits.length > 0
                        ? 'bg-amber-950/70 text-amber-300'
                        : 'bg-emerald-950/60 text-emerald-300'
                    }`}
                  >
                    {activeTicket.guardrails.blocked_edits.length} blocked
                  </span>
                </div>
                <p className="mt-1 font-mono text-[10px] text-slate-500">
                  Locked: tests/**, src/services/auth.ts, .github/**, package.json
                </p>
                {activeTicket.guardrails.blocked_edits.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {activeTicket.guardrails.blocked_edits.map((b, i) => (
                      <div
                        key={i}
                        className="flex items-start gap-1.5 rounded bg-rose-950/30 p-1.5 font-mono text-[10px] text-rose-200"
                      >
                        <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0 text-rose-400" />
                        <span>
                          Blocked {b.agent} → {b.attempted_path}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. Ephemeral Network-Restricted Sandbox */}
              <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0d1117] px-3 py-2.5">
                <div>
                  <div className="font-medium text-slate-200">3. Ephemeral Isolated Sandbox</div>
                  <div className="font-mono text-[10px] text-slate-500">
                    Driver: {activeTicket.reproduction.sandbox_driver ?? 'auto'}
                  </div>
                </div>
                <span className="rounded bg-cyan-950/60 px-2 py-0.5 font-mono text-[10px] text-cyan-300">
                  networkPolicy: {activeTicket.guardrails.sandbox_network_policy}
                </span>
              </div>

              {/* 4. Strict Retry Cap & Token Budget */}
              <div className="rounded-lg border border-slate-800 bg-[#0d1117] px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <div className="font-medium text-slate-200">4. Retry Cap & Token Budget</div>
                  <span className="font-mono text-[10px] text-slate-300">
                    Retries {activeTicket.guardrails.patch_attempts}/
                    {activeTicket.guardrails.max_patch_attempts}
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all ${
                      tokenPct > 85 ? 'bg-rose-500' : tokenPct > 60 ? 'bg-amber-400' : 'bg-cyan-400'
                    }`}
                    style={{ width: `${tokenPct}%` }}
                  />
                </div>
                <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-400">
                  <span>{activeTicket.guardrails.tokens_used.toLocaleString()} tokens used</span>
                  <span>Budget: {activeTicket.guardrails.token_budget.toLocaleString()}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
