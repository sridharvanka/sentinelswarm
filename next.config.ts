import type { NextConfig } from 'next';

const localLab = !process.env.VERCEL && process.env.SWARM_PUBLIC_DEMO !== 'true' && process.env.NEXT_PUBLIC_DEMO_MODE !== 'public' && process.env.ENABLE_LOCAL_PATCH_LAB === 'true' && process.env.NEXT_PUBLIC_ENABLE_LOCAL_PATCH_LAB === 'true';

const nextConfig: NextConfig = {
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || '',
  env: {
    NEXT_PUBLIC_ENABLE_LOCAL_PATCH_LAB: localLab ? 'true' : 'false',
    NEXT_PUBLIC_DEMO_MODE: localLab ? 'local' : 'public',
    NEXT_PUBLIC_BASE_PATH: process.env.NEXT_PUBLIC_BASE_PATH || '',
  },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'self' https://sridharvanka.me; base-uri 'self'; object-src 'none'" },
    ] }];
  },
  serverExternalPackages: ['typescript', '@vercel/sandbox', '@neondatabase/serverless'],
  outputFileTracingIncludes: {
    '/api/**/*': ['./target-repo/**/*'],
  },
};

export default nextConfig;
