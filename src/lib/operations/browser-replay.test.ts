import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
let values: Map<string, string>;
beforeEach(() => {
  vi.resetModules(); values = new Map();
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) });
});
afterEach(() => vi.unstubAllGlobals());
describe('Isolated public visitor replay', () => {
  it('recovers from a structurally corrupt saved replay instead of crashing the console', async () => {
    values.set('sentinelswarm-public-replay-v2', JSON.stringify({ schema: 1, incidents: [{ scenarioId: 'checkout-canary' }] }));
    const replay = await import('./browser-replay');
    expect(replay.readBrowserReplay(0).state.incidents).toHaveLength(3);
    expect(replay.readBrowserReplay(3000).state.incidents[0].events.length).toBeGreaterThan(1);
  });
  it('uses browser state and returns snapshots that cannot mutate the source state', async () => {
    const replay = await import('./browser-replay');
    const first = replay.readBrowserReplay(0);
    first.state.incidents.length = 0;
    expect(replay.readBrowserReplay(1).state.incidents).toHaveLength(3);
    expect(values.size).toBe(1);
  });
  it('persists pause and correlation within one visitor session', async () => {
    const replay = await import('./browser-replay');
    replay.readBrowserReplay(0);
    replay.commandBrowserReplay({ action: 'pause' }, 1);
    replay.commandBrowserReplay({ action: 'inject', scenarioId: 'checkout-canary' }, 2);
    const snapshot = replay.readBrowserReplay(50000);
    expect(snapshot.state.replayRunning).toBe(false);
    expect(snapshot.state.signalsReceived).toBe(4);
    expect(snapshot.state.signalsCorrelated).toBe(1);
    expect(snapshot.state.incidents.every((incident) => incident.status === 'detected')).toBe(true);
  });
  it('has an in-memory fallback when browser storage is unavailable', async () => {
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('Storage disabled'); }, setItem: () => { throw new Error('Storage disabled'); } });
    const replay = await import('./browser-replay');
    expect(replay.readBrowserReplay(0).state.incidents).toHaveLength(3);
    expect(replay.commandBrowserReplay({ action: 'pause' }, 1).state.replayRunning).toBe(false);
  });
  it('does not carry one visitor session into a fresh visitor context', async () => {
    const first = await import('./browser-replay');
    first.readBrowserReplay(0);
    first.commandBrowserReplay({ action: 'inject', scenarioId: 'identity-security' }, 1);
    values.clear(); vi.resetModules();
    const second = await import('./browser-replay');
    expect(second.readBrowserReplay(2).state.incidents).toHaveLength(3);
  });
});
