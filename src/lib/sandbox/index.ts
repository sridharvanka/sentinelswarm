import { LocalSandboxRunner } from './local-sandbox';
import type { SandboxDriver, SandboxRunner } from './types';
import { VercelSandboxRunner } from './vercel-sandbox';

export * from './types';

export function resolveActiveSandboxDriver(): SandboxDriver {
  const configured = (process.env.SANDBOX_DRIVER || 'auto').toLowerCase();

  if (configured === 'vercel') return 'vercel-firecracker';
  if (configured === 'docker') return 'docker-isolated';
  if (configured === 'local') return 'local-ephemeral';

  // Auto mode: use Vercel Sandbox Firecracker microVMs on Vercel when OIDC/token is available
  if (
    process.env.VERCEL &&
    (process.env.VERCEL_OIDC_TOKEN ||
      (process.env.VERCEL_TOKEN && process.env.VERCEL_PROJECT_ID && process.env.VERCEL_TEAM_ID))
  ) {
    return 'vercel-firecracker';
  }

  return 'local-ephemeral';
}

export function getSandboxNetworkPolicy(): 'deny-all' | 'unrestricted' {
  return resolveActiveSandboxDriver() === 'local-ephemeral' ? 'unrestricted' : 'deny-all';
}

export function createSandboxRunner(): SandboxRunner {
  const driver = resolveActiveSandboxDriver();
  if (driver === 'vercel-firecracker') {
    return new VercelSandboxRunner();
  }
  return new LocalSandboxRunner(driver === 'docker-isolated');
}
