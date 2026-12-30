import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import type { SwarmTicketState } from '@/lib/swarm/types';

let _sql: NeonQueryFunction<false, false> | null = null;
let _schemaReady = false;

export function isPostgresConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function getSql(): NeonQueryFunction<false, false> | null {
  if (!isPostgresConfigured()) return null;
  if (!_sql) {
    _sql = neon(process.env.DATABASE_URL!);
  }
  return _sql;
}

async function ensurePostgresSchema(sql: NeonQueryFunction<false, false>): Promise<void> {
  if (_schemaReady) return;
  await sql`
    CREATE TABLE IF NOT EXISTS swarm_tickets (
      issue_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      state_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  _schemaReady = true;
}

function getLocalStorePath(): string {
  if (process.env.VERCEL) {
    return '/tmp/sentinelswarm-tickets.json';
  }
  return path.join(process.cwd(), '.swarm-data', 'tickets.json');
}

async function readLocalTickets(): Promise<Record<string, SwarmTicketState>> {
  const filePath = getLocalStorePath();
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as Record<string, SwarmTicketState>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

async function writeLocalTickets(data: Record<string, SwarmTicketState>): Promise<void> {
  const filePath = getLocalStorePath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(temporary, filePath);
}

let pendingWrite: Promise<unknown> = Promise.resolve();
function updateLocalTickets(update: (data: Record<string, SwarmTicketState>) => void): Promise<void> {
  const operation = pendingWrite.then(async () => {
    const all = await readLocalTickets();
    update(all);
    await writeLocalTickets(all);
  });
  pendingWrite = operation.catch(() => {});
  return operation;
}

export async function saveTicketState(ticket: SwarmTicketState): Promise<void> {
  ticket.updated_at = new Date().toISOString();
  const sql = getSql();
  if (sql) {
    await ensurePostgresSchema(sql);
    await sql`
      INSERT INTO swarm_tickets (issue_id, status, state_json, created_at, updated_at)
      VALUES (${ticket.issue_id}, ${ticket.status}, ${JSON.stringify(ticket)}::jsonb, ${ticket.created_at}, ${ticket.updated_at})
      ON CONFLICT (issue_id)
      DO UPDATE SET
        status = EXCLUDED.status,
        state_json = EXCLUDED.state_json,
        updated_at = EXCLUDED.updated_at
    `;
    return;
  }

  await updateLocalTickets((all) => { all[ticket.issue_id] = ticket; });
}

export async function getTicketState(issueId: string): Promise<SwarmTicketState | null> {
  const sql = getSql();
  if (sql) {
    await ensurePostgresSchema(sql);
    const rows = await sql`
      SELECT state_json FROM swarm_tickets WHERE issue_id = ${issueId} LIMIT 1
    `;
    if (!rows.length) return null;
    return rows[0].state_json as SwarmTicketState;
  }

  const all = await readLocalTickets();
  return all[issueId] ?? null;
}

export async function listTicketStates(): Promise<SwarmTicketState[]> {
  const sql = getSql();
  if (sql) {
    await ensurePostgresSchema(sql);
    const rows = await sql`
      SELECT state_json FROM swarm_tickets ORDER BY updated_at DESC LIMIT 50
    `;
    return rows.map((r) => r.state_json as SwarmTicketState);
  }

  const all = await readLocalTickets();
  return Object.values(all).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export async function deleteTicketState(issueId: string): Promise<void> {
  const sql = getSql();
  if (sql) {
    await ensurePostgresSchema(sql);
    await sql`DELETE FROM swarm_tickets WHERE issue_id = ${issueId}`;
    return;
  }

  await updateLocalTickets((all) => { delete all[issueId]; });
}
