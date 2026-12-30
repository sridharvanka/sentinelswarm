import { getScenario, OPERATIONS_SCENARIOS } from './scenarios';
import { recoveryChecks, scenarioSafety } from './policies';
import { isActiveIncident, type IncidentStatus, type OperationsCommand, type OperationsIncident, type OperationsState } from './types';

export class OperationsConflict extends Error {}

function event(incident: OperationsIncident, now: number, actor: string, title: string, detail: string, evidenceIds: string[] = []) {
  incident.events.push({ id: crypto.randomUUID(), at: now, actor, title, detail, evidenceIds });
  incident.updatedAt = now;
}

function transition(incident: OperationsIncident, status: IncidentStatus, now: number, actor: string, title: string, detail: string, evidenceIds: string[] = []) {
  incident.status = status;
  incident.phaseAt = now;
  event(incident, now, actor, title, detail, evidenceIds);
}

export function ingestSignal(state: OperationsState, scenarioId: string, now: number): OperationsIncident {
  const scenario = getScenario(scenarioId);
  state.signalsReceived++;
  // Same service + condition + region, still open, within a ten-minute correlation window.
  const existing = state.incidents.find((item) => item.scenarioId === scenarioId && isActiveIncident(item) && now - item.lastSignalAt < 600_000);
  if (existing) {
    state.signalsCorrelated++;
    existing.signalCount++;
    existing.lastSignalAt = now;
    event(existing, now, 'Signal correlator', 'Related signal joined this incident', `Matched ${scenario.service}, ${scenario.region}, and the same alert condition. No duplicate page was created.`, [scenario.evidence[state.signalsCorrelated % scenario.evidence.length].id]);
    if (existing.status === 'verifying') {
      existing.pauseReason = 'Conflicting primary telemetry: a fresh breach arrived during recovery. Existing passing windows cannot establish recovery.';
      transition(existing, 'escalated', now, 'Recovery verifier', 'Fresh breach interrupted recovery verification', existing.pauseReason, [scenario.evidence[0].id]);
    }
    // Bound repeat notifications without dropping the original evidence and decision trail.
    if (existing.events.length > 100) {
      const redundant = existing.events.findIndex((item) => item.title === 'Related signal joined this incident');
      if (redundant >= 0) existing.events.splice(redundant, 1);
    }
    return existing;
  }
  state.sequence++;
  const incident: OperationsIncident = {
    id: `INC-${String(1000 + state.sequence)}`, scenarioId, status: 'detected', createdAt: now, updatedAt: now, phaseAt: now,
    lastSignalAt: now, signalCount: 1, acknowledged: false, approval: null, challenger: null, pauseReason: null, verificationSamples: [], events: [],
  };
  event(incident, now, scenario.sources[0], 'Signal received', scenario.impact, [scenario.evidence[0].id]);
  state.incidents.unshift(incident);
  if (state.incidents.length > 100) {
    const oldestClosed = state.incidents.findLastIndex((item) => !isActiveIncident(item));
    if (oldestClosed >= 0) state.incidents.splice(oldestClosed, 1);
  }
  return incident;
}

export function initialOperationsState(now: number, seed = true): OperationsState {
  const state: OperationsState = { schema: 1, replayRunning: true, replayStartedAt: now, lastIngestAt: now, sequence: 0, signalsReceived: 0, signalsCorrelated: 0, incidents: [] };
  if (seed) {
    for (const id of ['checkout-canary', 'search-latency', 'analytics-freshness']) ingestSignal(state, id, now);
  }
  return state;
}

/** Deterministic replay, advanced by console polling. No external systems are queried or changed. */
export function advanceOperations(state: OperationsState, now: number): void {
  if (!state.replayRunning) return;
  if (now - state.lastIngestAt >= 10_000) {
    const scenario = OPERATIONS_SCENARIOS[state.signalsReceived % OPERATIONS_SCENARIOS.length];
    ingestSignal(state, scenario.id, now);
    state.lastIngestAt = now;
  }
  for (const incident of state.incidents) {
    const scenario = getScenario(incident.scenarioId);
    const elapsed = now - incident.phaseAt;
    if (incident.status === 'detected' && elapsed >= 3_000) {
      transition(incident, 'triaging', now, 'Signal correlator', 'Related telemetry grouped; owner identified', `Grouped by service, region, and alert condition. Routed to ${scenario.team}.`, [scenario.evidence[0].id]);
    } else if (incident.status === 'triaging' && elapsed >= 5_000) {
      transition(incident, 'investigating', now, 'Investigator', 'Comparing control, change history, and customer impact', 'Testing the leading explanation against independent evidence. The hypothesis remains provisional.', scenario.evidence.map((item) => item.id));
    } else if (incident.status === 'investigating' && elapsed >= 8_000) {
      transition(incident, 'challenging', now, 'Challenger', 'Counter-hypothesis and side effects under review', `${scenario.alternative} ${scenarioSafety(scenario).sideEffect}`, scenario.evidence.map((item) => item.id));
    } else if (incident.status === 'challenging' && elapsed >= 4_000) {
      incident.challenger = { at: now, alternative: scenario.alternative, sideEffect: scenarioSafety(scenario).sideEffect, evidenceIds: scenario.evidence.map((item) => item.id) };
      event(incident, now, 'Challenger', 'Challenge recorded before recommendation', `${scenario.alternative} ${scenarioSafety(scenario).sideEffect} Still needed: ${scenario.missingEvidence}`, incident.challenger.evidenceIds);
      if (scenario.action.mode === 'observe') {
        transition(incident, 'suppressed', now, 'Noise filter', 'Maintenance noise suppressed after independent checks recovered', scenario.action.detail, scenario.action.evidenceIds);
      } else if (scenario.action.mode === 'human') {
        incident.pauseReason = scenarioSafety(scenario).reason;
        transition(incident, 'escalated', now, 'Response coordinator', 'Specialist review required; no automatic change', `${scenario.action.detail} Missing evidence: ${scenario.missingEvidence}`, scenario.action.evidenceIds);
      } else {
        incident.pauseReason = scenarioSafety(scenario).reason;
        transition(incident, 'awaiting_approval', now, 'Response planner', 'Bounded mitigation prepared for owner approval', `${scenario.action.title}. Risk: ${scenario.action.risk}`, scenario.action.evidenceIds);
      }
    } else if (incident.status === 'mitigating' && elapsed >= 5_000) {
      transition(incident, 'verifying', now, 'Recovery verifier', 'Replay mitigation applied; observing recovery', 'Require three consecutive windows with primary metric, independent probe, and secondary correctness / drain checks passing. All observations are scripted fixtures.', scenario.action.evidenceIds);
    } else if (incident.status === 'verifying' && elapsed >= 4_000) {
      const value = scenario.action.verificationFails ? scenario.metric.breached : scenario.metric.baseline;
      const checks = recoveryChecks(scenario, incident, incident.verificationSamples.length + 1, value);
      const passed = checks.every((check) => check.passed);
      incident.verificationSamples.push({ at: now, value, passed, checks });
      incident.phaseAt = now;
      event(incident, now, 'Recovery verifier', `Observation ${incident.verificationSamples.length}/3: ${passed ? 'all checks pass' : 'recovery incomplete'}`, checks.map((check) => `${check.title}: ${check.passed ? 'PASS' : 'FAIL / MISSING'} — ${check.detail}`).join(' '), checks.map((check) => check.id));
      if (incident.verificationSamples.length >= 3) {
        if (incident.verificationSamples.slice(-3).every((sample) => sample.passed)) {
          transition(incident, 'resolved', now, 'Recovery verifier', 'Recovery verified across three replay windows', 'Primary metric, independent probe, and secondary checks passed in all three fictional observation windows. This is not a production recovery claim.', checks.map((check) => check.id));
        } else {
          incident.pauseReason = `Recovery gate: ${checks.filter((check) => !check.passed).map((check) => check.title).join(', ')} failed or lacks evidence. Primary metric improvement alone is insufficient.`;
          transition(incident, 'escalated', now, 'Recovery verifier', 'Mitigation did not recover the service; rollback proposed', `No further automated changes. ${scenario.action.rollback} The owner must approve the rollback; it has not been executed.`, scenario.action.evidenceIds);
        }
      }
    }
  }
}

export function applyOperationsCommand(state: OperationsState, command: OperationsCommand, now: number): OperationsState {
  if (command.action === 'reset') return initialOperationsState(now);
  if (command.action === 'start') {
    if (!state.replayRunning) {
      // Resume from this point; do not fast-forward through time spent paused.
      state.lastIngestAt = now;
      for (const incident of state.incidents) incident.phaseAt = now;
    }
    state.replayRunning = true;
    return state;
  }
  if (command.action === 'pause') { state.replayRunning = false; return state; }
  if (command.action === 'inject') { ingestSignal(state, command.scenarioId, now); return state; }
  const incident = state.incidents.find((item) => item.id === command.incidentId);
  if (!incident) throw new OperationsConflict('This incident is no longer available. Refresh the queue.');
  if (!isActiveIncident(incident)) throw new OperationsConflict('This incident is already closed.');
  const scenario = getScenario(incident.scenarioId);
  if (command.action === 'acknowledge') {
    if (!incident.acknowledged) {
      incident.acknowledged = true;
      event(incident, now, 'Local operator', 'Incident acknowledged', 'An operator has seen this incident. This does not approve the proposed action.');
    }
    return state;
  }
  if (command.action === 'escalate') {
    incident.pauseReason = command.note?.trim() || 'Operator requested owner review; automatic progression stopped.';
    transition(incident, 'escalated', now, 'Local operator', 'Operator requested an engineer', command.note?.trim() || 'Automation stopped for owner review. No further replay action will be taken.');
    return state;
  }
  if (incident.status !== 'awaiting_approval' || scenario.action.mode !== 'approval' || incident.approval || !incident.challenger) {
    throw new OperationsConflict('This action is not awaiting approval. The incident may have changed in another tab.');
  }
  const approved = command.action === 'approve';
  const note = command.note?.trim() || (approved ? 'Approved the bounded mitigation in the fictional replay.' : 'Rejected the proposed mitigation; request owner investigation.');
  incident.approval = { decision: approved ? 'approved' : 'rejected', at: now, note };
  incident.pauseReason = approved ? null : `Human rejected the proposal: ${note}`;
  transition(incident, approved ? 'mitigating' : 'escalated', now, 'Local operator', approved ? 'Replay action approved; mitigation starting' : 'Action rejected; handed to the owner', note, scenario.action.evidenceIds);
  return state;
}
