'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Cpu,
  GitPullRequest,
  KeyRound,
  RotateCcw,
  ShoppingBag,
  X,
} from 'lucide-react';
import { PUBLIC_DEMO } from '@/lib/public-demo';
import { OperationsConsole } from '@/components/operations/OperationsConsole';
const LiveStorefront = dynamic(() => import('@/components/LiveStorefront').then((module) => module.LiveStorefront));
const MemoryExplorer = dynamic(() => import('@/components/MemoryExplorer').then((module) => module.MemoryExplorer));
const MissionControl = dynamic(() => import('@/components/MissionControl').then((module) => module.MissionControl));
const PullRequestReview = dynamic(() => import('@/components/PullRequestReview').then((module) => module.PullRequestReview));
import type { RoleModelProfile } from '@/lib/swarm/models';
import type { SwarmEvent, SwarmTicketState } from '@/lib/swarm/types';

type TabKey = 'operations' | 'storefront' | 'mission' | 'pr' | 'memory';

interface HealthInfo {
  aiGatewayConfigured: boolean;
  aiAuthMethod: string;
  sandboxDriver: string;
  storageBackend: string;
  prMode: string;
  targetRepoCommit: string;
  embeddingModel: string;
  agents: RoleModelProfile[];
}

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<TabKey>('operations');
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [tickets, setTickets] = useState<SwarmTicketState[]>([]);
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sessionGatewayKey, setSessionGatewayKey] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 4500);
  }, []);

  const refreshHealthAndTickets = useCallback(async () => {
    if (PUBLIC_DEMO) return;
    const [hRes, tRes] = await Promise.all([
      fetch('/api/health').then((r) => r.json()).catch(() => null),
      fetch('/api/swarm/tickets').then((r) => r.json()).catch(() => ({ tickets: [] })),
    ]);
    if (hRes) setHealth(hRes);
    if (tRes?.tickets) {
      setTickets(tRes.tickets);
      setActiveTicketId((prev) => prev ?? tRes.tickets[0]?.issue_id ?? null);
    }
  }, []);

  useEffect(() => {
    refreshHealthAndTickets();
  }, [refreshHealthAndTickets]);

  const activeTicket = tickets.find((t) => t.issue_id === activeTicketId) ?? tickets[0] ?? null;
  const aiGatewayReady = Boolean(health?.aiGatewayConfigured || sessionGatewayKey.trim());

  const upsertTicket = useCallback((updated: SwarmTicketState) => {
    setTickets((prev) => {
      const idx = prev.findIndex((t) => t.issue_id === updated.issue_id);
      if (idx === -1) return [updated, ...prev];
      const copy = [...prev];
      copy[idx] = updated;
      return copy;
    });
  }, []);

  const runSwarm = useCallback(
    async (issueId: string) => {
      if (isRunning) return;
      if (!aiGatewayReady) {
        setSettingsOpen(true);
        showToast('Configure OPENAI_API_KEY to run the live 5-agent swarm.');
        return;
      }

      setIsRunning(true);
      setActiveTicketId(issueId);
      setActiveTab('mission');

      try {
        const headers: Record<string, string> = {};
        if (sessionGatewayKey.trim()) {
          headers['x-openai-key'] = sessionGatewayKey.trim();
        }

        const res = await fetch(`/api/swarm/tickets/${issueId}/run`, {
          method: 'POST',
          headers,
        });

        if (!res.ok || !res.body) {
          const text = await res.text();
          showToast(`Swarm launch failed: ${text}`);
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const eventLine = frame.split('\n').find((l) => l.startsWith('event: '));
            const dataLine = frame.split('\n').find((l) => l.startsWith('data: '));
            if (!eventLine || !dataLine) continue;

            const eventName = eventLine.slice(7).trim();
            const payload = JSON.parse(dataLine.slice(6));

            if (eventName === 'swarm_event') {
              const ev = payload as SwarmEvent;
              setTickets((prev) =>
                prev.map((t) =>
                  t.issue_id === issueId
                    ? {
                        ...t,
                        events: t.events.some((e) => e.id === ev.id)
                          ? t.events
                          : [...t.events, ev],
                      }
                    : t
                )
              );
            } else if (eventName === 'state_update' || eventName === 'done') {
              const updatedState = payload as SwarmTicketState;
              upsertTicket(updatedState);
              if (eventName === 'done' && updatedState.pr) {
                showToast(`Draft PR #${updatedState.pr.pr_number} ready for HITL review!`);
              }
            } else if (eventName === 'swarm_error') {
              showToast(`Swarm error: ${payload.error}`);
            }
          }
        }
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Swarm connection failed.');
      } finally {
        setIsRunning(false);
        await refreshHealthAndTickets();
      }
    },
    [aiGatewayReady, isRunning, refreshHealthAndTickets, sessionGatewayKey, showToast, upsertTicket]
  );

  const handleIncidentCaptured = (ticket: SwarmTicketState, autoLaunch: boolean) => {
    upsertTicket(ticket);
    setActiveTicketId(ticket.issue_id);
    setActiveTab('mission');
    if (autoLaunch) {
      void runSwarm(ticket.issue_id);
    }
  };

  const handleDeleteTicket = async (id: string) => {
    const response = await fetch(`/api/swarm/tickets/${id}`, { method: 'DELETE' });
    if (!response.ok) { showToast((await response.json()).error || 'Delete failed.'); return; }
    setTickets((prev) => {
      const next = prev.filter((t) => t.issue_id !== id);
      if (activeTicketId === id) {
        setActiveTicketId(next[0]?.issue_id ?? null);
      }
      return next;
    });
  };

  const handleResetRepo = async () => {
    setResetting(true);
    try {
      const res = await fetch('/api/swarm/reset', { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        showToast(`Target checkout-api reset to baseline v2.14.0 (${data.headCommit}).`);
        await refreshHealthAndTickets();
      } else { showToast(data.error || 'Reset failed.'); }
    } finally {
      setResetting(false);
    }
  };

  const navItems: Array<{ key: TabKey; label: string; icon: typeof ShoppingBag; count?: number }> = [
    { key: 'operations', label: 'Operations', icon: Activity },
    { key: 'storefront', label: 'Checkout lab', icon: ShoppingBag },
    { key: 'mission', label: 'Code investigations', icon: Activity, count: tickets.length },
    {
      key: 'pr',
      label: 'Patch review',
      icon: GitPullRequest,
      count: tickets.filter((t) => t.pr).length,
    },
    { key: 'memory', label: 'Knowledge & models', icon: BookOpen },
  ];

  if (PUBLIC_DEMO) return (
    <div className="min-h-screen">
      <header className="border-b border-slate-800 bg-[#0b111b]"><div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div className="flex items-center gap-3"><Cpu className="h-6 w-6 text-sky-200" /><div><h1 className="text-sm font-semibold text-slate-100">SentinelSwarm</h1><p className="mt-1 text-[11px] text-slate-500">INTERACTIVE DEMO · FICTIONAL SIMULATION</p></div></div>
        <nav className="flex gap-5 text-xs text-slate-400" aria-label="Project navigation"><a className="hover:text-slate-100" href="https://sridharvanka.me/sentinelswarm">How it works ↗</a><a className="hover:text-slate-100" href="https://github.com/sridharvanka/sentinelswarm" target="_blank" rel="noreferrer">Source code ↗</a><a className="hover:text-slate-100" href="https://sridharvanka.me">Sridhar Vanka ↗</a></nav>
      </div></header>
      <main className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6"><p className="mb-4 rounded border border-slate-700 px-3 py-2 text-xs text-slate-400"><strong>LOCAL PATCH LAB · DISABLED</strong> — This replay uses no API keys, AI calls, or external actions.</p><OperationsConsole liveTickets={[]} onOpenLiveTicket={() => {}} onOpenLab={() => {}} /></main>
    </div>
  );

  return (
    <div className="min-h-screen">
      {/* Top Engineering Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#07090d]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-950/40">
              <Cpu className="h-5 w-5 text-cyan-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-tight text-slate-100">SentinelSwarm</h1>
                <a
                  href="https://sridharvanka.me"
                  target="_blank"
                  rel="noreferrer"
                  className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300 hover:border-cyan-500/40"
                >
                  sridharvanka.me
                </a>
              </div>
              <p className="text-[11px] text-slate-400">
                LOCAL PATCH LAB · Explicitly enabled on this machine
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {health && activeTab !== 'operations' && (
              <div className="hidden items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0b0f17] px-2.5 py-1 font-mono text-[10px] text-slate-400 md:flex">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    aiGatewayReady ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span>AI: {aiGatewayReady ? health.aiAuthMethod || 'session-key' : 'key needed'}</span>
                <span className="text-slate-700">|</span>
                <span>Sandbox: {health.sandboxDriver}</span>
                <span className="text-slate-700">|</span>
                <span>DB: {health.storageBackend}</span>
                <span className="text-slate-700">|</span>
                <span>HEAD: {health.targetRepoCommit}</span>
              </div>
            )}

            {activeTab !== 'operations' && <button
              type="button"
              onClick={handleResetRepo}
              disabled={resetting || isRunning}
              title="Reset target checkout-api to unpatched baseline v2.14.0"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0b0f17] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-700 hover:text-slate-100 disabled:opacity-50"
            >
              <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
              Reset Repo
            </button>}

            {activeTab !== 'operations' && <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                aiGatewayReady
                  ? 'border-slate-800 bg-[#0b0f17] text-slate-300 hover:border-slate-700'
                  : 'border-amber-500/60 bg-amber-950/30 text-amber-200 hover:bg-amber-950/50'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              AI Key
            </button>}
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-[1600px] gap-1 overflow-x-auto px-4 pb-2 sm:px-6">
          {navItems.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-slate-800/90 text-cyan-200 ring-1 ring-cyan-500/40'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span className="rounded-full bg-cyan-500/20 px-1.5 py-0.2 font-mono text-[10px] text-cyan-300">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6">
        {toast && (
          <div className="mb-4 flex items-center justify-between rounded-lg border border-cyan-500/40 bg-cyan-950/30 px-4 py-2.5 text-xs text-cyan-100">
            <span>{toast}</span>
            <button type="button" onClick={() => setToast(null)} className="text-cyan-300">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {activeTab === 'operations' && <OperationsConsole liveTickets={tickets} onOpenLiveTicket={(id) => { setActiveTicketId(id); setActiveTab('mission'); }} onOpenLab={() => setActiveTab('storefront')} />}

        {activeTab === 'storefront' && (
          <LiveStorefront
            onIncidentCaptured={handleIncidentCaptured}
            aiGatewayReady={aiGatewayReady}
          />
        )}

        {activeTab === 'mission' && (
          <MissionControl
            tickets={tickets}
            activeTicket={activeTicket}
            onSelectTicket={(id) => setActiveTicketId(id)}
            onDeleteTicket={handleDeleteTicket}
            onRunSwarm={runSwarm}
            onOpenPrTab={() => setActiveTab('pr')}
            onGoToStorefront={() => setActiveTab('storefront')}
            isRunning={isRunning}
            aiGatewayReady={aiGatewayReady}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}

        {activeTab === 'pr' && (
          <PullRequestReview
            ticket={activeTicket}
            onMerged={(updated) => {
              upsertTicket(updated);
              showToast('Patch merged into live checkout-api! Re-test the storefront now.');
              void refreshHealthAndTickets();
            }}
            onGoToStorefront={() => setActiveTab('storefront')}
          />
        )}

        {activeTab === 'memory' && (
          <MemoryExplorer
            agents={health?.agents ?? []}
            embeddingModel={health?.embeddingModel ?? 'openai/text-embedding-3-small'}
          />
        )}
      </main>

      {/* Optional Session-Only AI Gateway Key Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#0d1117] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">
                OpenAI API Authentication
              </h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              To run the agents locally, set{' '}
              <code className="text-cyan-300">OPENAI_API_KEY</code> in{' '}
              <code className="text-slate-200">.env.local</code>, or paste a session-only key below (held in browser memory only, never persisted).
            </p>
            <input
              type="password"
              value={sessionGatewayKey}
              onChange={(e) => setSessionGatewayKey(e.target.value)}
              placeholder="sk-proj-..."
              className="mt-3 w-full rounded-lg border border-slate-800 bg-[#07090d] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSessionGatewayKey('');
                  setSettingsOpen(false);
                }}
                className="rounded-lg border border-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg bg-cyan-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
              >
                Use Session Key
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
