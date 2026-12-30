'use client';

import { useId } from 'react';
import type { IncidentScenario, OperationsIncident } from '@/lib/operations/types';

export function MetricChart({ scenario, incident }: { scenario: IncidentScenario; incident: OperationsIncident }) {
  const id = useId();
  const metric = scenario.metric;
  const before = [1, 1.05, 0.95, 1.02, 0.98].map((factor) => metric.baseline * factor);
  const breach = [0.7, 0.94, 0.86, 1, 0.97, 1].map((factor) => metric.breached * factor);
  const values = [...before, ...breach, ...incident.verificationSamples.map((sample) => sample.value)];
  const max = Math.max(metric.threshold * 1.4, ...values, 1) * 1.15;
  const x = (index: number) => 32 + index * (416 / Math.max(values.length - 1, 1));
  const y = (value: number) => 126 - (value / max) * 104;
  const points = values.map((value, index) => `${x(index)},${y(value)}`).join(' ');
  const current = values[values.length - 1];
  const recovered = incident.status === 'resolved';
  return (
    <figure className="ops-chart">
      <figcaption className="flex flex-wrap items-start justify-between gap-2">
        <div><span className="ops-eyebrow">Primary recovery signal</span><h4 className="mt-1 text-sm font-medium text-slate-200">{metric.name}</h4></div>
        <div className="text-right"><span className={`text-2xl font-semibold tracking-tight ${recovered ? 'text-emerald-300' : 'text-slate-100'}`}>{Number(current.toFixed(2)).toLocaleString()}<span className="ml-1 text-xs font-normal text-slate-500">{metric.unit}</span></span><p className="mt-1 text-[11px] text-slate-500">Baseline {metric.baseline}{metric.unit}</p></div>
      </figcaption>
      <svg viewBox="0 0 480 154" role="img" aria-labelledby={`${id}-title ${id}-desc`} className="mt-2 w-full">
        <title id={`${id}-title`}>{metric.name}, fictional replay samples</title>
        <desc id={`${id}-desc`}>Baseline {metric.baseline}, breach {metric.breached}, objective {metric.direction === 'above' ? 'at most' : 'at least'} {metric.threshold} {metric.unit}. {incident.verificationSamples.length} recovery observations recorded.</desc>
        {[0, 0.5, 1].map((fraction) => <g key={fraction}><line x1="32" y1={y(max * fraction)} x2="448" y2={y(max * fraction)} stroke="#1c293b" strokeWidth="1" /><text x="26" y={y(max * fraction) + 3} textAnchor="end" fill="#64748b" fontSize="9">{Number((max * fraction).toFixed(1))}</text></g>)}
        <line x1="32" y1={y(metric.threshold)} x2="448" y2={y(metric.threshold)} stroke="#c7923f" strokeDasharray="4 4" opacity=".8" />
        <text x="448" y={y(metric.threshold) - 5} textAnchor="end" fill="#d6aa63" fontSize="9">Objective {metric.threshold}{metric.unit}</text>
        <polyline points={values.map((_, index) => `${x(index)},${y(metric.baseline)}`).join(' ')} fill="none" stroke="#475569" strokeDasharray="3 4" strokeWidth="1.5" />
        <polyline points={points} fill="none" stroke={recovered ? '#6ee7b7' : '#67c7ed'} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(values.length - 1)} cy={y(current)} r="4" fill={recovered ? '#6ee7b7' : '#67c7ed'} stroke="#0d1521" strokeWidth="2" />
        <text x="32" y="147" fill="#64748b" fontSize="9">Before detection</text><text x="448" y="147" fill="#64748b" fontSize="9" textAnchor="end">{incident.verificationSamples.length ? 'Recovery observations' : 'Alert window'}</text>
      </svg>
      <p className="text-[11px] leading-relaxed text-slate-500">Illustrative replay series. Recovery points are recorded by the replay verifier, not a connected monitoring service.</p>
    </figure>
  );
}
