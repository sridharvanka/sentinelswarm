import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ingestSignal } from './engine';
import { updateOperations } from './store';
import { GET, POST } from '@/app/api/operations/route';

let temporary: string;
beforeEach(async () => {
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'sentinel-ops-test-'));
  vi.stubEnv('VERCEL', ''); vi.stubEnv('SWARM_PUBLIC_DEMO', ''); vi.stubEnv('NEXT_PUBLIC_DEMO_MODE', '');
  vi.stubEnv('ENABLE_LOCAL_PATCH_LAB', 'true'); vi.stubEnv('NEXT_PUBLIC_ENABLE_LOCAL_PATCH_LAB', 'true');
  vi.spyOn(process, 'cwd').mockReturnValue(temporary);
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await fs.rm(temporary, { recursive: true, force: true });
});

describe('Persisted operations replay', () => {
  it('serializes simultaneous signal writes without losing counters or incidents', async () => {
    await Promise.all(Array.from({ length: 12 }, (_, index) => updateOperations((state) => {
      ingestSignal(state, 'identity-security', Date.now() + index);
    })));
    const saved = JSON.parse(await fs.readFile(path.join(temporary, '.swarm-data', 'operations-v2.json'), 'utf8'));
    expect(saved.signalsReceived).toBe(15);
    expect(saved.signalsCorrelated).toBe(11);
    expect(saved.incidents).toHaveLength(4);
    expect(saved.incidents.find((incident: { scenarioId: string }) => incident.scenarioId === 'identity-security').signalCount).toBe(12);
    expect((await fs.readdir(path.join(temporary, '.swarm-data'))).filter((name) => name.endsWith('.tmp'))).toHaveLength(0);
  });
  it('does not save a rejected mutation and accepts subsequent valid commands', async () => {
    await updateOperations(() => {});
    await expect(updateOperations((state) => { state.signalsReceived = 999; throw new Error('Rejected'); })).rejects.toThrow('Rejected');
    const count = await updateOperations((state) => state.signalsReceived);
    expect(count).toBe(3);
  });
  it('preserves a corrupt file and reports an error rather than silently resetting history', async () => {
    const file = path.join(temporary, '.swarm-data', 'operations-v2.json');
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, 'broken-json');
    expect((await GET()).status).toBe(500);
    expect(await fs.readFile(file, 'utf8')).toBe('broken-json');
  });
  it('runs the real control handlers against an isolated saved state', async () => {
    const first = await (await GET()).json();
    expect(first.state.incidents).toHaveLength(3);
    const post = (body: unknown) => POST(new Request('http://127.0.0.1:3000/api/operations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    expect((await post({ action: 'pause' })).status).toBe(200);
    expect((await post({ action: 'inject', scenarioId: 'settlement-correctness' })).status).toBe(200);
    const saved = await (await GET()).json();
    expect(saved.state.replayRunning).toBe(false);
    expect(saved.state.incidents).toHaveLength(4);
    const incident = saved.state.incidents.find((item: { scenarioId: string }) => item.scenarioId === 'settlement-correctness');
    expect((await post({ action: 'approve', incidentId: incident.id })).status).toBe(409);
    const reread = await updateOperations((state) => structuredClone(state));
    expect(reread.incidents.find((item) => item.id === incident.id)?.approval).toBeNull();
  });
});
