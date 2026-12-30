import { describe, expect, it } from 'vitest';
import { advanceOperations, applyOperationsCommand, ingestSignal, initialOperationsState } from './engine';
import { getScenario, OPERATIONS_SCENARIOS } from './scenarios';
import { incidentEvidence, recoveryChecks, scenarioSafety } from './policies';
import { incidentMarkdown, replayJson } from './export';

function investigated(id = 'checkout-canary') {
  const state = initialOperationsState(0, false);
  state.lastIngestAt = 1_000_000;
  const incident = ingestSignal(state, id, 0);
  for (const at of [3000, 8000, 16000]) advanceOperations(state, at);
  return { state, incident };
}

describe('Challenge, recovery, and portable evidence', () => {
  it('stops recovery when fresh contradictory telemetry arrives after mitigation', () => {
    const { state, incident } = investigated();
    advanceOperations(state, 20000);
    applyOperationsCommand(state, { action: 'approve', incidentId: incident.id }, 21000);
    advanceOperations(state, 26000);
    advanceOperations(state, 30000);
    expect(incident.verificationSamples).toHaveLength(1);
    ingestSignal(state, incident.scenarioId, 31000);
    advanceOperations(state, 50000);
    expect(incident.status).toBe('escalated');
    expect(incident.pauseReason).toContain('fresh breach');
  });
  it('cannot release a recommendation or approve before the counter-hypothesis check', () => {
    const { state, incident } = investigated();
    expect(incident.status).toBe('challenging');
    expect(incident.challenger).toBeNull();
    expect(() => applyOperationsCommand(state, { action: 'approve', incidentId: incident.id }, 17000)).toThrow();
    advanceOperations(state, 20000);
    expect(incident.challenger?.alternative).toBe(getScenario(incident.scenarioId).alternative);
    expect(incident.events.findIndex((event) => event.actor === 'Challenger')).toBeLessThan(incident.events.findIndex((event) => event.actor === 'Response planner'));
    expect(incident.pauseReason).toContain('Blast-radius gate');
  });

  it('does not resolve a payment incident when metrics and probes pass but correctness evidence is missing', () => {
    const { state, incident } = investigated('payment-dependency');
    advanceOperations(state, 20000);
    applyOperationsCommand(state, { action: 'approve', incidentId: incident.id }, 21000);
    for (const at of [26000, 30000, 34000, 38000]) advanceOperations(state, at);
    expect(incident.status).toBe('escalated');
    expect(incident.verificationSamples.every((sample) => sample.checks[0].passed && sample.checks[1].passed)).toBe(true);
    expect(incident.verificationSamples.every((sample) => !sample.checks[2].passed)).toBe(true);
    expect(incident.pauseReason).toContain('Primary metric improvement alone is insufficient');
  });

  it.each(OPERATIONS_SCENARIOS.map((scenario) => scenario.id))('grounds all %s decision events in existing evidence and declares the safety boundary', (id) => {
    const { state, incident } = investigated(id);
    advanceOperations(state, 20000);
    const scenario = getScenario(id);
    expect(scenarioSafety(scenario).sideEffect).not.toBe('');
    expect(incident.challenger).not.toBeNull();
    if (scenario.action.mode === 'approval') {
      applyOperationsCommand(state, { action: 'approve', incidentId: incident.id }, 21000);
      for (const at of [26000, 30000, 34000, 38000]) advanceOperations(state, at);
      expect(incident.verificationSamples).toHaveLength(3);
      expect(incident.verificationSamples.every((sample) => sample.checks.length === 3)).toBe(true);
    }
    const ids = new Set(incidentEvidence(scenario, incident).map((item) => item.id));
    expect(incident.events.every((event) => event.evidenceIds.every((ref) => ids.has(ref)))).toBe(true);
    const markdown = incidentMarkdown(incident, scenario);
    expect(markdown).toContain('FICTIONAL SIMULATION');
    expect(markdown).toContain('## Decision trail');
    for (const ref of markdown.matchAll(/\]\(#evidence-([^)]*)\)/g)) expect(markdown).toContain(`id="evidence-${ref[1]}"`);
    const exported = JSON.parse(replayJson({ state, scenarios: OPERATIONS_SCENARIOS, serverTime: 38000 }));
    expect(exported.mode).toBe('fictional-deterministic');
    expect(exported.state.incidents[0]).toEqual(incident);
  });

  it('rejects non-finite primary observations', () => {
    const { incident } = investigated();
    expect(recoveryChecks(getScenario(incident.scenarioId), incident, 1, NaN)[0].passed).toBe(false);
  });

  it('exports an uninvestigated incident without implying execution or recovery', () => {
    const { incident } = investigated();
    const markdown = incidentMarkdown(incident, getScenario(incident.scenarioId));
    expect(markdown).toContain('challenge pending');
    expect(markdown).toContain('No post-action observations recorded');
  });
});
