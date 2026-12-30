import { advanceOperations, applyOperationsCommand, initialOperationsState } from './engine';
import { OPERATIONS_SCENARIOS } from './scenarios';
import type { OperationsCommand, OperationsSnapshot, OperationsState } from './types';
import { z } from 'zod';

const STORAGE_KEY = 'sentinelswarm-public-replay-v2';
let current: OperationsState | null = null;

const evidenceIds = z.array(z.string());
const finiteTime = z.number().finite().nonnegative();
const storedReplay = z.object({
  schema: z.literal(1), replayRunning: z.boolean(), replayStartedAt: finiteTime, lastIngestAt: finiteTime,
  sequence: z.number().int().nonnegative(), signalsReceived: z.number().int().nonnegative(), signalsCorrelated: z.number().int().nonnegative(),
  incidents: z.array(z.object({
    id: z.string(), scenarioId: z.string().refine((id) => OPERATIONS_SCENARIOS.some((scenario) => scenario.id === id)),
    status: z.enum(['detected', 'triaging', 'investigating', 'challenging', 'awaiting_approval', 'mitigating', 'verifying', 'resolved', 'escalated', 'suppressed']),
    createdAt: finiteTime, updatedAt: finiteTime, phaseAt: finiteTime, lastSignalAt: finiteTime, signalCount: z.number().int().positive(), acknowledged: z.boolean(),
    approval: z.object({ decision: z.enum(['approved', 'rejected']), at: finiteTime, note: z.string() }).nullable(),
    challenger: z.object({ at: finiteTime, alternative: z.string(), sideEffect: z.string(), evidenceIds }).nullable(),
    pauseReason: z.string().nullable(),
    verificationSamples: z.array(z.object({ at: finiteTime, value: z.number().finite(), passed: z.boolean(), checks: z.array(z.object({ id: z.string(), source: z.string(), title: z.string(), detail: z.string(), passed: z.boolean() })) })),
    events: z.array(z.object({ id: z.string(), at: finiteTime, actor: z.string(), title: z.string(), detail: z.string(), evidenceIds })),
  })),
});

function load(now: number): OperationsState {
  if (current) return current;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = storedReplay.safeParse(JSON.parse(raw));
      if (parsed.success) {
        current = parsed.data;
        return current;
      }
    }
  } catch { /* Private browsing may disable storage; the replay still works in memory. */ }
  current = initialOperationsState(now);
  return current;
}

function snapshot(now: number): OperationsSnapshot {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(current)); } catch { /* In-memory fallback. */ }
  return { state: structuredClone(current!), scenarios: OPERATIONS_SCENARIOS, serverTime: now };
}

export function readBrowserReplay(now = Date.now()): OperationsSnapshot {
  const state = load(now);
  advanceOperations(state, now);
  return snapshot(now);
}

export function commandBrowserReplay(command: OperationsCommand, now = Date.now()): OperationsSnapshot {
  current = applyOperationsCommand(load(now), command, now);
  return snapshot(now);
}
