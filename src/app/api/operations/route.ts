import { localLabUnavailable } from '@/lib/public-demo';
import { z } from 'zod';
import { advanceOperations, applyOperationsCommand, OperationsConflict } from '@/lib/operations/engine';
import { OPERATIONS_SCENARIOS } from '@/lib/operations/scenarios';
import { updateOperations } from '@/lib/operations/store';

export const dynamic = 'force-dynamic';
const Command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start') }).strict(),
  z.object({ action: z.literal('pause') }).strict(),
  z.object({ action: z.literal('reset') }).strict(),
  z.object({ action: z.literal('inject'), scenarioId: z.string().refine((id) => OPERATIONS_SCENARIOS.some((scenario) => scenario.id === id), 'Unknown scenario.') }).strict(),
  ...(['approve', 'reject', 'acknowledge', 'escalate'] as const).map((action) => z.object({ action: z.literal(action), incidentId: z.string().max(40), note: z.string().max(500).optional() }).strict()),
]);

export async function GET() {
  const unavailable = localLabUnavailable();
  if (unavailable) return unavailable;
  try {
    return await updateOperations((state) => {
      const now = Date.now();
      advanceOperations(state, now);
      return Response.json({ state, scenarios: OPERATIONS_SCENARIOS, serverTime: now }, { headers: { 'Cache-Control': 'no-store' } });
    });
  } catch {
    return Response.json({ error: 'Could not read the saved operations replay. Your checkout tickets are unaffected.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const unavailable = localLabUnavailable();
  if (unavailable) return unavailable;
  // Local control endpoints must not accept cross-origin browser actions.
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: 'Cross-origin operations are not allowed.' }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: 'Expected a JSON command.' }, { status: 400 }); }
  const parsed = Command.safeParse(body);
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message || 'Invalid command.' }, { status: 400 });
  try {
    return await updateOperations((state) => {
      const now = Date.now();
      const updated = applyOperationsCommand(state, parsed.data, now);
      Object.assign(state, updated);
      return Response.json({ state, scenarios: OPERATIONS_SCENARIOS, serverTime: now }, { headers: { 'Cache-Control': 'no-store' } });
    });
  } catch (error) {
    return Response.json({ error: error instanceof OperationsConflict ? error.message : 'Could not save this operation. Please try again.' }, { status: error instanceof OperationsConflict ? 409 : 500 });
  }
}
