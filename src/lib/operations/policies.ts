import type { Evidence, IncidentScenario, OperationsIncident, RecoveryCheck } from './types';

/** Prescribed scenario checks, not model conclusions or connected telemetry. */
const SAFETY: Record<string, { sideEffect: string; secondary: string; reason: string }> = {
  'checkout-canary': { sideEffect: 'Retry amplification could hide behind a lower aggregate error rate. Check guest checkout independently.', secondary: 'Guest checkout probe passes; stable control remains within its error objective.', reason: 'Blast-radius gate: rerouting the 5% cohort requires the commerce owner.' },
  'search-latency': { sideEffect: 'A flag rollback can change ranking and shift load to the database. Check error rate and pool wait.', secondary: 'Search probe passes; pool wait and error rate converge without a control-region regression.', reason: 'Blast-radius gate: changing a regional query planner requires its owner.' },
  'worker-backlog': { sideEffect: 'More workers may amplify provider throttling and retries instead of draining the queue.', secondary: 'Queue drain fails: completion rate remains below arrival rate and provider throttles persist.', reason: 'Conflicting hypotheses: worker saturation and provider throttling coexist. An owner must approve the bounded trial.' },
  'cache-cost': { sideEffect: 'A longer TTL can lower spend while serving stale recommendations.', secondary: 'Recommendation probe passes and freshness stays inside the 15-minute fixture budget.', reason: 'Missing primary policy evidence: an owner must confirm freshness requirements before restoring TTL.' },
  'payment-dependency': { sideEffect: 'Failover and retries can duplicate authorizations. Availability alone cannot establish payment correctness.', secondary: 'Standby probe passes, but settlement reconciliation is missing. Duplicate authorization exclusion is unverified.', reason: 'Missing correctness telemetry and blast-radius gate: payments owner approval is required.' },
  'analytics-freshness': { sideEffect: 'A non-idempotent backfill can duplicate financial data or propagate an incorrect schema mapping.', secondary: 'Owner-confirmed mapping, partition completeness, and reconciled backfill required.', reason: 'Missing primary evidence: the data owner has not confirmed the schema mapping. No backfill may execute.' },
  'identity-security': { sideEffect: 'Credential revocation could interrupt a legitimate worker; a stale rotation and unauthorized access remain competing explanations.', secondary: 'Verified caller identity and security-owner review required.', reason: 'Conflicting hypotheses: stale credentials versus an unauthorized caller. Security must establish identity.' },
  'settlement-correctness': { sideEffect: 'Deleting or reversing records is irreversible and could conceal an accounting discrepancy.', secondary: 'Ledger invariants and external settlement reconciliation required.', reason: 'Irreversible-mutation gate and missing settlement confirmation: only finance may authorize a repair.' },
  'credential-errors': { sideEffect: 'Retry amplification and another key rotation could prolong the outage or exhaust retention.', secondary: 'Partner acceptance, successful signed probe, and retained-queue drain required.', reason: 'Missing primary evidence: the partner has not acknowledged the replacement key. Credential changes require its owner.' },
  'transient-probe': { sideEffect: 'Aggregate health could mask one failing cohort. Independent probes and customer errors must corroborate suppression.', secondary: 'Three independent probes pass and customer error rate remains within its objective.', reason: 'No execution proposed: corroborated maintenance noise can be suppressed.' },
};

export function scenarioSafety(scenario: IncidentScenario) {
  const safety = SAFETY[scenario.id];
  if (!safety) throw new Error(`No safety policy for ${scenario.id}`);
  return safety;
}

export function recoveryChecks(scenario: IncidentScenario, incident: OperationsIncident, sample: number, value: number): RecoveryCheck[] {
  const primaryPassed = Number.isFinite(value) && (scenario.metric.direction === 'above' ? value <= scenario.metric.threshold : value >= scenario.metric.threshold);
  const make = (key: string, title: string, detail: string, passed: boolean): RecoveryCheck => ({
    id: `${incident.id}-REC-${sample}-${key}`, source: 'Scripted post-action observation', title, detail, passed,
  });
  return [
    make('metric', scenario.metric.name, `${value}${scenario.metric.unit}; objective ${scenario.metric.direction === 'above' ? '≤' : '≥'} ${scenario.metric.threshold}${scenario.metric.unit}. Fictional observation ${sample}.`, primaryPassed),
    make('probe', 'Independent service probe', scenario.action.verificationFails ? 'Scripted probe remains degraded after the trial.' : 'Scripted independent service probe passes after the action.', !scenario.action.verificationFails),
    make('guardrail', 'Secondary correctness / drain check', scenarioSafety(scenario).secondary, !scenario.action.verificationFails && scenario.id !== 'payment-dependency'),
  ];
}

export function incidentEvidence(scenario: IncidentScenario, incident: OperationsIncident): Evidence[] {
  return [...scenario.evidence, ...incident.verificationSamples.flatMap((sample) => sample.checks)];
}

export const RESPONSE_STAGES = [
  { name: 'Correlate', authority: 'Read alert fixtures; propose grouping and ownership; no external writes.' },
  { name: 'Investigate', authority: 'Read alerts, canary deltas, and dependency evidence; propose hypotheses; no execution.' },
  { name: 'Challenge', authority: 'Read counter-evidence and risks; challenge the plan; cannot approve changes.' },
  { name: 'Decide', authority: 'Read evidence and risk; propose a bounded action; execution requires explicit human approval.' },
  { name: 'Verify', authority: 'Read scripted post-action probes, metrics, and guardrails; close only after all checks pass.' },
] as const;
