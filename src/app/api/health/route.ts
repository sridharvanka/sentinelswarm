import { localLabUnavailable } from '@/lib/public-demo';
import { NextResponse } from 'next/server';
import { isPostgresConfigured } from '@/lib/db/store';
import { isGitHubConfigured } from '@/lib/pr/manager';
import { getHeadCommitShort } from '@/lib/repo/git';
import { resolveActiveSandboxDriver } from '@/lib/sandbox';
import { getAgentModelProfiles, getEmbeddingModelId, hasAiGatewayAuth, getAiProvider } from '@/lib/swarm/models';

export async function GET() {
  const unavailable = localLabUnavailable();
  if (unavailable) return unavailable;
  const headCommit = await getHeadCommitShort().catch(() => 'unknown');

  return NextResponse.json({
    ok: true,
    aiGatewayConfigured: hasAiGatewayAuth(),
    aiProvider: getAiProvider(),
    aiAuthMethod: hasAiGatewayAuth() ? `${getAiProvider()}-api-key` : 'none',
    sandboxDriver: resolveActiveSandboxDriver(),
    storageBackend: isPostgresConfigured() ? 'neon-postgres' : 'local-json',
    prMode: isGitHubConfigured() ? 'github' : 'local-git',
    targetRepoCommit: headCommit,
    embeddingModel: getEmbeddingModelId(),
    agents: Object.values(getAgentModelProfiles()),
  });
}
