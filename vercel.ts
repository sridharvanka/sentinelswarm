import type { VercelConfig } from '@vercel/config/v1';

export const config: VercelConfig = {
  framework: 'nextjs',
  buildCommand: 'npm run build',
  functions: {
    'src/app/api/swarm/tickets/[id]/run/route.ts': {
      maxDuration: 300,
    },
  },
};
