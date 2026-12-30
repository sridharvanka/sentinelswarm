import { acquireRepoOperation } from '@/lib/repo/operation-lock';
import { NextResponse } from 'next/server';
import { resetLiveRepo } from '@/lib/repo/git';

export async function POST() {
  const release = acquireRepoOperation('reset');
  if (!release) return NextResponse.json({ error: 'Wait for the current repository operation to finish.' }, { status: 409 });
  try {
    const { headCommit } = await resetLiveRepo();
    return NextResponse.json({
      ok: true,
      headCommit,
      message: 'Target repository reset to baseline release v2.14.0.',
    });
  } finally { release(); }
}
