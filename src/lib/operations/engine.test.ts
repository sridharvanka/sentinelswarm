import { describe, expect, it } from 'vitest';
import { advanceOperations, applyOperationsCommand, ingestSignal, initialOperationsState, OperationsConflict } from './engine';
import { OPERATIONS_SCENARIOS } from './scenarios';
import type { OperationsState } from './types';

function setup(scenarioId = 'checkout-canary') {
  const state = initialOperationsState(0, false);
  const incident = ingestSignal(state, scenarioId, 0);
  // Avoid unrelated auto-ingestion in focused state-machine tests.
  state.lastIngestAt = 1_000_000;
  return { state, incident };
}
function investigate(state: OperationsState) {
  advanceOperations(state, 3_000);
  advanceOperations(state, 8_000);
  advanceOperations(state, 16_000);
  advanceOperations(state, 20_000);
}

describe('Operations replay correlation and boundaries', () => {
  it('correlates repeated signals but opens a new incident after recovery', () => {
    const { state, incident } = setup();
    const duplicate = ingestSignal(state, 'checkout-canary', 1000);
    expect(duplicate.id).toBe(incident.id);
    expect(state.signalsReceived).toBe(2);
    expect(state.signalsCorrelated).toBe(1);
    expect(incident.signalCount).toBe(2);
    incident.status = 'resolved';
    const recurrence = ingestSignal(state, 'checkout-canary', 2000);
    expect(recurrence.id).not.toBe(incident.id);
    expect(state.incidents).toHaveLength(2);
  });

  it('does not group distinct conditions or signals outside the correlation window', () => {
    const { state, incident } = setup();
    ingestSignal(state, 'search-latency', 1);
    const later = ingestSignal(state, 'checkout-canary', 600_001);
    expect(later.id).not.toBe(incident.id);
    expect(state.signalsCorrelated).toBe(0);
  });

  it('requires corroborated investigation before suppressing maintenance noise', () => {
    const { state, incident } = setup('transient-probe');
    expect(incident.status).toBe('detected');
    advanceOperations(state, 3000);
    expect(incident.status).toBe('triaging');
    advanceOperations(state, 8000);
    expect(incident.status).toBe('investigating');
    advanceOperations(state, 16000);
    expect(incident.status).toBe('challenging');
    advanceOperations(state, 20000);
    expect(incident.status).toBe('suppressed');
    expect(incident.approval).toBeNull();
    expect(incident.events.at(-1)?.evidenceIds).toHaveLength(3);
  });

  it('pauses both ingestion and progression, and resumes without fast-forwarding', () => {
    const { state, incident } = setup();
    applyOperationsCommand(state, { action: 'pause' }, 1000);
    advanceOperations(state, 100_000);
    expect(incident.status).toBe('detected');
    expect(state.signalsReceived).toBe(1);
    applyOperationsCommand(state, { action: 'start' }, 100_000);
    advanceOperations(state, 100_001);
    expect(incident.status).toBe('detected');
    advanceOperations(state, 103_000);
    expect(incident.status).toBe('triaging');
  });

  it('does not ingest duplicates at the same poll timestamp', () => {
    const state = initialOperationsState(0, false);
    advanceOperations(state, 10_000);
    advanceOperations(state, 10_000);
    expect(state.signalsReceived).toBe(1);
  });
});

describe('Approval and recovery contracts', () => {
  it('blocks early approval and requires a separate recovery phase', () => {
    const { state, incident } = setup();
    expect(() => applyOperationsCommand(state, { action: 'approve', incidentId: incident.id }, 1)).toThrow(OperationsConflict);
    investigate(state);
    expect(incident.status).toBe('awaiting_approval');
    advanceOperations(state, 50_000);
    expect(incident.status).toBe('awaiting_approval');
    applyOperationsCommand(state, { action: 'acknowledge', incidentId: incident.id }, 50_001);
    expect(incident.status).toBe('awaiting_approval');
    applyOperationsCommand(state, { action: 'approve', incidentId: incident.id, note: 'Reviewed canary evidence.' }, 51_000);
    expect(incident.status).toBe('mitigating');
    expect(incident.approval?.note).toBe('Reviewed canary evidence.');
    advanceOperations(state, 56_000);
    expect(incident.status).toBe('verifying');
    advanceOperations(state, 60_000);
    advanceOperations(state, 64_000);
    expect(incident.status).toBe('verifying');
    advanceOperations(state, 68_000);
    expect(incident.status).toBe('resolved');
    expect(incident.verificationSamples.every((sample) => sample.passed)).toBe(true);
    expect(() => applyOperationsCommand(state, { action: 'approve', incidentId: incident.id }, 70_000)).toThrow(OperationsConflict);
  });

  it('escalates an ineffective mitigation instead of claiming success', () => {
    const { state, incident } = setup('worker-backlog');
    investigate(state);
    applyOperationsCommand(state, { action: 'approve', incidentId: incident.id }, 21_000);
    advanceOperations(state, 26_000);
    advanceOperations(state, 30_000);
    advanceOperations(state, 34_000);
    advanceOperations(state, 38_000);
    expect(incident.status).toBe('escalated');
    expect(incident.verificationSamples).toHaveLength(3);
    expect(incident.verificationSamples.every((sample) => !sample.passed)).toBe(true);
    expect(incident.events.at(-1)?.detail).toContain('has not been executed');
  });

  it.each(['analytics-freshness', 'identity-security', 'settlement-correctness', 'credential-errors'])('never auto-mitigates the specialist-owned %s scenario', (scenarioId) => {
    const { state, incident } = setup(scenarioId);
    investigate(state);
    expect(incident.status).toBe('escalated');
    expect(incident.approval).toBeNull();
    expect(() => applyOperationsCommand(state, { action: 'approve', incidentId: incident.id }, 24_000)).toThrow(OperationsConflict);
  });

  it('records rejection and prevents a later stale approval', () => {
    const { state, incident } = setup();
    investigate(state);
    applyOperationsCommand(state, { action: 'reject', incidentId: incident.id, note: 'Need owner confirmation.' }, 21_000);
    expect(incident.status).toBe('escalated');
    expect(incident.approval?.decision).toBe('rejected');
    expect(() => applyOperationsCommand(state, { action: 'approve', incidentId: incident.id }, 22_000)).toThrow(OperationsConflict);
  });

  it('stops verification when an operator escalates', () => {
    const { state, incident } = setup();
    investigate(state);
    applyOperationsCommand(state, { action: 'approve', incidentId: incident.id }, 21_000);
    advanceOperations(state, 26_000);
    applyOperationsCommand(state, { action: 'escalate', incidentId: incident.id, note: 'Secondary signal worsened.' }, 27_000);
    advanceOperations(state, 100_000);
    expect(incident.status).toBe('escalated');
    expect(incident.verificationSamples).toHaveLength(0);
  });

  it('keeps every action grounded in unique, existing evidence IDs', () => {
    expect(OPERATIONS_SCENARIOS).toHaveLength(10);
    expect(new Set(OPERATIONS_SCENARIOS.map((scenario) => scenario.id)).size).toBe(10);
    for (const scenario of OPERATIONS_SCENARIOS) {
      const evidenceIds = new Set(scenario.evidence.map((evidence) => evidence.id));
      expect(evidenceIds.size).toBe(scenario.evidence.length);
      expect(scenario.action.evidenceIds.every((id) => evidenceIds.has(id))).toBe(true);
      expect(scenario.action.risk).not.toBe('');
      expect(scenario.action.rollback).not.toBe('');
    }
  });

  it('resets replay history without touching unrelated data', () => {
    const { state } = setup();
    const reset = applyOperationsCommand(state, { action: 'reset' }, 5000);
    expect(reset.sequence).toBe(3);
    expect(reset.incidents.every((incident) => incident.events.length === 1)).toBe(true);
    expect(reset.replayStartedAt).toBe(5000);
    expect(reset.signalsCorrelated).toBe(0);
  });
});
