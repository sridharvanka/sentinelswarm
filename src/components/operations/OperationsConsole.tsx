'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, ArrowDownRight, ArrowRight, Bell, Check, CheckCircle2, ChevronRight,
  CircleDot, Clock3, ExternalLink, FileCheck2, Filter, Gauge, GitBranch, Layers3,
  Loader2, Network, Pause, Play, Plus, Radio, RotateCcw, Search, ShieldCheck,
  ShieldAlert, UserRound, X,
} from 'lucide-react';
import { isActiveIncident, STATUS_LABELS, type OperationsCommand, type OperationsIncident, type OperationsSnapshot } from '@/lib/operations/types';
import type { SwarmTicketState } from '@/lib/swarm/types';
import { PUBLIC_DEMO, apiPath } from '@/lib/public-demo';
import { readBrowserReplay, commandBrowserReplay } from '@/lib/operations/browser-replay';
import { incidentEvidence } from '@/lib/operations/policies';
import { downloadExport, incidentMarkdown, replayJson } from '@/lib/operations/export';
import { ResponseTrack } from './ResponseTrack';
import { MetricChart } from './MetricChart';

type View = 'incidents' | 'fleet' | 'activity' | 'approvals';
type Scope = 'open' | 'attention' | 'closed' | 'all';

const STATUS_STYLE: Record<string, string> = {
  detected: 'ops-status-neutral', triaging: 'ops-status-blue', investigating: 'ops-status-blue', challenging: 'ops-status-purple',
  awaiting_approval: 'ops-status-amber', mitigating: 'ops-status-purple', verifying: 'ops-status-blue',
  resolved: 'ops-status-green', escalated: 'ops-status-red', suppressed: 'ops-status-neutral',
};
const KIND_LABELS: Record<string, string> = { canary: 'Canary', error: 'Error', latency: 'Latency', data: 'Data freshness', capacity: 'Capacity', security: 'Security', dependency: 'Dependency', cost: 'Cost', correctness: 'Correctness', noise: 'Noise' };
const NEXT_STEP: Record<string, string> = {
  detected: 'The correlator will check related signals and route an owner.', triaging: 'Independent sources are being compared before an investigation is opened.',
  challenging: 'The challenger checks counter-evidence and side effects before any recommendation is released.',
  investigating: 'The investigator is checking a working hypothesis and preparing a bounded response.', awaiting_approval: 'An operator must approve or reject the proposed action. Nothing has changed yet.',
  mitigating: 'The approved action is running in the replay. Recovery has not been established.', verifying: 'Checking the primary metric, independent probe, and secondary guardrail across three windows. Any missing or failed check prevents recovery.',
  resolved: 'All required checks passed in three fictional windows. Review the decision trail for follow-up work.', escalated: 'Automation is stopped. The named service owner must decide how to proceed.',
  suppressed: 'Independent checks recovered during scheduled maintenance. A new failure can open a fresh incident.',
};
const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function age(at: number, now: number) { const seconds = Math.max(0, Math.floor((now - at) / 1000)); return seconds < 60 ? `${seconds}s` : seconds < 3600 ? `${Math.floor(seconds / 60)}m` : `${Math.floor(seconds / 3600)}h`; }
function Status({ incident }: { incident: OperationsIncident }) { return <span className={`ops-status ${STATUS_STYLE[incident.status]}`}><span className="h-1.5 w-1.5 rounded-full bg-current" />{STATUS_LABELS[incident.status]}</span>; }
function Severity({ value }: { value: string }) { return <span className={`ops-severity ${value === 'P0' ? 'ops-severity-critical' : value === 'P1' ? 'ops-severity-high' : 'ops-severity-normal'}`}>{value}</span>; }

interface Props {
  liveTickets: SwarmTicketState[];
  onOpenLiveTicket: (id: string) => void;
  onOpenLab: () => void;
}

export function OperationsConsole({ liveTickets, onOpenLiveTicket, onOpenLab }: Props) {
  const [snapshot, setSnapshot] = useState<OperationsSnapshot | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<View>('incidents');
  const [scope, setScope] = useState<Scope>('open');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [severity, setSeverity] = useState('all');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [injectOpen, setInjectOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [detailTab, setDetailTab] = useState<'overview' | 'evidence' | 'timeline'>('overview');
  const [evidenceFocus, setEvidenceFocus] = useState<string | null>(null);
  const [decision, setDecision] = useState<OperationsIncident | null>(null);
  const [decisionChecked, setDecisionChecked] = useState(false);
  const [note, setNote] = useState('');
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const mutating = useRef(false);
  const requestGeneration = useRef(0);
  const dialogRef = useRef<HTMLElement>(null);

  const accept = useCallback((data: OperationsSnapshot) => {
    setSnapshot(data);
    setUpdatedAt(Date.now());
    setSelectedId((current) => data.state.incidents.some((incident) => incident.id === current) ? current : data.state.incidents.find((incident) => isActiveIncident(incident))?.id ?? data.state.incidents[0]?.id ?? null);
    setError(null);
  }, []);

  const refresh = useCallback(async () => {
    if (inFlight.current || mutating.current) return;
    const generation = requestGeneration.current;
    inFlight.current = true;
    try {
      let data: OperationsSnapshot;
      if (PUBLIC_DEMO) { data = readBrowserReplay(); } else {
        const response = await fetch(apiPath('/api/operations'), { cache: 'no-store' });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'The operations feed is unavailable.');
        data = body;
      }
      if (mounted.current && generation === requestGeneration.current) accept(data);
    } catch (failure) {
      if (mounted.current && generation === requestGeneration.current) setError(failure instanceof Error ? failure.message : 'The operations feed is unavailable.');
    } finally { inFlight.current = false; }
  }, [accept]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const poll = setInterval(() => { void refresh(); }, 3000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => { mounted.current = false; clearInterval(poll); clearInterval(clock); };
  }, [refresh]);

  useEffect(() => {
    if (!decision && !confirmReset) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]') ?? []);
    focusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !mutating.current) { setDecision(null); setConfirmReset(false); }
      if (event.key !== 'Tab') return;
      const controls = focusable();
      const first = controls[0]; const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus(); };
  }, [decision, confirmReset]);

  const command = async (value: OperationsCommand) => {
    if (busy || mutating.current) return;
    mutating.current = true;
    requestGeneration.current++;
    setBusy(true);
    try {
      let data: OperationsSnapshot;
      if (PUBLIC_DEMO) { data = commandBrowserReplay(value); } else {
        const response = await fetch(apiPath('/api/operations'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'The operation could not be saved.');
        data = body;
      }
      accept(data);
      setInjectOpen(false);
      setConfirmReset(false);
      setDecision(null);
      if (value.action === 'inject') {
        const incident = data.state.incidents.find((item: OperationsIncident) => item.scenarioId === value.scenarioId && isActiveIncident(item));
        if (incident) { setSelectedId(incident.id); setView('incidents'); setScope('open'); setSearch(''); setKind('all'); setSeverity('all'); }
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The operation failed.'); }
    finally { setBusy(false); mutating.current = false; }
  };

  const scenarios = useMemo(() => new Map(snapshot?.scenarios.map((scenario) => [scenario.id, scenario]) ?? []), [snapshot?.scenarios]);
  const incidents = snapshot?.state.incidents ?? [];
  const active = incidents.filter(isActiveIncident);
  const approvals = incidents.filter((incident) => incident.status === 'awaiting_approval');
  const escalated = incidents.filter((incident) => incident.status === 'escalated');
  const recovered = incidents.filter((incident) => incident.status === 'resolved');
  const suppressed = incidents.filter((incident) => incident.status === 'suppressed');
  const selected = incidents.find((incident) => incident.id === selectedId) ?? null;
  const selectedScenario = selected ? scenarios.get(selected.scenarioId) : null;
  const selectedEvidence = selected && selectedScenario ? incidentEvidence(selectedScenario, selected) : [];
  const openEvidence = (id: string) => { setEvidenceFocus(id); setDetailTab('evidence'); };
  useEffect(() => {
    if (detailTab !== 'evidence' || !selectedId || !evidenceFocus) return;
    const record = document.getElementById(`${selectedId}-${evidenceFocus}`);
    record?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    record?.focus({ preventScroll: true });
  }, [detailTab, evidenceFocus, selectedId]);
  const filtered = incidents.filter((incident) => {
    const scenario = scenarios.get(incident.scenarioId);
    if (!scenario) return false;
    if (scope === 'open' && !isActiveIncident(incident)) return false;
    if (scope === 'closed' && isActiveIncident(incident)) return false;
    if (scope === 'attention' && !['awaiting_approval', 'escalated'].includes(incident.status)) return false;
    if (kind !== 'all' && scenario.kind !== kind) return false;
    if (severity !== 'all' && scenario.severity !== severity) return false;
    return `${incident.id} ${scenario.title} ${scenario.service} ${scenario.team} ${scenario.region}`.toLowerCase().includes(search.toLowerCase());
  }).sort((a, b) => {
    const sa = scenarios.get(a.scenarioId)!; const sb = scenarios.get(b.scenarioId)!;
    return Number(sa.severity.slice(1)) - Number(sb.severity.slice(1)) || b.createdAt - a.createdAt;
  });
  const activity = incidents.flatMap((incident) => incident.events.map((event) => ({ incident, event }))).sort((a, b) => b.event.at - a.event.at).slice(0, 80);
  const showIncident = (id: string, tab: 'overview' | 'evidence' | 'timeline' = 'overview') => { setSelectedId(id); setDetailTab(tab); setView('incidents'); setScope('all'); setSearch(''); setKind('all'); setSeverity('all'); };

  return (
    <section className="ops-console" aria-label="Reliability operations mission control">
      <div className="ops-replay-strip"><span className="flex items-center gap-2"><Radio size={14} /><strong>Fictional production replay</strong><span className="hidden sm:inline">· Rule-based workflows · No external changes · No AI key needed</span></span><span className="hidden lg:inline">Advances while this console is open</span></div>
      <div className="ops-heading">
        <div><div className="ops-eyebrow flex items-center gap-2"><span className={`ops-pulse ${snapshot?.state.replayRunning && !error ? '' : 'ops-pulse-paused'}`} />{error ? 'Feed interrupted' : snapshot?.state.replayRunning ? 'Monitoring replay' : 'Replay paused'}<span className="text-slate-600">/</span>Commerce platform</div><h2>Know what needs you.<br className="sm:hidden" /> See what is being handled.</h2><p>Signals become incidents. Every response leaves an evidence trail.</p></div>
        <div className="relative flex flex-wrap items-center gap-2">
          <button className="ops-button" type="button" disabled={busy || !snapshot} onClick={() => void command({ action: snapshot?.state.replayRunning ? 'pause' : 'start' })}>{snapshot?.state.replayRunning ? <Pause size={14} /> : <Play size={14} />}{snapshot?.state.replayRunning ? 'Pause replay' : 'Resume replay'}</button>
          <button className="ops-button ops-button-primary" type="button" disabled={!snapshot} aria-expanded={injectOpen} onClick={() => setInjectOpen((open) => !open)}><Plus size={15} />Inject a signal</button>
          <button className="ops-button" type="button" disabled={!snapshot} onClick={() => { if (snapshot) downloadExport('sentinelswarm-replay.json', replayJson(snapshot), 'application/json'); }}>Export replay (JSON)</button>
          <button className="ops-icon-button" type="button" disabled={busy || !snapshot} title="Reset the fictional replay" aria-label="Reset the fictional replay" onClick={() => setConfirmReset(true)}><RotateCcw size={15} /></button>
          {injectOpen && <div className="ops-inject-menu"><div className="ops-eyebrow mb-2 flex justify-between">Scenario library <button type="button" aria-label="Close scenario library" onClick={() => setInjectOpen(false)}><X size={14} /></button></div>{snapshot?.scenarios.map((scenario) => <button type="button" key={scenario.id} disabled={busy} onClick={() => void command({ action: 'inject', scenarioId: scenario.id })}><span className="flex items-center gap-2"><Severity value={scenario.severity} /><span>{scenario.title}</span></span><span className="mt-1 block pl-10 text-[11px] text-slate-500">{KIND_LABELS[scenario.kind]} · {scenario.service}</span></button>)}<p className="mt-2 text-[11px] text-slate-500">Repeated signals join an open matching incident.</p></div>}
        </div>
      </div>

      {error && <div role="alert" className="ops-error"><ShieldAlert size={16} /><span>{error} {updatedAt ? `Showing the last successful snapshot from ${time(updatedAt)}.` : ''}</span><button type="button" onClick={() => void refresh()}>Retry</button></div>}

      <div className="ops-stat-grid">
        {[
          { label: 'Open incidents', value: active.length, detail: `${active.filter((incident) => ['detected', 'triaging', 'investigating', 'challenging', 'mitigating', 'verifying'].includes(incident.status)).length} being handled`, icon: Activity, color: 'text-sky-300', click: () => { setView('incidents'); setScope('open'); } },
          { label: 'Your attention', value: approvals.length + escalated.length, detail: `${approvals.length} approvals · ${escalated.length} specialist handoffs`, icon: UserRound, color: 'text-amber-300', click: () => setView('approvals') },
          { label: 'Recovery verified', value: recovered.length, detail: 'Three windows · all required checks passed', icon: CheckCircle2, color: 'text-emerald-300', click: () => { setView('incidents'); setScope('closed'); } },
          { label: 'Alert noise reduced', value: (snapshot?.state.signalsCorrelated ?? 0) + suppressed.length, detail: `${snapshot?.state.signalsCorrelated ?? 0} grouped signals · ${suppressed.length} suppressed incidents`, icon: Layers3, color: 'text-violet-300', click: () => setView('activity') },
        ].map((stat) => <button type="button" className="ops-stat" key={stat.label} onClick={stat.click}><div className="flex items-center justify-between gap-3"><span className="text-xs text-slate-400">{stat.label}</span><stat.icon size={16} className={stat.color} /></div><strong>{snapshot ? stat.value : '—'}</strong><p>{stat.detail}</p></button>)}
      </div>

      <div className="ops-workspace-nav"><div className="flex gap-1 overflow-x-auto">{([{ key: 'incidents', label: 'Incident queue', icon: Bell }, { key: 'fleet', label: 'Service health', icon: Network }, { key: 'activity', label: 'Decision trail', icon: GitBranch }, { key: 'approvals', label: 'Needs you', icon: FileCheck2 }] as const).map((tab) => <button type="button" key={tab.key} className={view === tab.key ? 'active' : ''} aria-pressed={view === tab.key} onClick={() => setView(tab.key)}><tab.icon size={14} />{tab.label}{tab.key === 'approvals' && approvals.length + escalated.length > 0 && <span className="ops-count">{approvals.length + escalated.length}</span>}</button>)}</div><span className="hidden items-center gap-1.5 text-[11px] text-slate-500 xl:flex"><CircleDot size={12} />{updatedAt ? `Updated ${age(updatedAt, now)} ago` : 'Connecting'} · {PUBLIC_DEMO ? 'local replay' : 'polls every 3s'}</span></div>

      {!snapshot ? <div className="ops-empty" role="status"><Loader2 className="animate-spin" size={22} /><h3>Opening the operations feed</h3><p>Loading the saved replay and incident history.</p></div> : <>
        {view === 'incidents' && <div className="ops-incident-layout">
          <div className="ops-inbox">
            <div className="ops-inbox-toolbar"><div className="flex items-center gap-1">{(['open', 'attention', 'closed', 'all'] as const).map((value) => <button type="button" key={value} className={`ops-scope ${scope === value ? 'active' : ''}`} aria-pressed={scope === value} onClick={() => setScope(value)}>{value === 'attention' ? 'Needs attention' : value[0].toUpperCase() + value.slice(1)}</button>)}</div><span className="ops-eyebrow">{filtered.length} incidents</span></div>
            <div className="ops-filters"><label className="ops-search"><Search size={14} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search incidents, services, owners…" aria-label="Search incidents" /></label><div className="flex gap-2"><label className="ops-select-label"><Filter size={12} /><select aria-label="Filter by signal type" value={kind} onChange={(event) => setKind(event.target.value)}><option value="all">All signals</option>{Object.entries(KIND_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><select className="ops-select" aria-label="Filter by severity" value={severity} onChange={(event) => setSeverity(event.target.value)}><option value="all">All priorities</option>{['P0', 'P1', 'P2', 'P3'].map((value) => <option key={value}>{value}</option>)}</select></div></div>
            <div className="ops-inbox-columns"><span>Incident / impact</span><span>Response</span></div>
            <div className="ops-inbox-list">{filtered.map((incident) => { const scenario = scenarios.get(incident.scenarioId)!; return <button type="button" key={incident.id} className={`ops-incident-row ${incident.id === selectedId ? 'selected' : ''}`} aria-pressed={incident.id === selectedId} onClick={() => { setSelectedId(incident.id); setDetailTab('overview'); }}><div className="min-w-0"><div className="mb-2 flex items-center gap-2"><Severity value={scenario.severity} /><span className="font-mono text-[10px] text-slate-500">{incident.id}</span><span className="ops-kind">{KIND_LABELS[scenario.kind]}</span></div><h3>{scenario.title}</h3><p>{scenario.service}<span>·</span>{scenario.region}</p><div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500"><UserRound size={11} />{scenario.team}</div></div><div className="flex flex-col items-end justify-between gap-3"><Status incident={incident} /><span className="text-[11px] text-slate-500">{incident.signalCount} signal{incident.signalCount !== 1 ? 's' : ''} · {age(incident.createdAt, now)}<ChevronRight size={12} className="ml-1 inline" /></span></div></button>; })}{filtered.length === 0 && <div className="ops-empty"><CheckCircle2 size={22} /><h3>No incidents in this view</h3><p>Try another filter, or inject a scenario to explore a response.</p><button type="button" className="ops-button" onClick={() => { setScope('all'); setKind('all'); setSeverity('all'); setSearch(''); }}>Clear filters</button></div>}</div>
            {!PUBLIC_DEMO && <div className="ops-live-lab"><div><div className="ops-eyebrow">Real code execution</div><p>The checkout lab runs actual crashes and AI-generated patches.</p></div><button className="ops-button" type="button" onClick={onOpenLab}>Open lab <ExternalLink size={12} /></button></div>}
            {liveTickets.slice(0, 3).map((ticket) => <button type="button" className="ops-live-ticket" key={ticket.issue_id} onClick={() => onOpenLiveTicket(ticket.issue_id)}><span className="truncate">{ticket.crash_context.error}</span><span>{ticket.status.replaceAll('_', ' ').toLowerCase()} <ArrowRight size={12} className="inline" /></span></button>)}
          </div>

          <aside className="ops-detail" aria-label="Selected incident details">{selected && selectedScenario ? <>
            <div className="ops-detail-heading"><div className="mb-3 flex items-center justify-between gap-2"><div className="flex items-center gap-2"><Severity value={selectedScenario.severity} /><span className="font-mono text-[11px] text-slate-500">{selected.id}</span></div><Status incident={selected} /></div><h3>{selectedScenario.title}</h3><div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500"><span className="flex items-center gap-1.5"><UserRound size={12} />{selectedScenario.team}</span><span className="flex items-center gap-1.5"><Clock3 size={12} />Opened {time(selected.createdAt)}</span></div></div>
            <div className="px-5 pb-3"><button type="button" className="ops-button" onClick={() => downloadExport(`${selected.id}-summary.md`, incidentMarkdown(selected, selectedScenario), 'text/markdown;charset=utf-8')}>Export Incident Summary (Markdown)</button></div><div className="ops-detail-tabs">{(['overview', 'evidence', 'timeline'] as const).map((tab) => <button type="button" aria-pressed={detailTab === tab} key={tab} className={detailTab === tab ? 'active' : ''} onClick={() => setDetailTab(tab)}>{tab[0].toUpperCase() + tab.slice(1)}{tab === 'evidence' ? ` (${selectedEvidence.length})` : tab === 'timeline' ? ` (${selected.events.length})` : ''}</button>)}</div>
            <div className="ops-detail-content">
              {detailTab === 'overview' && <>
                <div className="ops-impact"><span className="ops-eyebrow">Customer / business impact</span><p>{selectedScenario.impact}</p></div>
                <ResponseTrack incident={selected} />
                <MetricChart scenario={selectedScenario} incident={selected} />
                <div className="ops-next-step"><div className="flex items-center gap-2 text-xs font-semibold text-sky-200"><CircleDot size={14} />{STATUS_LABELS[selected.status]}</div><p>{NEXT_STEP[selected.status]}</p>{!snapshot.state.replayRunning && !['resolved', 'suppressed', 'escalated'].includes(selected.status) && <p className="mt-2 text-amber-300">Replay paused. Resume to advance the workflow.</p>}</div>
                <div className="ops-detail-section"><span className="ops-eyebrow flex items-center gap-2"><Search size={13} />Working hypothesis · scenario fixture</span><p className="mt-2 text-sm leading-relaxed text-slate-300">{selectedScenario.hypothesis}</p><div className="mt-3 flex flex-wrap gap-1.5">{selectedScenario.evidence.map((evidence) => <button type="button" className="ops-evidence-ref" key={evidence.id} onClick={() => openEvidence(evidence.id)}>{evidence.id}<ArrowDownRight size={10} /></button>)}</div><details className="ops-alternative"><summary>What else could explain it?</summary><p>{selectedScenario.alternative}</p><p className="mt-2"><strong>Still needed:</strong> {selectedScenario.missingEvidence}</p></details></div>
                <div className="ops-detail-section"><h4 className="text-sm font-semibold text-sky-200">Challenger / counter-hypothesis</h4><p className="mt-2 text-xs text-slate-400">{selected.challenger ? selected.challenger.alternative : 'Pending. No recommendation can be approved until the challenge is recorded.'}</p><p className="mt-2 text-xs text-amber-200">{selected.challenger?.sideEffect}</p>{selected.challenger && <div className="mt-2 flex gap-2 flex-wrap">{selected.challenger.evidenceIds.map((id) => <button type="button" className="ops-evidence-ref" key={id} onClick={() => openEvidence(id)}>{id}</button>)}</div>}</div>
                {selected.pauseReason && <div className="ops-next-step" role="status"><h4 className="text-sm font-semibold text-amber-200">Why an engineer must decide</h4><p>{selected.pauseReason}</p></div>}
                {selected.challenger && <div className="ops-detail-section"><div className="ops-eyebrow flex items-center gap-2"><ShieldCheck size={13} />{selectedScenario.action.mode === 'human' ? 'Human-owned response' : selectedScenario.action.mode === 'observe' ? 'Observation policy' : 'Proposed mitigation'}</div><h4 className="mt-2 text-sm font-semibold leading-relaxed text-slate-100">{selectedScenario.action.title}</h4><p className="mt-2 text-xs leading-relaxed text-slate-400">{selectedScenario.action.detail}</p><dl className="ops-action-facts"><div><dt>Risk</dt><dd>{selectedScenario.action.risk}</dd></div><div><dt>Undo / follow-up</dt><dd>{selectedScenario.action.rollback}</dd></div></dl>
                  {selected.status === 'awaiting_approval' && <div className="mt-4 flex flex-wrap gap-2"><button type="button" className="ops-button ops-button-primary" disabled={busy} onClick={() => { setDecision(selected); setDecisionChecked(false); setNote(''); }}><FileCheck2 size={14} />Review & decide</button><button type="button" className="ops-button" disabled={busy} onClick={() => void command({ action: 'escalate', incidentId: selected.id })}>Ask an engineer</button></div>}
                  {selected.approval && <div className="ops-approval-record"><Check size={13} />{selected.approval.decision === 'approved' ? 'Approved' : 'Rejected'} by local operator at {time(selected.approval.at)}<p>{selected.approval.note}</p></div>}
                  {selected.verificationSamples.length > 0 && <div className="mt-4 flex gap-2" aria-label={`${selected.verificationSamples.length} of 3 recovery checks completed`}>{[0, 1, 2].map((index) => <div key={index} className={`ops-verification-check ${selected.verificationSamples[index] ? selected.verificationSamples[index].passed ? 'passed' : 'failed' : ''}`}>{selected.verificationSamples[index] ? selected.verificationSamples[index].passed ? <CheckCircle2 size={14} /> : <ShieldAlert size={14} /> : <Clock3 size={14} />}Check {index + 1}</div>)}</div>}
                </div>}
                {selected.verificationSamples.length > 0 && <div className="ops-detail-section"><h4 className="text-sm font-semibold">Post-action Recovery Verification · scripted</h4>{selected.verificationSamples.map((sample, index) => <div key={sample.at} className="mt-3"><strong className="text-xs">Window {index + 1}: {sample.passed ? 'PASS' : 'FAIL / MISSING'}</strong>{sample.checks.map((check) => <button type="button" className="ops-evidence-ref mt-2 block" key={check.id} onClick={() => openEvidence(check.id)}>{check.passed ? '✓' : '!'} {check.title} · {check.id}</button>)}</div>)}</div>}
              </>}
              {detailTab === 'evidence' && <><div className="ops-evidence-intro">All evidence below is fictional replay data. The response plan cites these records; missing evidence remains visible.</div>{selectedEvidence.map((evidence) => <article key={evidence.id} id={`${selected.id}-${evidence.id}`} tabIndex={-1} className={`ops-evidence ${evidenceFocus === evidence.id ? 'ring-1 ring-sky-400' : ''}`}><div className="flex items-center justify-between gap-2"><span className="ops-evidence-ref">{evidence.id}</span><span className="text-[11px] text-slate-500">{evidence.source}</span></div><h4>{evidence.title}</h4><p>{evidence.detail}</p></article>)}<div className="ops-next-step"><h4 className="text-xs font-semibold text-amber-200">Evidence still missing</h4><p>{selectedScenario.missingEvidence}</p></div></>}
              {detailTab === 'timeline' && <ol className="ops-timeline">{selected.events.map((event, index) => <li key={event.id}><span className={`ops-timeline-dot ${index === selected.events.length - 1 ? 'latest' : ''}`} /><div className="flex items-center justify-between gap-2"><span className="text-[11px] font-medium text-sky-300">{event.actor}</span><time className="font-mono text-[10px] text-slate-500">{time(event.at)}</time></div><h4>{event.title}</h4><p>{event.detail}</p>{event.evidenceIds.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{event.evidenceIds.map((id) => <button className="ops-evidence-ref" type="button" key={id} onClick={() => openEvidence(id)}>{id}</button>)}</div>}</li>)}</ol>}
            </div>
            {isActiveIncident(selected) && <div className="ops-detail-footer"><span className="flex items-center gap-1.5 text-[11px] text-slate-500"><ShieldCheck size={12} />Every decision is recorded</span><button type="button" className="ops-button" disabled={busy || selected.acknowledged} onClick={() => void command({ action: 'acknowledge', incidentId: selected.id })}>{selected.acknowledged ? <Check size={12} /> : <UserRound size={12} />}{selected.acknowledged ? 'Acknowledged' : 'Acknowledge'}</button></div>}
          </> : <div className="ops-empty"><Bell size={24} /><h3>Select an incident</h3><p>Review its evidence, response, and decision trail.</p></div>}</aside>
        </div>}

        {view === 'fleet' && <div className="ops-wide-panel"><div className="ops-panel-heading"><h3>Service health across the replay</h3><p>Primary metrics and ownership. Values are scenario fixtures, not connected telemetry.</p></div><div className="overflow-x-auto"><table className="ops-table"><thead><tr><th>Service / owner</th><th>Region</th><th>Primary signal</th><th>Objective</th><th>State</th><th /></tr></thead><tbody>{snapshot.scenarios.map((scenario) => {
          const related = incidents.filter((incident) => incident.scenarioId === scenario.id);
          const latest = related[0];
          const breached = latest && isActiveIncident(latest) && scenario.kind !== 'noise';
          const value = latest?.verificationSamples.at(-1)?.value ?? (breached ? scenario.metric.breached : scenario.metric.baseline);
          return <tr key={scenario.id}><td><div className="flex items-center gap-2"><span className={`h-2 w-2 shrink-0 rounded-full ${breached ? scenario.severity === 'P0' ? 'bg-rose-400' : 'bg-amber-400' : 'bg-emerald-400'}`} /><strong>{scenario.service}</strong></div><p className="mt-1 pl-4 text-[11px] text-slate-500">{scenario.team}</p></td><td>{scenario.region}</td><td><span className={breached ? 'text-amber-200' : 'text-slate-200'}>{value}{scenario.metric.unit}</span><p className="mt-1 text-[11px] text-slate-500">{scenario.metric.name}</p></td><td>{scenario.metric.direction === 'above' ? '≤' : '≥'} {scenario.metric.threshold}{scenario.metric.unit}</td><td>{latest ? <Status incident={latest} /> : <span className="text-[11px] text-slate-500">No signal injected</span>}</td><td>{latest ? <button className="ops-icon-button" type="button" aria-label={`View ${scenario.service} incident`} onClick={() => showIncident(latest.id)}><ArrowRight size={15} /></button> : <button className="ops-button" type="button" disabled={busy} onClick={() => void command({ action: 'inject', scenarioId: scenario.id })}>Inject</button>}</td></tr>;
        })}</tbody></table></div></div>}

        {view === 'activity' && <div className="ops-wide-panel"><div className="ops-panel-heading"><h3>The decision trail</h3><p>Signal intake, correlation, investigation, approvals, and recovery checks, across all incidents.</p></div><div className="ops-activity-list">{activity.map(({ incident, event }) => <button type="button" key={`${incident.id}-${event.id}`} onClick={() => showIncident(incident.id, 'timeline')}><span className="ops-activity-icon">{event.actor === 'Local operator' ? <UserRound size={15} /> : event.actor === 'Recovery verifier' ? <Gauge size={15} /> : <GitBranch size={15} />}</span><div className="min-w-0 flex-1"><h4>{event.title}</h4><p>{event.detail}</p><span className="mt-2 block text-[11px] text-slate-500">{event.actor} · {incident.id} · {scenarios.get(incident.scenarioId)?.service}</span></div><time className="shrink-0 text-[11px] text-slate-500">{time(event.at)}</time></button>)}{activity.length === 0 && <div className="ops-empty"><GitBranch size={24} /><h3>No decisions yet</h3><p>Inject a signal to start a response workflow.</p></div>}</div></div>}

        {view === 'approvals' && <div className="ops-wide-panel"><div className="ops-panel-heading"><div className="flex items-center gap-2"><UserRound size={18} className="text-amber-300" /><h3>Decisions that need a person</h3></div><p>Automation prepares the evidence. Service owners control risky changes and unresolved handoffs.</p></div>{[...approvals, ...escalated].length === 0 ? <div className="ops-empty"><ShieldCheck size={28} /><h3>Nothing waiting on you</h3><p>The replay is investigating new signals or verifying recovery. Check back as incidents progress.</p></div> : <div className="ops-decision-list">{[...approvals, ...escalated].map((incident) => { const scenario = scenarios.get(incident.scenarioId)!; return <article key={incident.id}><div className="flex items-start justify-between gap-3"><div><div className="mb-2 flex flex-wrap items-center gap-2"><Severity value={scenario.severity} /><span className="text-[11px] text-slate-500">{incident.id} · {scenario.service}</span><Status incident={incident} /></div><h4>{scenario.action.title}</h4></div><span className="text-[11px] text-slate-500">{age(incident.updatedAt, now)} ago</span></div><p>{incident.pauseReason || (incident.status === 'escalated' ? incident.events.at(-1)?.detail : scenario.action.detail)}</p><div className="mt-3 flex flex-wrap items-center justify-between gap-3"><span className="flex items-center gap-1.5 text-xs text-slate-500"><UserRound size={12} />{scenario.team}</span><button type="button" className="ops-button" onClick={() => showIncident(incident.id)}>{incident.status === 'awaiting_approval' ? 'Review evidence & decide' : 'Open handoff'}<ArrowRight size={13} /></button></div></article>; })}</div>}</div>}
      </>}

      <div className="ops-bottom-note"><span className="flex items-center gap-1.5"><ShieldCheck size={12} />Replay actions are simulated. The source repository includes the separate local code lab.</span><span>{snapshot?.state.signalsReceived ?? 0} signals received · {snapshot?.scenarios.length ?? 10} scenarios</span></div>

      {decision && <div className="ops-modal-backdrop" role="presentation"><section ref={dialogRef} className="ops-modal" role="dialog" aria-modal="true" aria-labelledby="ops-decision-title"><div className="flex items-center justify-between gap-3"><span className="ops-eyebrow">Human approval gate · {decision.id}</span><button type="button" className="ops-icon-button" aria-label="Close decision review" disabled={busy} onClick={() => setDecision(null)}><X size={18} /></button></div><h3 id="ops-decision-title">{scenarios.get(decision.scenarioId)?.action.title}</h3><p className="mt-3 text-sm leading-relaxed text-slate-400">{scenarios.get(decision.scenarioId)?.action.detail}</p><div className="ops-modal-risk"><strong>Risk</strong><p>{scenarios.get(decision.scenarioId)?.action.risk}</p><strong>Undo / follow-up</strong><p>{scenarios.get(decision.scenarioId)?.action.rollback}</p></div><label className="block text-xs text-slate-400" htmlFor="ops-decision-note">Decision note (optional)</label><textarea id="ops-decision-note" maxLength={500} rows={2} className="ops-textarea" placeholder="Add context for the incident owner…" value={note} onChange={(event) => setNote(event.target.value)} /><label className="ops-consent"><input type="checkbox" checked={decisionChecked} onChange={(event) => setDecisionChecked(event.target.checked)} /><span>I reviewed the evidence and risk. This approves a fictional replay action, with recovery checked separately.</span></label>{error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}<div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" className="ops-button" disabled={busy} onClick={() => void command({ action: 'reject', incidentId: decision.id, note })}>Reject & escalate</button><button type="button" className="ops-button ops-button-primary" disabled={busy || !decisionChecked} onClick={() => void command({ action: 'approve', incidentId: decision.id, note })}>{busy ? <Loader2 className="animate-spin" size={14} /> : <Check size={14} />}Approve replay action</button></div></section></div>}
      {confirmReset && <div className="ops-modal-backdrop"><section ref={dialogRef} className="ops-modal" role="dialog" aria-modal="true" aria-labelledby="ops-reset-title"><h3 id="ops-reset-title">Restart the fictional production replay?</h3><p className="mt-3 text-sm leading-relaxed text-slate-400">This clears replay incidents and decisions, then seeds a fresh watch. Your real checkout tickets and patches are kept.</p><div className="mt-5 flex justify-end gap-2"><button type="button" className="ops-button" disabled={busy} onClick={() => setConfirmReset(false)}>Keep history</button><button type="button" className="ops-button ops-button-primary" disabled={busy} onClick={() => void command({ action: 'reset' })}>Restart replay</button></div></section></div>}
    </section>
  );
}
