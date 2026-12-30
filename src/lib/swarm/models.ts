import { createOpenAI } from '@ai-sdk/openai';
import { createGateway } from 'ai';
import type { AgentRole } from './types';
import { requireLocalPatchLab } from '../public-demo';

export function getAiProvider(): 'openai' | 'gateway' {
  return process.env.AI_PROVIDER === 'gateway' ? 'gateway' : 'openai';
}

export function resolveLanguageModel(modelId: string, apiKeyOverride?: string) {
  requireLocalPatchLab();
  if (!hasAiGatewayAuth(apiKeyOverride)) throw new Error('Configure credentials for the selected AI provider before running the local patch lab.');
  if (getAiProvider() === 'openai') {
    if (!modelId.startsWith('openai/') && !modelId.startsWith('gpt-')) {
      throw new Error('Direct OpenAI mode requires an OpenAI model. Update SWARM_MODEL_* or use AI_PROVIDER=gateway.');
    }
    return createOpenAI({ apiKey: apiKeyOverride?.trim() || process.env.OPENAI_API_KEY })(modelId.replace(/^openai\//, ''));
  }
  return createGateway({ apiKey: apiKeyOverride?.trim() || process.env.AI_GATEWAY_API_KEY })(modelId);
}

export function resolveEmbeddingModel() {
  requireLocalPatchLab();
  if (!hasAiGatewayAuth()) throw new Error('Configure credentials before running local embeddings.');
  const id = getEmbeddingModelId();
  return getAiProvider() === 'openai'
    ? createOpenAI({ apiKey: process.env.OPENAI_API_KEY }).embedding(id.replace(/^openai\//, ''))
    : createGateway().embeddingModel(id);
}

export interface RoleModelProfile {
  role: AgentRole;
  displayName: string;
  profileLabel: string;
  modelId: string;
  permissions: string;
  responsibility: string;
}

/** Direct OpenAI by default; AI_PROVIDER=gateway preserves optional Gateway routing. */
export function getAgentModelProfiles(): Record<AgentRole, RoleModelProfile> {
  const defaultModel = (gatewayModel: string) => getAiProvider() === 'openai' ? 'openai/gpt-6.3-astra' : gatewayModel;
  return {
    tech_lead: {
      role: 'tech_lead',
      displayName: 'Tech Lead (Supervisor)',
      profileLabel: 'High-reasoning model',
      modelId: process.env.SWARM_MODEL_LEAD || defaultModel('anthropic/claude-opus-5.6'),
      permissions: 'State read/write, agent routing, escalation',
      responsibility:
        'Parses crash payload, coordinates handoffs, enforces Repro-First gate & token/retry caps, drafts PR.',
    },
    codebase_explorer: {
      role: 'codebase_explorer',
      displayName: 'Codebase Explorer',
      profileLabel: 'Fast, tool-calling model',
      modelId: process.env.SWARM_MODEL_EXPLORER || defaultModel('google/gemini-4-neon-fast'),
      permissions: 'Repo search, Git history & blame (read-only), ADR vector lookup',
      responsibility:
        'Maps stack trace to exact source files, checks git blame / recent deploys, pulls interfaces & ADRs.',
    },
    repro_agent: {
      role: 'repro_agent',
      displayName: 'Repro & Test Agent',
      profileLabel: 'Code-tuned model',
      modelId: process.env.SWARM_MODEL_REPRO || defaultModel('anthropic/claude-sonnet-5.6'),
      permissions: 'Write tests/*.repro.test.ts only, sandboxed test runner',
      responsibility:
        'Writes a minimal failing Vitest test in an isolated sandbox that reliably reproduces the exact crash on main.',
    },
    patch_engineer: {
      role: 'patch_engineer',
      displayName: 'Patch Engineer',
      profileLabel: 'High-reasoning code model',
      modelId: process.env.SWARM_MODEL_PATCH || defaultModel('anthropic/claude-opus-5.6'),
      permissions: 'Sandboxed src/ editor (anti-cheating boundaries), test runner',
      responsibility:
        'Writes minimal code fix making the reproduction test and full existing suite pass while honoring ADRs.',
    },
    security_reviewer: {
      role: 'security_reviewer',
      displayName: 'Security & Style Reviewer',
      profileLabel: 'Fast, rule-following model',
      modelId: process.env.SWARM_MODEL_REVIEW || defaultModel('google/gemini-4-neon-fast'),
      permissions: 'Diff reader, static analysis (SAST), TypeScript typecheck (isolated context)',
      responsibility:
        'Audits final diff for edge cases, security regressions, ADR compliance, and linter/type cleanliness.',
    },
  };
}

export function getEmbeddingModelId(): string {
  return process.env.SWARM_MODEL_EMBED || 'openai/text-embedding-3-small';
}

/** Compatibility name retained for callers; checks only the selected provider's credentials. */
export function hasAiGatewayAuth(overrideApiKey?: string): boolean {
  if (overrideApiKey?.trim()) return true;
  return getAiProvider() === 'openai'
    ? Boolean(process.env.OPENAI_API_KEY?.trim())
    : Boolean(process.env.AI_GATEWAY_API_KEY?.trim() || process.env.VERCEL_OIDC_TOKEN?.trim());
}

/**
 * Extracts total token count from an AI SDK v7 LanguageModelUsage object.
 */
export function extractTokenCount(usage?: {
  totalTokens?: number;
  inputTokens?: number;
  outputTokens?: number;
}): number {
  if (!usage) return 0;
  if (typeof usage.totalTokens === 'number' && !Number.isNaN(usage.totalTokens)) {
    return usage.totalTokens;
  }
  return (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
}
