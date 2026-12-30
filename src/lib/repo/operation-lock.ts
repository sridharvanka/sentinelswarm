// A single local process owns the shared checkout repository.
const shared = globalThis as typeof globalThis & { sentinelOperation?: string };
export function acquireRepoOperation(label: string): (() => void) | null {
  if (shared.sentinelOperation) return null;
  shared.sentinelOperation = label;
  return () => { shared.sentinelOperation = undefined; };
}
export function isRepoOperationActive(): boolean { return Boolean(shared.sentinelOperation); }
