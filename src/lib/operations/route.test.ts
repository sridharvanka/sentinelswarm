import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { advanceOperations, initialOperationsState } from './engine';
import type { OperationsState } from './types';

const memory = vi.hoisted(() => ({ state: null as OperationsState | null, saves: 0 }));
vi.mock('@/lib/operations/store', () => ({
  updateOperations: async (update: (state: OperationsState) => unknown) => {
    const result = await update(memory.state!);
    memory.saves++;
    return result;
  },
}));
import { GET, POST } from '@/app/api/operations/route';

const post = (body: unknown, origin?: string) => POST(new Request('http://127.0.0.1:3000/api/operations', {
  method: 'POST', headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) }, body: JSON.stringify(body),
}));

afterEach(() => vi.unstubAllEnvs());
beforeEach(() => { vi.stubEnv('ENABLE_LOCAL_PATCH_LAB', 'true'); vi.stubEnv('NEXT_PUBLIC_ENABLE_LOCAL_PATCH_LAB', 'true'); vi.stubEnv('VERCEL', ''); vi.stubEnv('SWARM_PUBLIC_DEMO', ''); vi.stubEnv('NEXT_PUBLIC_DEMO_MODE', ''); memory.state = initialOperationsState(Date.now()); memory.saves = 0; });
describe('Operations control API', () => {
  it('returns a no-cache snapshot and the scenario catalog', async () => {
    const response = await GET();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(body.scenarios).toHaveLength(10);
    expect(body.state.incidents).toHaveLength(3);
  });
  it.each([
    { action: 'delete-everything' }, { action: 'inject', scenarioId: 'not-a-scenario' },
    { action: 'approve' }, { action: 'start', unexpected: true },
    { action: 'reject', incidentId: 'INC-1001', note: 'x'.repeat(501) }, null,
  ])('rejects an invalid control command without saving it', async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(memory.saves).toBe(0);
  });
  it('rejects cross-origin browser actions', async () => {
    expect((await post({ action: 'pause' }, 'https://another-site.example')).status).toBe(403);
    expect(memory.state?.replayRunning).toBe(true);
    expect(memory.saves).toBe(0);
  });
  it('accepts the local origin and persists pause/resume', async () => {
    expect((await post({ action: 'pause' }, 'http://127.0.0.1:3000')).status).toBe(200);
    expect(memory.state?.replayRunning).toBe(false);
    await post({ action: 'start' });
    expect(memory.state?.replayRunning).toBe(true);
  });
  it('returns a conflict for stale approval or missing incident', async () => {
    expect((await post({ action: 'approve', incidentId: 'INC-1001' })).status).toBe(409);
    expect((await post({ action: 'acknowledge', incidentId: 'INC-missing' })).status).toBe(409);
  });
  it('keeps reset separate from other data and seeds a fresh replay', async () => {
    await post({ action: 'inject', scenarioId: 'settlement-correctness' });
    const response = await post({ action: 'reset' });
    expect(response.status).toBe(200);
    expect(memory.state?.incidents).toHaveLength(3);
    expect(memory.state?.sequence).toBe(3);
  });
  it('records and rejects a duplicate approval', async () => {
    const incident = memory.state!.incidents.find((item) => item.scenarioId === 'checkout-canary')!;
    const at = memory.state!.replayStartedAt;
    for (const elapsed of [3000, 8000, 16000, 20000]) advanceOperations(memory.state!, at + elapsed);
    expect((await post({ action: 'approve', incidentId: incident.id, note: 'Evidence reviewed.' })).status).toBe(200);
    expect(incident.status).toBe('mitigating');
    expect((await post({ action: 'approve', incidentId: incident.id })).status).toBe(409);
  });
  it('does not hide malformed request JSON behind a server error', async () => {
    const response = await POST(new Request('http://127.0.0.1:3000/api/operations', { method: 'POST', body: '{' }));
    expect(response.status).toBe(400);
  });
});
