'use client';

import { Check, CircleDot } from 'lucide-react';
import { RESPONSE_STAGES } from '@/lib/operations/policies';
import type { OperationsIncident } from '@/lib/operations/types';

export function ResponseTrack({ incident }: { incident: OperationsIncident }) {
  const index = ({ detected: 0, triaging: 0, investigating: 1, challenging: 2, awaiting_approval: 3, mitigating: 3, verifying: 4, resolved: 5, suppressed: 5, escalated: 3 })[incident.status];
  return <div className="ops-response-track" aria-label="Response workflow in this fictional replay"><div className="ops-eyebrow mb-3">Investigate → Decide → Verify · scripted stages</div><ol>{RESPONSE_STAGES.map((stage, position) => {
    const skipped = (incident.status === 'suppressed' && position > 2) || (incident.status === 'escalated' && position === 4);
    const done = !skipped && position < index;
    const current = !skipped && position === index;
    return <li key={stage.name} className={current ? 'current' : done ? 'done' : ''}><span className="ops-track-node">{done ? <Check size={11} /> : <CircleDot size={10} />}</span><span>{stage.name}</span><small>{skipped ? 'Not executed' : current ? 'Current stage' : done ? 'Recorded' : 'Pending'}</small></li>;
  })}</ol><details open className="ops-alternative"><summary>Stage tools &amp; authority</summary>{RESPONSE_STAGES.map((stage) => <div key={stage.name} className="mt-3"><strong>{stage.name}</strong><p><b>Tools &amp; Authority:</b> {stage.authority}</p></div>)}</details></div>;
}
