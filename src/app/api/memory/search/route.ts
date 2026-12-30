import { localLabUnavailable } from '@/lib/public-demo';
import { NextResponse } from 'next/server';
import { listAllKnowledgeDocs, searchLongTermMemory } from '@/lib/memory/vector-store';

export async function GET(request: Request) {
  const unavailable = localLabUnavailable();
  if (unavailable) return unavailable;
  const url = new URL(request.url);
  const query = url.searchParams.get('q')?.trim();

  if (query) {
    const result = await searchLongTermMemory(query, 4);
    return NextResponse.json(result);
  }

  const all = await listAllKnowledgeDocs();
  return NextResponse.json(all);
}
