export type IncidentStatus = 'detected' | 'triaging' | 'investigating' | 'challenging' | 'awaiting_approval' | 'mitigating' | 'verifying' | 'resolved' | 'escalated' | 'suppressed';
export type SignalKind = 'canary' | 'error' | 'latency' | 'data' | 'capacity' | 'security' | 'dependency' | 'cost' | 'correctness' | 'noise';
export type Severity = 'P0' | 'P1' | 'P2' | 'P3';
export interface Evidence {
  id: string;
  source: string;
  title: string;
  detail: string;
}
export interface IncidentScenario {
  id: string;
  kind: SignalKind;
  title: string;
  service: string;
  region: string;
  severity: Severity;
  team: string;
  sources: string[];
  impact: string;
  hypothesis: string;
  alternative: string;
  missingEvidence: string;
  evidence: Evidence[];
  metric: { name: string; unit: string; baseline: number; breached: number; threshold: number; direction: 'above' | 'below' };
  action: { title: string; detail: string; risk: string; rollback: string; evidenceIds: string[]; mode: 'approval' | 'human' | 'observe'; verificationFails?: boolean };
}
export interface IncidentEvent {
  id: string;
  at: number;
  actor: string;
  title: string;
  detail: string;
  evidenceIds: string[];
}
export interface RecoveryCheck extends Evidence {
  passed: boolean;
}
export interface ChallengerCheck {
  at: number;
  alternative: string;
  sideEffect: string;
  evidenceIds: string[];
}
export interface OperationsIncident {
  id: string;
  scenarioId: string;
  status: IncidentStatus;
  createdAt: number;
  updatedAt: number;
  phaseAt: number;
  lastSignalAt: number;
  signalCount: number;
  acknowledged: boolean;
  approval: null | { decision: 'approved' | 'rejected'; at: number; note: string };
  challenger: ChallengerCheck | null;
  pauseReason: string | null;
  verificationSamples: Array<{ at: number; value: number; passed: boolean; checks: RecoveryCheck[] }>;
  events: IncidentEvent[];
}
export interface OperationsState {
  schema: 1;
  replayRunning: boolean;
  replayStartedAt: number;
  lastIngestAt: number;
  sequence: number;
  signalsReceived: number;
  signalsCorrelated: number;
  incidents: OperationsIncident[];
}
export interface OperationsSnapshot {
  state: OperationsState;
  scenarios: IncidentScenario[];
  serverTime: number;
}
export type OperationsCommand =
  | { action: 'start' }
  | { action: 'pause' }
  | { action: 'reset' }
  | { action: 'inject'; scenarioId: string }
  | { action: 'acknowledge' | 'escalate' | 'approve' | 'reject'; incidentId: string; note?: string };

export const STATUS_LABELS: Record<IncidentStatus, string> = {
  detected: 'New signal', triaging: 'Correlating', investigating: 'Investigating',
  challenging: 'Challenging the plan', awaiting_approval: 'Needs approval', mitigating: 'Mitigating', verifying: 'Verifying recovery',
  resolved: 'Recovered', escalated: 'Needs an engineer', suppressed: 'Noise suppressed',
};
export const TERMINAL_STATUSES: IncidentStatus[] = ['resolved', 'escalated', 'suppressed'];
export const isActiveIncident = (incident: OperationsIncident) => !['resolved', 'suppressed'].includes(incident.status);
