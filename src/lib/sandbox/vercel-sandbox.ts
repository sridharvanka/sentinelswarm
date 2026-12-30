import { Sandbox } from '@vercel/sandbox';
import ms from 'ms';
import type { SandboxRunRequest, SandboxRunResult, SandboxRunner } from './types';

/**
 * Zero-network Vitest-compatible runner executed inside the Firecracker microVM
 * (Node 24 native TypeScript stripping) so the sandbox can stay strictly
 * `networkPolicy: 'deny-all'` with zero outbound internet access.
 */
const VITEST_SHIM_ESM = `
import assert from 'node:assert/strict';

const suites = [];
let currentSuite = { name: 'root', tests: [] };
suites.push(currentSuite);

export function describe(name, fn) {
  const prev = currentSuite;
  currentSuite = { name, tests: [] };
  suites.push(currentSuite);
  try {
    fn();
  } finally {
    currentSuite = prev;
  }
}

export function it(name, fn) {
  currentSuite.tests.push({ name, fn });
}

export const test = it;

function createMatchers(actual, negated = false) {
  const check = (cond, msg) => {
    if (negated ? cond : !cond) {
      throw new assert.AssertionError({ message: msg });
    }
  };

  return {
    get not() {
      return createMatchers(actual, !negated);
    },
    toBe(expected) {
      check(Object.is(actual, expected), \`Expected \${JSON.stringify(actual)} \${negated ? 'not ' : ''}to be \${JSON.stringify(expected)}\`);
    },
    toEqual(expected) {
      let ok = false;
      try { assert.deepStrictEqual(actual, expected); ok = true; } catch {}
      check(ok, \`Expected \${JSON.stringify(actual)} \${negated ? 'not ' : ''}to equal \${JSON.stringify(expected)}\`);
    },
    toStrictEqual(expected) {
      let ok = false;
      try { assert.deepStrictEqual(actual, expected); ok = true; } catch {}
      check(ok, \`Expected \${JSON.stringify(actual)} \${negated ? 'not ' : ''}to strictly equal \${JSON.stringify(expected)}\`);
    },
    toBeNull() {
      check(actual === null, \`Expected \${JSON.stringify(actual)} \${negated ? 'not ' : ''}to be null\`);
    },
    toBeUndefined() {
      check(actual === undefined, \`Expected \${JSON.stringify(actual)} \${negated ? 'not ' : ''}to be undefined\`);
    },
    toBeDefined() {
      check(actual !== undefined, \`Expected value \${negated ? 'not ' : ''}to be defined\`);
    },
    toBeTruthy() {
      check(Boolean(actual), \`Expected \${JSON.stringify(actual)} \${negated ? 'not ' : ''}to be truthy\`);
    },
    toBeFalsy() {
      check(!actual, \`Expected \${JSON.stringify(actual)} \${negated ? 'not ' : ''}to be falsy\`);
    },
    toBeGreaterThan(n) {
      check(actual > n, \`Expected \${actual} \${negated ? 'not ' : ''}to be > \${n}\`);
    },
    toBeGreaterThanOrEqual(n) {
      check(actual >= n, \`Expected \${actual} \${negated ? 'not ' : ''}to be >= \${n}\`);
    },
    toBeLessThan(n) {
      check(actual < n, \`Expected \${actual} \${negated ? 'not ' : ''}to be < \${n}\`);
    },
    toHaveLength(len) {
      check(actual?.length === len, \`Expected length \${actual?.length} \${negated ? 'not ' : ''}to be \${len}\`);
    },
    toContain(item) {
      const ok = typeof actual === 'string' ? actual.includes(item) : Array.isArray(actual) && actual.includes(item);
      check(ok, \`Expected \${JSON.stringify(actual)} \${negated ? 'not ' : ''}to contain \${JSON.stringify(item)}\`);
    },
    toMatch(pattern) {
      const ok = pattern instanceof RegExp ? pattern.test(String(actual)) : String(actual).includes(String(pattern));
      check(ok, \`Expected "\${actual}" \${negated ? 'not ' : ''}to match \${pattern}\`);
    },
    toThrow(expected) {
      let threw = false;
      let err;
      try {
        actual();
      } catch (e) {
        threw = true;
        err = e;
      }
      if (negated) {
        if (threw) throw new assert.AssertionError({ message: \`Expected function not to throw, but it threw: \${err?.stack || err}\` });
        return;
      }
      if (!threw) {
        throw new assert.AssertionError({ message: 'Expected function to throw, but it did not throw' });
      }
      if (typeof expected === 'function') {
        if (!(err instanceof expected)) {
          throw new assert.AssertionError({ message: \`Expected error to be instance of \${expected.name}, got \${err?.name}: \${err?.message}\` });
        }
      } else if (expected instanceof RegExp) {
        if (!expected.test(String(err?.message || err))) {
          throw new assert.AssertionError({ message: \`Expected error message "\${err?.message}" to match \${expected}\` });
        }
      } else if (typeof expected === 'string') {
        if (!String(err?.message || err).includes(expected)) {
          throw new assert.AssertionError({ message: \`Expected error message "\${err?.message}" to include "\${expected}"\` });
        }
      }
    },
  };
}

export function expect(actual) {
  return createMatchers(actual, false);
}

export async function __runAll(files) {
  let passed = 0;
  let failed = 0;
  for (const file of files) {
    suites.length = 0;
    currentSuite = { name: file, tests: [] };
    suites.push(currentSuite);
    try {
      await import(file);
    } catch (err) {
      failed++;
      console.error(\`FAIL \${file}\\n\${err?.stack || err}\`);
      continue;
    }
    for (const suite of suites) {
      for (const t of suite.tests) {
        try {
          await t.fn();
          passed++;
          console.log(\`  ✓ \${suite.name} > \${t.name}\`);
        } catch (err) {
          failed++;
          console.error(\`  ✗ \${suite.name} > \${t.name}\\n    \${err?.stack || err}\`);
        }
      }
    }
  }
  console.log(\`\\nTest Results: \${passed} passed, \${failed} failed\`);
  if (failed > 0) process.exit(1);
}
`;

/**
 * Ephemeral Firecracker microVM runner via `@vercel/sandbox` (v2).
 * Enforces `persistent: false`, `networkPolicy: 'deny-all'`, and explicit `stop()` cleanup.
 */
export class VercelSandboxRunner implements SandboxRunner {
  readonly driver = 'vercel-firecracker' as const;

  async runTests(request: SandboxRunRequest): Promise<SandboxRunResult> {
    const start = Date.now();
    const mergedFiles: Record<string, string> = {
      ...request.repoFiles,
      ...request.overlayFiles,
    };

    // Rewrite relative TS imports without `.ts` extensions so Node 24 native TS execution resolves them
    const sandboxFiles: Array<{ path: string; content: Buffer }> = [];
    for (const [relPath, raw] of Object.entries(mergedFiles)) {
      let content = raw;
      if (relPath.endsWith('.ts')) {
        content = content.replace(
          /(from\s+['"])(\.[^'"]+?)(['"])/g,
          (match, pre, spec, post) =>
            spec.endsWith('.ts') || spec.endsWith('.js') ? match : `${pre}${spec}.ts${post}`
        );
      }
      sandboxFiles.push({
        path: `/vercel/sandbox/repo/${relPath}`,
        content: Buffer.from(content, 'utf8'),
      });
    }

    // Add offline Vitest shim inside node_modules/vitest
    sandboxFiles.push({
      path: '/vercel/sandbox/repo/node_modules/vitest/package.json',
      content: Buffer.from(
        JSON.stringify({ name: 'vitest', type: 'module', exports: './index.mjs' }),
        'utf8'
      ),
    });
    sandboxFiles.push({
      path: '/vercel/sandbox/repo/node_modules/vitest/index.mjs',
      content: Buffer.from(VITEST_SHIM_ESM, 'utf8'),
    });

    const targetTests = request.testFile
      ? [`/vercel/sandbox/repo/${request.testFile}`]
      : Object.keys(mergedFiles)
          .filter((p) => p.startsWith('tests/') && p.endsWith('.test.ts'))
          .sort()
          .map((p) => `/vercel/sandbox/repo/${p}`);

    const runnerScript = `
import { __runAll } from './node_modules/vitest/index.mjs';
await __runAll(${JSON.stringify(targetTests)});
`;
    sandboxFiles.push({
      path: '/vercel/sandbox/repo/__run_tests.mjs',
      content: Buffer.from(runnerScript, 'utf8'),
    });

    const sandbox = await Sandbox.create({
      persistent: false,
      networkPolicy: 'deny-all',
      resources: { vcpus: 2 },
      timeout: Math.max(request.timeoutMs ?? ms('2m'), ms('1m')),
      tags: { app: 'sentinelswarm', isolation: 'deny-all' },
    });

    try {
      await sandbox.writeFiles(sandboxFiles);

      const cmdLabel = request.testFile
        ? `sandbox-vm vitest run ${request.testFile} [--network=deny-all]`
        : 'sandbox-vm vitest run [--network=deny-all]';

      const result = await sandbox.runCommand({
        cmd: 'node',
        args: ['--experimental-strip-types', '__run_tests.mjs'],
        cwd: '/vercel/sandbox/repo',
      });

      const stdout = await result.stdout();
      const stderr = await result.stderr();
      const combinedOutput = [stdout, stderr].filter(Boolean).join('\n').trim();

      return {
        driver: this.driver,
        networkPolicy: 'deny-all',
        command: cmdLabel,
        exitCode: result.exitCode,
        passed: result.exitCode === 0,
        stdout,
        stderr,
        combinedOutput,
        typecheckPassed: !request.runTypecheck,
        typecheckOutput: request.runTypecheck
          ? 'Typecheck unavailable in this offline remote runner; native TypeScript stripping is not a typecheck.'
          : 'Typecheck not requested.',
        durationMs: Date.now() - start,
      };
    } finally {
      await sandbox.stop().catch(() => {});
    }
  }
}
