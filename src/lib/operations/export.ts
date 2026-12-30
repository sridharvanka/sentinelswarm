import { incidentEvidence } from './policies';
import { STATUS_LABELS, type IncidentScenario, type OperationsIncident, type OperationsSnapshot } from './types';

const text = (value: string) => value.replace(/[\\`*_{}\[\]<>#|]/g, '\\$&').replace(/\r?\n/g, ' ');
const timestamp = (at: number) => new Date(at).toISOString();

/** Evidence IDs are portable anchors, including the recorded post-action checks. */
export function incidentMarkdown(incident: OperationsIncident, scenario: IncidentScenario): string {
  const evidence = incidentEvidence(scenario, incident);
  const refs = (ids: string[]) => ids.map((id) => `[${id}](#evidence-${id.toLowerCase()})`).join(', ') || 'None recorded';
  return [
    `# ${incident.id}: ${text(scenario.title)}`,
    '> INTERACTIVE DEMO · FICTIONAL SIMULATION. Scripted fixtures; no live telemetry, AI calls, or external changes.',
    '## Incident',
    `- Status: ${STATUS_LABELS[incident.status]}`,
    `- Service / region: ${text(scenario.service)} / ${text(scenario.region)}`,
    `- Owner / priority: ${text(scenario.team)} / ${scenario.severity}`,
    `- Opened: ${timestamp(incident.createdAt)}`,
    `- Impact: ${text(scenario.impact)}`,
    '## Investigation and challenge',
    `- Working hypothesis (prescribed): ${text(scenario.hypothesis)}`,
    `- Counter-hypothesis: ${text(scenario.alternative)}`,
    `- Challenger: ${incident.challenger ? `${timestamp(incident.challenger.at)}; ${text(incident.challenger.sideEffect)}` : 'Not yet recorded; no action can be approved.'}`,
    `- Missing evidence: ${text(scenario.missingEvidence)}`,
    '## Decision',
    `- ${incident.challenger ? 'Proposed action' : 'Unreleased scenario plan (challenge pending)'}: ${text(scenario.action.title)}`,
    `- Risk: ${text(scenario.action.risk)}`,
    `- Undo / follow-up: ${text(scenario.action.rollback)}`,
    `- Action evidence: ${refs(scenario.action.evidenceIds)}`,
    `- Approval: ${incident.approval ? `${incident.approval.decision} at ${timestamp(incident.approval.at)} — ${text(incident.approval.note)}` : 'None. A proposed action is not executed or recovered.'}`,
    `- Why paused: ${text(incident.pauseReason || 'No owner decision pending.')}`,
    '## Post-action recovery verification',
    'Require three consecutive windows in which the primary metric, independent probe, and secondary correctness / drain checks all pass.',
    ...(incident.verificationSamples.length ? incident.verificationSamples.map((sample, i) => `- Window ${i + 1}, ${timestamp(sample.at)}: ${sample.passed ? 'PASS' : 'FAIL / MISSING'} — ${refs(sample.checks.map((check) => check.id))}`) : ['- No post-action observations recorded. Recovery has not been verified.']),
    '## Decision trail',
    ...incident.events.map((event) => `- ${timestamp(event.at)} · ${text(event.actor)} · ${text(event.title)}: ${text(event.detail)} (${refs(event.evidenceIds)})`),
    '## Evidence records',
    ...evidence.flatMap((item) => [`<a id="evidence-${item.id.toLowerCase()}"></a>`, `### ${item.id} — ${text(item.title)}`, `Source: ${text(item.source)}`, text(item.detail)]),
    '## Follow-up for the incident review',
    '- Confirm unresolved hypotheses and missing telemetry with the service owner.',
    '- Assign corrective work; a replay does not establish that a production fix shipped.',
  ].join('\n\n') + '\n';
}

export function replayJson(snapshot: OperationsSnapshot): string {
  return JSON.stringify({ format: 'sentinelswarm-replay', version: 2, mode: 'fictional-deterministic', exportedAt: timestamp(snapshot.serverTime), ...snapshot }, null, 2) + '\n';
}

export function downloadExport(filename: string, content: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
