'use client';

import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  FlaskConical,
  GitPullRequest,
  Loader2,
  SearchCode,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { TicketStatus } from '@/lib/swarm/types';

interface SwarmTopologyProps {
  status: TicketStatus;
  patchAttempts: number;
  maxAttempts: number;
  reproGatePassed: boolean;
  securityVerdict: 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED';
}

type NodeState = 'idle' | 'active' | 'done' | 'failed';

function resolveNodeStates(
  status: TicketStatus,
  reproGatePassed: boolean,
  securityVerdict: 'PENDING' | 'APPROVED' | 'CHANGES_REQUESTED'
): Record<'lead' | 'explorer' | 'repro' | 'patch' | 'reviewer' | 'pr', NodeState> {
  switch (status) {
    case 'QUEUED':
      return { lead: 'idle', explorer: 'idle', repro: 'idle', patch: 'idle', reviewer: 'idle', pr: 'idle' };
    case 'TRIAGING':
      return { lead: 'active', explorer: 'idle', repro: 'idle', patch: 'idle', reviewer: 'idle', pr: 'idle' };
    case 'EXPLORING':
      return { lead: 'done', explorer: 'active', repro: 'idle', patch: 'idle', reviewer: 'idle', pr: 'idle' };
    case 'REPRODUCING':
      return { lead: 'done', explorer: 'done', repro: 'active', patch: 'idle', reviewer: 'idle', pr: 'idle' };
    case 'REPRO_FAILED':
      return { lead: 'done', explorer: 'done', repro: 'failed', patch: 'idle', reviewer: 'idle', pr: 'idle' };
    case 'PATCHING':
      return {
        lead: 'done',
        explorer: 'done',
        repro: 'done',
        patch: 'active',
        reviewer: securityVerdict === 'CHANGES_REQUESTED' ? 'failed' : 'idle',
        pr: 'idle',
      };
    case 'REVIEWING':
      return { lead: 'done', explorer: 'done', repro: 'done', patch: 'done', reviewer: 'active', pr: 'idle' };
    case 'PATCH_VERIFIED':
      return { lead: 'active', explorer: 'done', repro: 'done', patch: 'done', reviewer: 'done', pr: 'active' };
    case 'PR_OPENED':
    case 'MERGED':
      return { lead: 'done', explorer: 'done', repro: 'done', patch: 'done', reviewer: 'done', pr: 'done' };
    case 'ESCALATED':
      return {
        lead: 'failed',
        explorer: 'done',
        repro: reproGatePassed ? 'done' : 'failed',
        patch: 'failed',
        reviewer: securityVerdict === 'APPROVED' ? 'done' : 'failed',
        pr: 'idle',
      };
  }
}

const STATE_STYLES: Record<NodeState, string> = {
  idle: 'border-slate-800 bg-[#0d1117]/80 text-slate-400',
  active: 'border-cyan-400/80 bg-cyan-950/30 text-cyan-100 shadow-[0_0_24px_rgba(6,182,212,0.18)]',
  done: 'border-emerald-500/50 bg-emerald-950/20 text-emerald-100',
  failed: 'border-rose-500/60 bg-rose-950/25 text-rose-100',
};

function StateIcon({ state }: { state: NodeState }) {
  if (state === 'active') return <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-400" />;
  if (state === 'done') return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />;
  if (state === 'failed') return <XCircle className="h-3.5 w-3.5 text-rose-400" />;
  return <span className="h-2 w-2 rounded-full bg-slate-700" />;
}

export function SwarmTopology({
  status,
  patchAttempts,
  maxAttempts,
  reproGatePassed,
  securityVerdict,
}: SwarmTopologyProps) {
  const authority: Record<string, string> = {
    explorer: 'Read repository and ADRs; propose file scope; cannot write or merge.',
    repro: 'Read source; write reproduction tests in a temporary workspace; cannot change live code.',
    patch: 'Read reproduction; propose source edits in a temporary workspace; live application requires human approval.',
    reviewer: 'Read diff and run static checks; request changes or recommend approval; cannot merge.',
    pr: 'Read verified patch and tests; prepare draft PR; merge requires explicit human approval.',
  };
  const states = resolveNodeStates(status, reproGatePassed, securityVerdict);

  const stages = [
    {
      key: 'explorer' as const,
      title: 'Codebase Explorer',
      sub: 'Read-only · Git Blame · ADRs',
      icon: SearchCode,
      badge: 'Fast Tool',
    },
    {
      key: 'repro' as const,
      title: 'Repro & Test Agent',
      sub: 'Repro-First Gate · Sandbox',
      icon: FlaskConical,
      badge: 'Code Model',
    },
    {
      key: 'patch' as const,
      title: 'Patch Engineer',
      sub: `Attempt ${patchAttempts}/${maxAttempts} · Diff Guard`,
      icon: Wrench,
      badge: 'Reasoning Code',
    },
    {
      key: 'reviewer' as const,
      title: 'Security Reviewer',
      sub: 'Diff review · Static checks · Typecheck',
      icon: ShieldCheck,
      badge: 'Rule Model',
    },
    {
      key: 'pr' as const,
      title: 'HITL Draft PR',
      sub: status === 'MERGED' ? 'Merged to main' : 'Human Approval Gate',
      icon: GitPullRequest,
      badge: 'Human Gate',
    },
  ];

  return (
    <div className="rounded-xl border border-slate-800/90 bg-[#0b0f17] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-cyan-400" />
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Hierarchical Supervisor & Sequential Reproduce-Patch-Verify Topology
          </span>
        </div>
        <div
          className={`flex items-center gap-2 rounded-lg border px-3 py-1 text-xs font-medium ${STATE_STYLES[states.lead]}`}
        >
          <Bot className="h-3.5 w-3.5" />
          <span>Tech Lead (Supervisor)</span>
          <StateIcon state={states.lead} /><span className="text-[10px]">Tools &amp; Authority: read crash state; route agents and propose PR; human approves merge.</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-5">
        {stages.map((stage, idx) => {
          const Icon = stage.icon;
          const nodeState = states[stage.key];
          return (
            <div key={stage.key} className="relative flex items-center gap-2">
              <div
                className={`flex w-full flex-col justify-between rounded-lg border p-3 transition-all ${STATE_STYLES[nodeState]}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="text-xs font-semibold leading-tight">{stage.title}</span>
                  </div>
                  <StateIcon state={nodeState} />
                </div>
                <p className="mt-2 text-[11px] text-slate-400">{stage.sub}</p><p className="mt-2 text-[10px] text-slate-400"><strong>Tools &amp; Authority:</strong> {authority[stage.key]}</p>
                <div className="mt-2 flex items-center justify-between">
                  <span className="rounded bg-slate-900/90 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                    {stage.badge}
                  </span>
                  {stage.key === 'patch' && patchAttempts > 1 && (
                    <span className="font-mono text-[10px] text-amber-400">
                      Retry Loop #{patchAttempts}
                    </span>
                  )}
                </div>
              </div>
              {idx < stages.length - 1 && (
                <ArrowRight className="hidden h-4 w-4 shrink-0 text-slate-700 md:block" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
