export const PUBLIC_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === 'public';
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';
export const apiPath = (path: string) => `${BASE_PATH}${path}`;

export function isHostedDemo(): boolean {
  return process.env.SWARM_PUBLIC_DEMO === 'true' || process.env.VERCEL === '1' || process.env.NEXT_PUBLIC_DEMO_MODE === 'public';
}
