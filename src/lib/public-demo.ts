/** Replay is the safe default, including local checkouts with no configuration. */
export const LOCAL_PATCH_LAB_ENABLED = process.env.NEXT_PUBLIC_ENABLE_LOCAL_PATCH_LAB === 'true';
export const PUBLIC_DEMO = !LOCAL_PATCH_LAB_ENABLED;
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';
export const apiPath = (path: string) => `${BASE_PATH}${path}`;

export function isHostedDemo(): boolean {
  return process.env.SWARM_PUBLIC_DEMO === 'true' || process.env.VERCEL === '1' || process.env.NEXT_PUBLIC_DEMO_MODE === 'public';
}

export function isLocalPatchLabEnabled(): boolean {
  return !isHostedDemo()
    && process.env.NEXT_PUBLIC_ENABLE_LOCAL_PATCH_LAB === 'true'
    && process.env.ENABLE_LOCAL_PATCH_LAB === 'true';
}

export function requireLocalPatchLab(): void {
  if (!isLocalPatchLabEnabled()) throw new Error('LOCAL PATCH LAB is disabled. Use the fictional browser replay, or explicitly enable both local lab flags outside hosted deployments.');
}

export function localLabUnavailable(): Response | null {
  return isLocalPatchLabEnabled() ? null : Response.json({ error: 'LOCAL PATCH LAB is disabled in the fictional replay.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
}
