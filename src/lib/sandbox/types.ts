export type SandboxDriver = 'vercel-firecracker' | 'docker-isolated' | 'local-ephemeral';

export interface SandboxRunRequest {
  /** Base repository files keyed by repo-relative path */
  repoFiles: Record<string, string>;
  /** Overlay files (repro test and/or candidate patch) keyed by repo-relative path */
  overlayFiles: Record<string, string>;
  /** Specific test file to run (e.g. "tests/pricing.repro.test.ts"), or omit to run full suite */
  testFile?: string;
  /** Whether to also run `tsc --noEmit` typechecking */
  runTypecheck?: boolean;
  /** Hard execution timeout in ms (default 30_000) */
  timeoutMs?: number;
}

export interface SandboxRunResult {
  driver: SandboxDriver;
  networkPolicy: 'deny-all' | 'unrestricted';
  command: string;
  exitCode: number;
  passed: boolean;
  stdout: string;
  stderr: string;
  combinedOutput: string;
  typecheckPassed: boolean;
  typecheckOutput: string;
  durationMs: number;
}

export interface SandboxRunner {
  readonly driver: SandboxDriver;
  runTests(request: SandboxRunRequest): Promise<SandboxRunResult>;
}
