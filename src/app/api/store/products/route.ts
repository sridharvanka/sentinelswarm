import { localLabUnavailable } from '@/lib/public-demo';
import { NextResponse } from 'next/server';
import { STORE_CATALOG, PRODUCTION_SCENARIOS } from '@/lib/store/catalog';

export async function GET() {
  const unavailable = localLabUnavailable();
  if (unavailable) return unavailable;
  return NextResponse.json({
    products: STORE_CATALOG,
    scenarios: PRODUCTION_SCENARIOS,
  });
}
