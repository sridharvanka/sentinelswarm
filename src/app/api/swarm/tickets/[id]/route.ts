import { localLabUnavailable } from '@/lib/public-demo';
import { isRepoOperationActive } from '@/lib/repo/operation-lock';
import { NextResponse } from 'next/server';
import { deleteTicketState, getTicketState } from '@/lib/db/store';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const unavailable = localLabUnavailable();
  if (unavailable) return unavailable;
  const { id } = await context.params;
  const ticket = await getTicketState(id);
  if (!ticket) {
    return NextResponse.json({ error: `Ticket ${id} not found` }, { status: 404 });
  }
  return NextResponse.json({ ticket });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const unavailable = localLabUnavailable();
  if (unavailable) return unavailable;
  const { id } = await context.params;
  if (isRepoOperationActive()) return NextResponse.json({ error: 'Wait for the current repository operation to finish.' }, { status: 409 });
  await deleteTicketState(id);
  return NextResponse.json({ ok: true });
}
