import { advanceOperations, applyOperationsCommand, initialOperationsState } from './engine';
import { OPERATIONS_SCENARIOS } from './scenarios';
import type { OperationsCommand, OperationsSnapshot, OperationsState } from './types';

const STORAGE_KEY = 'sentinelswarm-public-replay-v1';
let current: OperationsState | null = null;

function load(now: number): OperationsState {
  if (current) return current;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as OperationsState;
      if (parsed.schema === 1 && Array.isArray(parsed.incidents) && parsed.incidents.every((incident) => OPERATIONS_SCENARIOS.some((scenario) => scenario.id === incident.scenarioId))) {
        current = parsed;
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
