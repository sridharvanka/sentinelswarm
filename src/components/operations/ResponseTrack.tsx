'use client';

import { Check, CircleDot, LockKeyhole } from 'lucide-react';
import type { OperationsIncident } from '@/lib/operations/types';

export function ResponseTrack({ incident }: { incident: OperationsIncident }) {
  const index = ({ detected: 0, triaging: 0, investigating: 1, awaiting_approval: 3, mitigating: 3, verifying: 4, resolved: 5, suppressed: 2, escalated: 3 })[incident.status];
  const specialist = incident.status === 'escalated';
  const stages = [
    { name: 'Correlate', permission: 'Group signals' },
    { name: 'Investigate', permission: 'Read evidence' },
    { name: 'Plan', permission: 'Propose only' },
    { name: specialist ? 'Handoff' : 'Owner gate', permission: specialist ? 'Human decides' : 'Approval required' },
    { name: 'Verify', permission: 'Observe recovery' },
  ];
  return <div className="ops-response-track" aria-label="Response workflow in this fictional replay"><div className="ops-eyebrow mb-3">How this is being handled</div><ol>{stages.map((stage, position) => {
    const skipped = incident.status === 'suppressed' && position > 1;
    const done = !skipped && position < index;
    const current = !skipped && position === index && incident.status !== 'suppressed';
    return <li key={stage.name} className={current ? 'current' : done ? 'done' : ''}><span className="ops-track-node">{done ? <Check size={11} /> : position === 3 ? <LockKeyhole size={10} /> : <CircleDot size={10} />}</span><span>{stage.name}</span><small>{skipped ? 'Not needed' : stage.permission}</small></li>;
  })}</ol></div>;
}
