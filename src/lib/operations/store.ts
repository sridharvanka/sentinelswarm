import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { initialOperationsState } from './engine';
import type { OperationsState } from './types';

// This replay is intentionally local and separate from real checkout incidents.
let pending: Promise<unknown> = Promise.resolve();
export function updateOperations<T>(update: (state: OperationsState) => T | Promise<T>): Promise<T> {
  const operation = pending.then(async () => {
    const directory = process.env.VERCEL ? '/tmp/sentinelswarm-operations' : path.join(process.cwd(), '.swarm-data');
    const file = path.join(directory, 'operations-v2.json');
    let state: OperationsState;
    try {
      state = JSON.parse(await fs.readFile(file, 'utf8')) as OperationsState;
      if (state.schema !== 1 || !Array.isArray(state.incidents)) throw new Error('Unsupported operations state.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      state = initialOperationsState(Date.now());
    }
    const result = await update(state);
    await fs.mkdir(directory, { recursive: true });
    const temporary = `${file}.${crypto.randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify(state), 'utf8');
      await fs.rename(temporary, file);
    } finally { await fs.rm(temporary, { force: true }); }
    return result;
  });
  pending = operation.catch(() => {});
  return operation;
}
