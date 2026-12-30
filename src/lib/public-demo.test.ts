import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isHostedDemo } from './public-demo';
import { proxy } from '../proxy';
import type { NextRequest } from 'next/server';
import { getAgentModelProfiles, getAiProvider, hasAiGatewayAuth, resolveLanguageModel } from './swarm/models';

beforeEach(() => {
  vi.stubEnv('VERCEL', ''); vi.stubEnv('SWARM_PUBLIC_DEMO', ''); vi.stubEnv('NEXT_PUBLIC_DEMO_MODE', '');
  vi.stubEnv('ENABLE_LOCAL_PATCH_LAB', 'true'); vi.stubEnv('NEXT_PUBLIC_ENABLE_LOCAL_PATCH_LAB', 'true');
});
afterEach(() => vi.unstubAllEnvs());
describe('Public demo boundary', () => {
  it('blocks API routes on every hosted deployment even without a public-mode environment variable', () => {
    vi.stubEnv('VERCEL', '1'); vi.stubEnv('SWARM_PUBLIC_DEMO', ''); vi.stubEnv('NEXT_PUBLIC_DEMO_MODE', '');
    expect(isHostedDemo()).toBe(true);
    expect(proxy({ nextUrl: { hostname: '127.0.0.1' } } as NextRequest).status).toBe(404);
  });
  it('permits local development APIs and explicit public previews block them', () => {
    vi.stubEnv('VERCEL', ''); vi.stubEnv('SWARM_PUBLIC_DEMO', ''); vi.stubEnv('NEXT_PUBLIC_DEMO_MODE', '');
    expect(proxy({ nextUrl: { hostname: '127.0.0.1' } } as NextRequest).status).toBe(200);
    vi.stubEnv('SWARM_PUBLIC_DEMO', 'true');
    expect(proxy({ nextUrl: { hostname: '127.0.0.1' } } as NextRequest).status).toBe(404);
  });
});

describe('Direct OpenAI credentials and model selection', () => {
  it('uses direct OpenAI by default and does not mistake Gateway credentials for OpenAI access', () => {
    vi.stubEnv('AI_PROVIDER', ''); vi.stubEnv('OPENAI_API_KEY', ''); vi.stubEnv('AI_GATEWAY_API_KEY', 'gateway-test-placeholder'); vi.stubEnv('VERCEL_OIDC_TOKEN', 'oidc-test-placeholder');
    expect(getAiProvider()).toBe('openai'); expect(hasAiGatewayAuth()).toBe(false);
    vi.stubEnv('OPENAI_API_KEY', 'test-placeholder-not-a-real-key');
    expect(hasAiGatewayAuth()).toBe(true);
    expect(resolveLanguageModel('openai/gpt-6.3-astra').provider).toContain('openai');
  });
  it('routes all five default roles to OpenAI and rejects incompatible provider overrides', () => {
    vi.stubEnv('AI_PROVIDER', 'openai'); vi.stubEnv('OPENAI_API_KEY', 'not-a-real-key');
    for (const key of ['LEAD', 'EXPLORER', 'REPRO', 'PATCH', 'REVIEW']) vi.stubEnv(`SWARM_MODEL_${key}`, '');
    expect(Object.values(getAgentModelProfiles()).every((profile) => profile.modelId.startsWith('openai/'))).toBe(true);
    expect(() => resolveLanguageModel('anthropic/a-model')).toThrow('Direct OpenAI mode');
  });
  it('keeps Gateway routing opt-in', () => {
    vi.stubEnv('AI_PROVIDER', 'gateway'); vi.stubEnv('AI_GATEWAY_API_KEY', ''); vi.stubEnv('VERCEL_OIDC_TOKEN', ''); vi.stubEnv('OPENAI_API_KEY', 'test-placeholder');
    expect(hasAiGatewayAuth()).toBe(false);
    expect(hasAiGatewayAuth('session-placeholder')).toBe(true);
  });
});
