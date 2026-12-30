import { NextResponse } from 'next/server';
import { STORE_CATALOG, PRODUCTION_SCENARIOS } from '@/lib/store/catalog';

export async function GET() {
  return NextResponse.json({
    products: STORE_CATALOG,
    scenarios: PRODUCTION_SCENARIOS,
  });
}
