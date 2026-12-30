import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { promisify } from 'node:util';
import vm from 'node:vm';
import ts from 'typescript';
import { createUnifiedDiff, resolveWorkspacePath } from './guardrails';

const execFileAsync = promisify(execFile);

export function getBaselineRepoDir(): string {
  return path.join(process.cwd(), 'target-repo');
}

export function getLiveRepoDir(): string {
  if (process.env.VERCEL) {
    return '/tmp/sentinelswarm-live-repo';
  }
  return path.join(process.cwd(), '.swarm-data', 'live-repo');
}

async function copyDirRecursive(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(srcPath, destPath);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function runGit(cwd: string, args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      timeout: 10000,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Alex Rivera',
        GIT_AUTHOR_EMAIL: 'alex.rivera@acme-commerce.dev',
        GIT_COMMITTER_NAME: 'Alex Rivera',
        GIT_COMMITTER_EMAIL: 'alex.rivera@acme-commerce.dev',
      },
    });
    return { ok: true, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: (e.stdout ?? '').trim(),
      stderr: (e.stderr ?? e.message ?? 'git failed').trim(),
    };
  }
}

/**
 * Ensures a live, writable git repository seeded from `target-repo/` exists
 * with realistic release commits so `git blame` and `git log` work both locally
 * and on Vercel Fluid Compute (`/tmp`).
 */
let repositoryInitialization: Promise<{ headCommit: string; liveDir: string }> | null = null;

export async function ensureLiveRepo(): Promise<string> {
  if (repositoryInitialization) return (await repositoryInitialization).liveDir;
  const liveDir = getLiveRepoDir();
  const marker = path.join(liveDir, 'package.json');

  try {
    await fs.access(marker);
    await fs.access(path.join(liveDir, '.git', 'refs', 'heads', 'main'));
    return liveDir;
  } catch {
    // Not initialized yet
  }

  await resetLiveRepo();
  return liveDir;
}

export async function resetLiveRepo(): Promise<{ headCommit: string; liveDir: string }> {
  if (!repositoryInitialization) {
    repositoryInitialization = initializeLiveRepo().finally(() => { repositoryInitialization = null; });
  }
  return repositoryInitialization;
}

async function initializeLiveRepo(): Promise<{ headCommit: string; liveDir: string }> {
  const baseline = getBaselineRepoDir();
  const liveDir = getLiveRepoDir();

  await fs.rm(liveDir, { recursive: true, force: true });
  await copyDirRecursive(baseline, liveDir);

  // Initialize realistic commit history so `git blame` & `git log` trace real release commits
  const initRes = await runGit(liveDir, ['init', '-b', 'main']);
  if (!initRes.ok) throw new Error(`Could not initialize target git repository: ${initRes.stderr}`);
  if (initRes.ok) {
    await runGit(liveDir, ['config', 'user.name', 'Alex Rivera']);
    await runGit(liveDir, ['config', 'user.email', 'alex.rivera@acme-commerce.dev']);

    // Commit 1: Base architecture, types, docs, auth, tests
    await runGit(liveDir, [
      'add',
      'package.json',
      'tsconfig.json',
      'vitest.config.ts',
      'docs',
      'src/types',
      'src/services/auth.ts',
      'src/services/checkout.ts',
      'tests',
    ]);
    await runGit(liveDir, ['commit', '-m', 'chore: initialize acme-checkout-api v2.12.0 & ADRs']);

    // Commit 2: Inventory reservation
    await runGit(liveDir, ['add', 'src/services/inventory.ts']);
    await runGit(liveDir, [
      'commit',
      '-m',
      'feat(inventory): add per-line warehouse reservation pre-check (v2.13.0)',
    ]);

    // Commit 3: Expedited shipping weight surcharge
    await runGit(liveDir, ['add', 'src/services/shipping.ts']);
    await runGit(liveDir, [
      'commit',
      '-m',
      'feat(shipping): add express and overnight parcel weight surcharge (v2.13.4)',
    ]);

    // Commit 4: High-value promo tier path
    await runGit(liveDir, ['add', 'src/services/pricing.ts']);
    await runGit(liveDir, [
      'commit',
      '-m',
      'feat(pricing): optimize high-value order promo evaluation (v2.14.0)',
    ]);
  }

  const head = await runGit(liveDir, ['rev-parse', '--short', 'HEAD']);
  if (!head.ok) throw new Error(`Could not initialize repository history: ${head.stderr}`);
  return { headCommit: head.stdout, liveDir };
}

export async function getHeadCommitShort(): Promise<string> {
  const liveDir = await ensureLiveRepo();
  const res = await runGit(liveDir, ['rev-parse', '--short', 'HEAD']);
  if (!res.ok || !res.stdout) throw new Error(`Could not read repository HEAD: ${res.stderr}`);
  return res.stdout;
}

export async function listRepoFiles(prefix = ''): Promise<string[]> {
  const liveDir = await ensureLiveRepo();
  const results: string[] = [];

  async function walk(dir: string, relBase: string) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(abs, rel);
      } else if (!prefix || rel.startsWith(prefix)) {
        results.push(rel);
      }
    }
  }

  await walk(liveDir, '');
  return results.sort();
}

export async function readRepoFile(relPath: string): Promise<string> {
  const liveDir = await ensureLiveRepo();
  const clean = path.posix.normalize(relPath.replace(/\\/g, '/').replace(/^\/+/, ''));
  if (clean.startsWith('..')) {
    throw new Error(`Invalid path: ${relPath}`);
  }
  const abs = path.join(liveDir, clean);
  return fs.readFile(abs, 'utf8');
}

export async function readAllRepoFiles(): Promise<Record<string, string>> {
  const files = await listRepoFiles();
  const map: Record<string, string> = {};
  for (const rel of files) {
    map[rel] = await readRepoFile(rel);
  }
  return map;
}

export async function searchRepoCode(
  query: string
): Promise<Array<{ file: string; line: number; text: string }>> {
  const files = await listRepoFiles();
  const hits: Array<{ file: string; line: number; text: string }> = [];
  const needle = query.toLowerCase();

  for (const file of files) {
    const content = await readRepoFile(file);
    const lines = content.split('\n');
    for (let idx = 0; idx < lines.length; idx++) {
      if (lines[idx].toLowerCase().includes(needle)) {
        hits.push({ file, line: idx + 1, text: lines[idx].trim() });
        if (hits.length >= 40) return hits;
      }
    }
  }
  return hits;
}

export async function gitBlameFile(
  relPath: string,
  aroundLine?: number
): Promise<{ commit: string; blameOutput: string }> {
  const liveDir = await ensureLiveRepo();
  const args = ['blame', '--abbrev=7'];
  if (aroundLine && aroundLine > 0) {
    const start = Math.max(1, aroundLine - 6);
    const end = aroundLine + 6;
    args.push('-L', `${start},${end}`);
  }
  args.push('--', relPath);

  const res = await runGit(liveDir, args);
  if (res.ok && res.stdout) {
    const firstCommit = res.stdout.split('\n')[0]?.split(/\s+/)[0]?.replace(/^\^/, '') || 'a8f31c9';
    return { commit: firstCommit, blameOutput: res.stdout };
  }

  throw new Error(`Git blame failed for ${relPath}: ${res.stderr}`);
}

export async function gitLogRepo(relPath?: string, limit = 8): Promise<string[]> {
  const liveDir = await ensureLiveRepo();
  const args = ['log', `-n`, String(limit), '--pretty=format:%h %ad %an — %s', '--date=short'];
  if (relPath) args.push('--', relPath);

  const res = await runGit(liveDir, args);
  if (res.ok && res.stdout) {
    return res.stdout.split('\n').filter(Boolean);
  }
  throw new Error(`Git log failed: ${res.stderr}`);
}

export async function buildCombinedDiff(
  proposedFiles: Record<string, string>
): Promise<string> {
  const chunks: string[] = [];
  for (const [relPath, newContent] of Object.entries(proposedFiles)) {
    let oldContent = '';
    try {
      oldContent = await readRepoFile(relPath);
    } catch {
      oldContent = '';
    }
    const diff = createUnifiedDiff(relPath, oldContent, newContent);
    if (diff) chunks.push(diff);
  }
  return chunks.join('\n\n');
}

/**
 * Commits the repro test + patch onto a dedicated git branch in the live repo
 * while leaving `main` unmodified until HITL approval.
 */
export async function createLocalPrBranch(
  branchName: string,
  commitMessage: string,
  filesToCommit: Record<string, string>
): Promise<{ branch: string; commitHash: string }> {
  const liveDir = await ensureLiveRepo();

  const worktree = await fs.mkdtemp(path.join(os.tmpdir(), 'sentinel-pr-'));
  // A separate worktree prevents storefront requests from executing unmerged code.
  try {
    const created = await runGit(liveDir, ['worktree', 'add', '-B', branchName, worktree, 'main']);
    if (!created.ok) throw new Error(`Could not create review branch: ${created.stderr}`);
    for (const [relPath, content] of Object.entries(filesToCommit)) {
      const abs = resolveWorkspacePath(worktree, relPath);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      await fs.writeFile(abs, content, 'utf8');
    }
    for (const args of [['add', '.'], ['commit', '-m', commitMessage]]) {
      const result = await runGit(worktree, args);
      if (!result.ok) throw new Error(`Could not commit review branch: ${result.stderr}`);
    }
    const result = await runGit(worktree, ['rev-parse', '--short', 'HEAD']);
    if (!result.ok) throw new Error(result.stderr);
    return { branch: branchName, commitHash: result.stdout };
  } finally {
    await runGit(liveDir, ['worktree', 'remove', '--force', worktree]);
    await fs.rm(worktree, { recursive: true, force: true });
  }
}

/**
 * Applies an approved Draft PR to `main` in the live repo so the running Storefront
 * immediately executes the verified patch!
 */
export async function applyPatchToLiveMain(
  filesToApply: Record<string, string>,
  commitMessage: string
): Promise<{ commitHash: string }> {
  const liveDir = await ensureLiveRepo();
  await runGit(liveDir, ['checkout', 'main']);

  for (const [relPath, content] of Object.entries(filesToApply)) {
    const abs = resolveWorkspacePath(liveDir, relPath);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, content, 'utf8');
  }

  await runGit(liveDir, ['add', '.']);
  await runGit(liveDir, ['commit', '-m', commitMessage]);
  const hashRes = await runGit(liveDir, ['rev-parse', '--short', 'HEAD']);
  return { commitHash: hashRes.stdout || 'merged' };
}

/**
 * Dynamically compiles and executes `src/services/checkout.ts` directly from
 * the live working repository!
 *
 * This guarantees:
 * 1. The Storefront runs the REAL target-repo code (not a copy or mock).
 * 2. Any unhandled error produces a genuine V8 stack trace pointing to the
 *    exact relative source file and line number (e.g. `src/services/pricing.ts:51`).
 * 3. Merging a Swarm PR immediately patches live Storefront checkouts!
 */
export async function executeLiveCheckout<TReq, TRes>(request: TReq): Promise<TRes> {
  const liveDir = await ensureLiveRepo();
  const moduleCache = new Map<string, Record<string, unknown>>();

  const tsFiles = await listRepoFiles('src/');
  const sources = new Map<string, string>();
  for (const rel of tsFiles) {
    if (rel.endsWith('.ts')) {
      sources.set(rel, await readRepoFile(rel));
    }
  }

  function loadModule(relPath: string): Record<string, unknown> {
    const normalized = relPath.endsWith('.ts') ? relPath : `${relPath}.ts`;
    const cached = moduleCache.get(normalized);
    if (cached) return cached;

    const source = sources.get(normalized);
    if (!source) {
      throw new Error(`Module not found in live target-repo: ${normalized}`);
    }

    const transpiled = ts.transpileModule(source, {
      fileName: normalized,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        sourceMap: false,
      },
    });

    const exportsObj: Record<string, unknown> = {};
    const moduleObj = { exports: exportsObj };
    moduleCache.set(normalized, exportsObj);

    const localRequire = (specifier: string) => {
      if (specifier.startsWith('.')) {
        const dir = path.posix.dirname(normalized);
        const resolved = path.posix.normalize(path.posix.join(dir, specifier));
        return loadModule(resolved);
      }
      throw new Error(`External require not permitted in target-repo runtime: ${specifier}`);
    };

    const wrapper = `(function (exports, require, module, __filename, __dirname) {\n${transpiled.outputText}\n})`;
    const script = new vm.Script(wrapper, {
      filename: normalized,
      lineOffset: -1,
    });
    const fn = script.runInThisContext();
    fn(exportsObj, localRequire, moduleObj, normalized, path.posix.dirname(normalized));
    moduleCache.set(normalized, moduleObj.exports);
    return moduleObj.exports;
  }

  const checkoutMod = loadModule('src/services/checkout.ts');
  const processCheckout = checkoutMod.processCheckout as (req: TReq) => TRes;
  return processCheckout(request);
}
