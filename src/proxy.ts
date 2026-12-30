import { NextResponse, type NextRequest } from 'next/server';
import { isLocalPatchLabEnabled } from './lib/public-demo';

/** Hosted visitors get a browser-only replay. No paid AI, repository, filesystem, or ticket APIs. */
export function proxy(request: NextRequest) {
  const hostname = request.nextUrl?.hostname;
  if (!isLocalPatchLabEnabled() || !['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
    return NextResponse.json({ error: 'The public demo runs a private replay in your browser. Live code and AI execution are available only in the local project.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.next();
}

export const config = { matcher: ['/api/:path*'] };
