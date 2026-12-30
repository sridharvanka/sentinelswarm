'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileDiff,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Loader2,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { SwarmTicketState } from '@/lib/swarm/types';

interface PullRequestReviewProps {
  ticket: SwarmTicketState | null;
  onMerged: (updated: SwarmTicketState) => void;
  onGoToStorefront: () => void;
}

export function PullRequestReview({
  ticket,
  onMerged,
  onGoToStorefront,
}: PullRequestReviewProps) {
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);

  if (!ticket || !ticket.pr) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 bg-[#0b0f17] p-12 text-center">
        <GitPullRequest className="mx-auto h-8 w-8 text-slate-600" />
        <h3 className="mt-3 text-sm font-semibold text-slate-200">
          No Draft Pull Request Ready Yet
        </h3>
        <p className="mx-auto mt-1.5 max-w-md text-xs text-slate-400">
          Run the 5-agent swarm on a captured incident in Mission Control. Once the reproduction test passes, the full suite is green, and the Security Reviewer approves, the Draft PR appears here for Human-in-the-Loop review.
        </p>
      </div>
    );
  }

  const handleApproveAndMerge = async () => {
    setMerging(true);
    setMergeError(null);
    try {
      const res = await fetch(`/api/swarm/tickets/${ticket.issue_id}/merge`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to merge PR');
      }
      onMerged(data.ticket);
    } catch (err) {
      setMergeError(err instanceof Error ? err.message : 'Merge failed');
    } finally {
      setMerging(false);
    }
  };

  const diffLines = (ticket.patch.diff || '').split('\n');

  return (
    <div className="space-y-5">
      {/* PR Header Card */}
      <div className="rounded-xl border border-slate-800 bg-[#0b0f17] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  ticket.pr.status === 'MERGED'
                    ? 'bg-violet-500/20 text-violet-200'
                    : 'bg-emerald-500/20 text-emerald-200'
                }`}
              >
                {ticket.pr.status === 'MERGED' ? (
                  <>
                    <GitMerge className="h-3.5 w-3.5" /> Merged
                  </>
                ) : (
                  <>
                    <GitPullRequest className="h-3.5 w-3.5" /> Draft PR #{ticket.pr.pr_number}
                  </>
                )}
              </span>
              <span className="inline-flex items-center gap-1 rounded border border-slate-800 bg-[#0d1117] px-2 py-0.5 font-mono text-[11px] text-slate-300">
                <GitBranch className="h-3 w-3 text-cyan-400" />
                {ticket.pr.branch} → main
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                Mode: {ticket.pr.mode === 'github' ? 'GitHub + Local Git' : 'Local Git Branch'}
              </span>
            </div>

            <h2 className="mt-2.5 text-base font-semibold text-slate-100">{ticket.pr.title}</h2>
            <p className="mt-1 font-mono text-xs text-slate-400">
              Resolves {ticket.issue_id} · Modified: {ticket.patch.files_modified.join(', ')} · Repro Test:{' '}
              {ticket.reproduction.test_file}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ticket.pr.pr_url && (
              <a
                href={ticket.pr.pr_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Open on GitHub
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}

            {ticket.pr.status !== 'MERGED' ? (
              <button
                type="button"
                disabled={merging}
                onClick={handleApproveAndMerge}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {merging ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Merging into Live App...
                  </>
                ) : (
                  <>
                    <GitMerge className="h-3.5 w-3.5" />
                    HITL Approve & Merge to Live Checkout
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoToStorefront}
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Re-Test Fixed Checkout in Live Storefront
              </button>
            )}
          </div>
        </div>

        {mergeError && (
          <p className="mt-3 rounded-lg bg-rose-950/40 px-3 py-2 font-mono text-xs text-rose-300">
            {mergeError}
          </p>
        )}

        {/* Verification Checks Strip */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-slate-800/80 pt-4 md:grid-cols-4">
          {[
            { label: 'Failed on main (Repro)', ok: ticket.reproduction.failed_on_main },
            { label: 'Repro Test Passing', ok: ticket.patch.repro_test_passed },
            { label: 'Full Suite + Typecheck', ok: ticket.patch.full_suite_passed && ticket.patch.typecheck_passed },
            { label: 'Security & SAST Audit', ok: ticket.patch.security_review === 'APPROVED' },
          ].map((check) => (
            <div
              key={check.label}
              className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0d1117] px-3 py-2 text-xs"
            >
              {check.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
              )}
              <span className="text-slate-200">{check.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* PR Description + Security Audit Side-by-Side */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-800/90 bg-[#0b0f17] p-5 lg:col-span-7">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Pull Request Summary (Drafted by Tech Lead)
          </h3>
          <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-300">
            {ticket.pr.body}
          </pre>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-[#0b0f17] p-5 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Security & Style Reviewer Audit
            </h3>
            <span className="rounded bg-emerald-950/70 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
              {ticket.patch.security_review}
            </span>
          </div>
          <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
            {ticket.patch.review_summary}
          </p>

          <div className="mt-3 space-y-2">
            {ticket.patch.review_findings.length === 0 ? (
              <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/15 p-3 text-xs text-emerald-200">
                Zero security, SAST, or style findings. Diff complies with all retrieved ADRs.
              </div>
            ) : (
              ticket.patch.review_findings.map((f, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-slate-800 bg-[#0d1117] p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className="uppercase text-amber-300">
                      {f.severity} · {f.category}
                    </span>
                    <span className="text-slate-500">{f.file}</span>
                  </div>
                  <p className="mt-1 text-slate-300">{f.message}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Unified Diff Viewer */}
      <div className="rounded-xl border border-slate-800/90 bg-[#0b0f17] p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <FileDiff className="h-4 w-4 text-cyan-400" />
            Unified Git Diff (Production Fix + New Regression Test)
          </h3>
          <span className="font-mono text-[11px] text-slate-500">
            {diffLines.length} lines
          </span>
        </div>

        <div className="max-h-[520px] overflow-auto rounded-lg border border-slate-800 bg-[#06080c] p-3 font-mono text-[11px] leading-5">
          {diffLines.map((line, i) => {
            let cls = 'text-slate-300';
            if (line.startsWith('diff --git') || line.startsWith('---') || line.startsWith('+++')) {
              cls = 'font-semibold text-cyan-300 bg-cyan-950/20 px-1';
            } else if (line.startsWith('@@')) {
              cls = 'text-violet-300 bg-violet-950/20 px-1';
            } else if (line.startsWith('+')) {
              cls = 'text-emerald-300 bg-emerald-950/35 px-1';
            } else if (line.startsWith('-')) {
              cls = 'text-rose-300 bg-rose-950/35 px-1';
            }
            return (
              <div key={i} className={`whitespace-pre ${cls}`}>
                {line || ' '}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
