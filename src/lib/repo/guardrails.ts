import path from 'node:path';
import type { ReviewFinding } from '@/lib/swarm/types';

export interface PathPolicyResult {
  allowed: boolean;
  normalizedPath: string;
  reason?: string;
}

function normalizeRepoPath(rawPath: string): string | null {
  if (path.posix.isAbsolute(rawPath) || /^[A-Za-z]:/.test(rawPath) || rawPath.includes('\\')) return null;
  const cleaned = rawPath.trim();
  if (!cleaned || cleaned.includes('\0')) return null;
  const resolved = path.posix.normalize(cleaned);
  if (resolved.startsWith('..') || path.posix.isAbsolute(resolved)) {
    return null;
  }
  return resolved;
}

/**
 * Repro & Test Agent may ONLY create new `tests/<name>.repro.test.ts` files.
 * It cannot overwrite existing unit tests or touch production source files.
 */
export function checkReproWriteBoundary(rawPath: string): PathPolicyResult {
  const normalized = normalizeRepoPath(rawPath);
  if (!normalized) {
    return {
      allowed: false,
      normalizedPath: rawPath,
      reason: 'Path traversal or invalid relative path blocked.',
    };
  }

  if (!/^tests\/[a-zA-Z0-9._-]+\.repro\.test\.ts$/.test(normalized)) {
    return {
      allowed: false,
      normalizedPath: normalized,
      reason:
        'Repro & Test Agent may only write new reproduction test files matching tests/<name>.repro.test.ts.',
    };
  }

  return { allowed: true, normalizedPath: normalized };
}

const PROTECTED_PATHS = [
  /^tests\//,
  /^\.github\//,
  /^docs\//,
  /^src\/services\/auth\.ts$/,
  /^package(-lock)?\.json$/,
  /^tsconfig\.json$/,
  /^vitest\.config\./,
  /^\.env/,
];

/**
 * Anti-Cheating Diff Boundaries for Patch Engineer:
 * - Blocks modifications to existing test files, CI/CD configs, auth modules, or build configs.
 * - Only permits targeted edits to TypeScript files under src/ (excluding protected security modules).
 */
export function checkPatchWriteBoundary(rawPath: string): PathPolicyResult {
  const normalized = normalizeRepoPath(rawPath);
  if (!normalized) {
    return {
      allowed: false,
      normalizedPath: rawPath,
      reason: 'Path traversal or invalid relative path blocked.',
    };
  }

  for (const pattern of PROTECTED_PATHS) {
    if (pattern.test(normalized)) {
      return {
        allowed: false,
        normalizedPath: normalized,
        reason: `Anti-Cheating Diff Boundary violation: Patch Engineer is forbidden from modifying protected path "${normalized}".`,
      };
    }
  }

  if (!/^src\/[a-zA-Z0-9/_-]+\.ts$/.test(normalized)) {
    return {
      allowed: false,
      normalizedPath: normalized,
      reason: `Patch Engineer may only edit TypeScript source files under src/ (blocked "${normalized}").`,
    };
  }

  return { allowed: true, normalizedPath: normalized };
}

/**
 * Deterministic SAST & style scanner run alongside TypeScript typechecking
 * before the Security & Style Reviewer LLM renders its verdict.
 */
export function runStaticSecurityAudit(
  modifiedFiles: Record<string, string>
): { passed: boolean; findings: ReviewFinding[] } {
  const findings: ReviewFinding[] = [];

  const rules: Array<{
    regex: RegExp;
    severity: ReviewFinding['severity'];
    category: ReviewFinding['category'];
    message: string;
  }> = [
    {
      regex: /\beval\s*\(|new\s+Function\s*\(/,
      severity: 'critical',
      category: 'security',
      message: 'Dynamic code execution (eval / new Function) is forbidden.',
    },
    {
      regex: /child_process|execSync|spawnSync/,
      severity: 'critical',
      category: 'security',
      message: 'Shell execution primitives are forbidden inside checkout services.',
    },
    {
      regex: /\bprocess\.env\b/,
      severity: 'warning',
      category: 'security',
      message: 'Direct process.env access detected inside domain service.',
    },
    {
      regex: /\bas\s+any\b/,
      severity: 'warning',
      category: 'style',
      message: 'Avoid `as any` type assertions; preserve strict TypeScript safety (ADR-002).',
    },
    {
      regex: /@ts-ignore|@ts-nocheck|eslint-disable/,
      severity: 'critical',
      category: 'style',
      message: 'Type/lint suppression pragmas are prohibited in production patches.',
    },
    {
      regex: /\.toFixed\s*\(|parseFloat\s*\(/,
      severity: 'warning',
      category: 'adr-compliance',
      message: 'Floating-point currency conversion detected; keep arithmetic in integer cents (ADR-001).',
    },
    {
      regex: /\b(it|test|describe)\.skip\s*\(/,
      severity: 'critical',
      category: 'security',
      message: 'Test skipping detected — anti-cheating policy forbids weakening test suites.',
    },
  ];

  for (const [filePath, content] of Object.entries(modifiedFiles)) {
    for (const rule of rules) {
      if (rule.regex.test(content)) {
        findings.push({
          severity: rule.severity,
          category: rule.category,
          file: filePath,
          message: rule.message,
        });
      }
    }
  }

  const hasCritical = findings.some((f) => f.severity === 'critical');
  return { passed: !hasCritical, findings };
}

/**
 * Computes a clean unified diff between original and modified file contents.
 */
export function createUnifiedDiff(
  filePath: string,
  oldContent: string,
  newContent: string
): string {
  const oldLines = oldContent === '' ? [] : oldContent.replace(/\r\n/g, '\n').split('\n');
  const newLines = newContent === '' ? [] : newContent.replace(/\r\n/g, '\n').split('\n');

  // Simple LCS-based line diff (target files are compact < 500 lines)
  const m = oldLines.length;
  const n = newLines.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  type Op = { type: ' ' | '-' | '+'; line: string; oldNum: number; newNum: number };
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      ops.push({ type: ' ', line: oldLines[i], oldNum: i + 1, newNum: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: '-', line: oldLines[i], oldNum: i + 1, newNum: j + 1 });
      i++;
    } else {
      ops.push({ type: '+', line: newLines[j], oldNum: i + 1, newNum: j + 1 });
      j++;
    }
  }
  while (i < m) {
    ops.push({ type: '-', line: oldLines[i], oldNum: i + 1, newNum: j + 1 });
    i++;
  }
  while (j < n) {
    ops.push({ type: '+', line: newLines[j], oldNum: i + 1, newNum: j + 1 });
    j++;
  }

  const hasChanges = ops.some((o) => o.type !== ' ');
  if (!hasChanges) return '';

  const context = 3;
  const changedIndices = ops
    .map((o, idx) => (o.type !== ' ' ? idx : -1))
    .filter((idx) => idx >= 0);

  const ranges: Array<[number, number]> = [];
  for (const idx of changedIndices) {
    const start = Math.max(0, idx - context);
    const end = Math.min(ops.length - 1, idx + context);
    if (ranges.length === 0 || start > ranges[ranges.length - 1][1] + 1) {
      ranges.push([start, end]);
    } else {
      ranges[ranges.length - 1][1] = end;
    }
  }

  const out: string[] = [
    `diff --git a/${filePath} b/${filePath}`,
    oldContent === '' ? '--- /dev/null' : `--- a/${filePath}`,
    `+++ b/${filePath}`,
  ];

  for (const [start, end] of ranges) {
    const slice = ops.slice(start, end + 1);
    const oldCount = slice.filter((o) => o.type !== '+').length;
    const newCount = slice.filter((o) => o.type !== '-').length;
    const oldStart = oldContent === '' ? 0 : slice[0].oldNum;
    const newStart = slice[0].newNum;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const op of slice) {
      out.push(`${op.type}${op.line}`);
    }
  }

  return out.join('\n');
}

/** Resolve an agent-produced relative path without allowing it to escape its workspace. */
export function resolveWorkspacePath(workspace: string, relativePath: string): string {
  const normalized = normalizeRepoPath(relativePath);
  if (!normalized || normalized === '.' || normalized.split('/').includes('.git')) {
    throw new Error(`Invalid workspace path: ${relativePath}`);
  }
  return path.join(workspace, normalized);
}
