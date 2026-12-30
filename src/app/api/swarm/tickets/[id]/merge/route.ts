import { localLabUnavailable } from '@/lib/public-demo';
import { acquireRepoOperation } from '@/lib/repo/operation-lock';
import { getMergeBlockReason } from '@/lib/swarm/merge-policy';
import { createSandboxRunner } from '@/lib/sandbox';
import { readAllRepoFiles } from '@/lib/repo/git';
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { metric } from '@vercel/functions';
import { getTicketState, saveTicketState } from '@/lib/db/store';
import { applyPatchToLiveMain } from '@/lib/repo/git';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const unavailable = localLabUnavailable();
  if (unavailable) return unavailable;
  const { id } = await context.params;
  const release = acquireRepoOperation(`merge:${id}`);
  if (!release) return NextResponse.json({ error: 'Wait for the current repository operation to finish.' }, { status: 409 });
  try {
    const ticket = await getTicketState(id);

    if (!ticket) {
      return NextResponse.json({ error: `Ticket ${id} not found` }, { status: 404 });
    }

    const blocked = getMergeBlockReason(ticket);
    if (blocked) return NextResponse.json({ error: blocked }, { status: 409 });

    const filesToApply: Record<string, string> = {
      ...ticket.patch.file_contents,
    };
    if (ticket.reproduction.test_file && ticket.reproduction.test_code) {
      filesToApply[ticket.reproduction.test_file] = ticket.reproduction.test_code;
    }

    const verification = await createSandboxRunner().runTests({
      repoFiles: await readAllRepoFiles(), overlayFiles: filesToApply, runTypecheck: true,
    });
    if (!verification.passed || !verification.typecheckPassed) {
      return NextResponse.json({ error: 'Patch no longer passes against current main. Run the swarm again.', output: verification.combinedOutput }, { status: 409 });
    }

    const { commitHash } = await applyPatchToLiveMain(
      filesToApply,
      `merge(${ticket.issue_id}): ${ticket.pr!.title}`
    );

    const now = new Date().toISOString();
    ticket.status = 'MERGED';
    ticket.pr!.status = 'MERGED';
    ticket.pr!.merged_at = now;
    ticket.events.push({
      id: crypto.randomUUID(),
      timestamp: now,
      agent: 'system',
      type: 'complete',
      title: `Human-in-the-Loop APPROVED & MERGED PR #${ticket.pr!.pr_number} (${commitHash})`,
      detail: `Live checkout-api patched on main. Re-running the triggering checkout scenario in the Live Storefront will now succeed!`,
    });

    await saveTicketState(ticket);
    metric('swarm.pr_merged', 1, { mode: ticket.pr!.mode });

    return NextResponse.json({ ok: true, commitHash, ticket });
  } finally { release(); }
}
