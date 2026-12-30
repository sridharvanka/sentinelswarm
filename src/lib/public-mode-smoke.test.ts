import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { isLocalPatchLabEnabled } from './public-demo';
import { proxy } from '../proxy';
import { resolveEmbeddingModel, resolveLanguageModel } from './swarm/models';
import { GET as health } from '@/app/api/health/route';
import { POST as run } from '@/app/api/swarm/tickets/[id]/run/route';
import { POST as merge } from '@/app/api/swarm/tickets/[id]/merge/route';
import { POST as reset } from '@/app/api/swarm/reset/route';

beforeEach(() => {
  for (const key of ['OPENAI_API_KEY', 'AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN', 'NEXT_PUBLIC_ENABLE_LOCAL_PATCH_LAB', 'ENABLE_LOCAL_PATCH_LAB', 'VERCEL', 'SWARM_PUBLIC_DEMO', 'NEXT_PUBLIC_DEMO_MODE']) vi.stubEnv(key, '');
});
afterEach(() => vi.unstubAllEnvs());
const request = (hostname = '127.0.0.1') => ({ nextUrl: { hostname } } as NextRequest);

describe('Zero-credential public mode', () => {
  it('imports model and handler modules safely, and refuses to construct models with the lab disabled', async () => {
    expect(isLocalPatchLabEnabled()).toBe(false);
    expect(() => resolveLanguageModel('openai/test')).toThrow('disabled');
    expect(() => resolveEmbeddingModel()).toThrow('disabled');
    expect(proxy(request()).status).toBe(404);
    expect((await health()).status).toBe(404);
    const context = { params: Promise.resolve({ id: 'missing' }) };
    const req = new Request('http://127.0.0.1/api/run', { method: 'POST' });
    expect((await run(req, context)).status).toBe(404);
    expect((await merge(req, context)).status).toBe(404);
    expect((await reset()).status).toBe(404);
  });
  it('requires both flags and loopback; hosted mode wins even when flags and credentials exist', () => {
    vi.stubEnv('NEXT_PUBLIC_ENABLE_LOCAL_PATCH_LAB', 'true');
    expect(isLocalPatchLabEnabled()).toBe(false);
    vi.stubEnv('ENABLE_LOCAL_PATCH_LAB', 'true');
    expect(proxy(request()).status).toBe(200);
    expect(proxy(request('example.com')).status).toBe(404);
    for (const key of ['VERCEL', 'SWARM_PUBLIC_DEMO', 'NEXT_PUBLIC_DEMO_MODE']) {
      vi.stubEnv(key, key === 'VERCEL' ? '1' : key === 'SWARM_PUBLIC_DEMO' ? 'true' : 'public');
      vi.stubEnv('OPENAI_API_KEY', 'placeholder-not-a-real-key');
      expect(isLocalPatchLabEnabled()).toBe(false);
      expect(proxy(request()).status).toBe(404);
      expect(() => resolveLanguageModel('openai/test')).toThrow('disabled');
      vi.stubEnv(key, '');
    }
  });
});
