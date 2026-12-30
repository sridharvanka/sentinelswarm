import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { resolveWorkspacePath } from '@/lib/repo/guardrails';
import type { SandboxRunRequest, SandboxRunResult, SandboxRunner } from './types';

const execFileAsync = promisify(execFile);

/**
 * Ephemeral isolated sandbox runner for local development (or Docker `--network none`
 * when `SANDBOX_DRIVER=docker`).
 *
 * - Materializes a fresh disposable `/tmp/sentinelswarm-sbx-<id>` workspace per run
 * - Strips all sensitive environment variables (no API keys / tokens exposed to tests)
 * - Runs REAL `vitest run` and optional REAL `tsc --noEmit`
 * - Destroys the workspace in `finally`
 */
export class LocalSandboxRunner implements SandboxRunner {
  readonly driver: 'docker-isolated' | 'local-ephemeral';

  constructor(useDocker = false) {
    this.driver = useDocker ? 'docker-isolated' : 'local-ephemeral';
  }

  async runTests(request: SandboxRunRequest): Promise<SandboxRunResult> {
    const start = Date.now();
    const timeoutMs = request.timeoutMs ?? 30_000;
    const sbxDir = path.join(os.tmpdir(), `sentinelswarm-sbx-${crypto.randomUUID()}`);

    const mergedFiles: Record<string, string> = {
      ...request.repoFiles,
      ...request.overlayFiles,
    };

    try {
      await fs.mkdir(sbxDir, { recursive: true });

      for (const [relPath, content] of Object.entries(mergedFiles)) {
        const dest = resolveWorkspacePath(sbxDir, relPath);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, content, 'utf8');
      }

      const rootNodeModules = path.join(process.cwd(), 'node_modules');
      const sbxNodeModules = path.join(sbxDir, 'node_modules');
      await fs.symlink(rootNodeModules, sbxNodeModules, 'dir');

      const vitestBin = path.join(rootNodeModules, '.bin', 'vitest');
      const tscBin = path.join(rootNodeModules, '.bin', 'tsc');

      // Sanitized environment: strip secrets & network proxy creds
      const safeEnv: NodeJS.ProcessEnv = {
        PATH: process.env.PATH,
        HOME: sbxDir,
        NODE_ENV: 'test',
        CI: 'true',
        NO_COLOR: '1',
      };

      const vitestArgs = request.testFile
        ? ['run', request.testFile, '--no-color']
        : ['run', '--no-color'];

      let exitCode = 0;
      let stdout = '';
      let stderr = '';
      let commandLabel = '';

      if (this.driver === 'docker-isolated') {
        commandLabel = `docker run --rm --network none --memory 512m --cpus 1 node:24-alpine npx vitest ${vitestArgs.join(' ')}`;
        try {
          const res = await execFileAsync(
            'docker',
            [
              'run',
              '--rm',
              '--network',
              'none',
              '--memory',
              '512m',
              '--cpus',
              '1',
              '-v',
              `${sbxDir}:/workspace`,
              '-v',
              `${rootNodeModules}:/workspace/node_modules:ro`,
              '-w',
              '/workspace',
              'node:24-alpine',
              'node',
              'node_modules/vitest/vitest.mjs',
              ...vitestArgs,
            ],
            { timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024 }
          );
          stdout = res.stdout;
          stderr = res.stderr;
        } catch (err) {
          const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
          exitCode = typeof e.code === 'number' ? e.code : 1;
          stdout = e.stdout ?? '';
          stderr = e.stderr ?? e.message ?? 'Docker sandbox test failed';
        }
      } else {
        commandLabel = `vitest ${vitestArgs.join(' ')} [ephemeral-sandbox]`;
        try {
          const res = await execFileAsync(vitestBin, vitestArgs, {
            cwd: sbxDir,
            env: safeEnv,
            timeout: timeoutMs,
            maxBuffer: 2 * 1024 * 1024,
          });
          stdout = res.stdout;
          stderr = res.stderr;
        } catch (err) {
          const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
          exitCode = typeof e.code === 'number' ? e.code : 1;
          stdout = e.stdout ?? '';
          stderr = e.stderr ?? e.message ?? 'Vitest failed';
        }
      }

      let typecheckPassed = true;
      let typecheckOutput = '';
      if (request.runTypecheck) {
        try {
          const tc = await execFileAsync(tscBin, ['--noEmit', '--pretty', 'false'], {
            cwd: sbxDir,
            env: safeEnv,
            timeout: timeoutMs,
            maxBuffer: 1024 * 1024,
          });
          typecheckOutput = (tc.stdout || 'TypeScript check passed (0 errors).').trim();
        } catch (err) {
          const e = err as { stdout?: string; stderr?: string; message?: string };
          typecheckPassed = false;
          typecheckOutput = [e.stdout, e.stderr, e.message].filter(Boolean).join('\n').trim();
        }
      }

      const combinedOutput = [stdout, stderr].filter(Boolean).join('\n').trim();

      return {
        driver: this.driver,
        networkPolicy: this.driver === 'docker-isolated' ? 'deny-all' : 'unrestricted',
        command: commandLabel,
        exitCode,
        passed: exitCode === 0,
        stdout,
        stderr,
        combinedOutput,
        typecheckPassed,
        typecheckOutput,
        durationMs: Date.now() - start,
      };
    } finally {
      await fs.rm(sbxDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
