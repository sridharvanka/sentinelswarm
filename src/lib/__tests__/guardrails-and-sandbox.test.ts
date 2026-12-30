import { describe, expect, it } from 'vitest';
import { readAllRepoFiles, resetLiveRepo, executeLiveCheckout, applyPatchToLiveMain, createLocalPrBranch, readRepoFile } from '@/lib/repo/git';
import {
  checkPatchWriteBoundary,
  checkReproWriteBoundary,
  createUnifiedDiff,
  runStaticSecurityAudit,
} from '@/lib/repo/guardrails';
import { getMergeBlockReason } from '@/lib/swarm/merge-policy';
import { acquireRepoOperation } from '@/lib/repo/operation-lock';
import { STORE_CATALOG } from '@/lib/store/catalog';
import { LocalSandboxRunner } from '@/lib/sandbox/local-sandbox';

describe('Production Guardrails & Ephemeral Sandbox', () => {
  it('enforces Anti-Cheating Diff Boundaries for Patch Engineer', () => {
    expect(checkPatchWriteBoundary('src/services/pricing.ts').allowed).toBe(true);
    expect(checkPatchWriteBoundary('tests/pricing.test.ts').allowed).toBe(false);
    expect(checkPatchWriteBoundary('src/services/auth.ts').allowed).toBe(false);
    expect(checkPatchWriteBoundary('.github/workflows/ci.yml').allowed).toBe(false);
    expect(checkPatchWriteBoundary('package.json').allowed).toBe(false);
    expect(checkPatchWriteBoundary('../secret.ts').allowed).toBe(false);
    expect(checkPatchWriteBoundary('/src/services/pricing.ts').allowed).toBe(false);
    expect(checkPatchWriteBoundary('C:/src/pricing.ts').allowed).toBe(false);
  });

  it('restricts Repro Agent to tests/*.repro.test.ts only', () => {
    expect(checkReproWriteBoundary('tests/pricing.repro.test.ts').allowed).toBe(true);
    expect(checkReproWriteBoundary('tests/pricing.test.ts').allowed).toBe(false);
    expect(checkReproWriteBoundary('src/services/pricing.ts').allowed).toBe(false);
  });

  it('flags SAST violations (eval, ts-ignore, test.skip)', () => {
    const clean = runStaticSecurityAudit({
      'src/services/pricing.ts': 'const code = promo?.discountCode?.trim() ?? null;',
    });
    expect(clean.passed).toBe(true);

    const malicious = runStaticSecurityAudit({
      'src/services/pricing.ts': 'eval("1+1"); // @ts-ignore',
    });
    expect(malicious.passed).toBe(false);
    expect(malicious.findings.some((f) => f.severity === 'critical')).toBe(true);
  });

  it('reproduces Bug #1 on main (fails) and verifies minimal fix (passes) in ephemeral sandbox', async () => {
    await resetLiveRepo();
    const repoFiles = await readAllRepoFiles();
    const sandbox = new LocalSandboxRunner(false);

    const reproTest = `
import { describe, expect, it } from 'vitest';
import { calculatePricing } from '../src/services/pricing';

describe('SENTRY-99214 repro', () => {
  it('does not throw when guest checkout >= $100 omits promo', () => {
    const res = calculatePricing({
      sessionId: 'sess_repro_01',
      items: [{
        sku: 'KEY-MECH-01',
        name: 'Keyboard',
        unitPriceCents: 14900,
        quantity: 1,
        category: 'hardware',
      }],
      shippingTier: 'standard',
      shippingCountry: 'US',
    });
    expect(res.subtotalCents).toBe(14900);
    expect(res.appliedPromoCode).toBeNull();
  });
});
`;

    // Step 1: Must FAIL on unmodified main (Repro-First Gate)
    const reproOnMain = await sandbox.runTests({
      repoFiles,
      overlayFiles: { 'tests/pricing.repro.test.ts': reproTest },
      testFile: 'tests/pricing.repro.test.ts',
    });
    expect(reproOnMain.networkPolicy).toBe('unrestricted');
    expect(reproOnMain.passed).toBe(false);
    expect(reproOnMain.combinedOutput).toContain('discountCode');

    // Step 2: Apply minimal ADR-002 fix & verify BOTH repro test and full suite + tsc PASS
    const fixedPricing = repoFiles['src/services/pricing.ts'].replace(
      'const rawCode = (promo as PromoContext).discountCode;',
      'const rawCode = promo?.discountCode;'
    );
    const diff = createUnifiedDiff(
      'src/services/pricing.ts',
      repoFiles['src/services/pricing.ts'],
      fixedPricing
    );
    expect(diff).toContain('-    const rawCode = (promo as PromoContext).discountCode;');
    expect(diff).toContain('+    const rawCode = promo?.discountCode;');

    const fullAfterFix = await sandbox.runTests({
      repoFiles,
      overlayFiles: {
        'tests/pricing.repro.test.ts': reproTest,
        'src/services/pricing.ts': fixedPricing,
      },
      runTypecheck: true,
    });
    expect(fullAfterFix.passed).toBe(true);
    expect(fullAfterFix.typecheckPassed).toBe(true);
  }, 30_000);
});


describe('Local checkout patch lifecycle', () => {
  const scenarios = [
    { service: 'pricing', sku: 'KEY-MECH-01', error: 'discountCode', tier: 'standard',
      fix: (source: string) => source.replace('const rawCode = (promo as PromoContext).discountCode;', 'const rawCode = promo?.discountCode;') },
    { service: 'inventory', sku: 'MON-4K-27', error: 'stock underflow', tier: 'standard',
      fix: (source: string) => source.replace('if (nextStock < 0) {', 'if (nextStock < 0) { throw new InsufficientInventoryError(item.sku, item.quantity, current); }\n    if (nextStock < 0) {') },
    { service: 'shipping', sku: 'GIFT-DIGI-50', error: 'weightGrams', tier: 'express',
      fix: (source: string) => source.replace('item.dimensions!.weightGrams', '(item.dimensions?.weightGrams ?? 0)') },
  ];
  for (const scenario of scenarios) {
    it(`executes the real ${scenario.service} crash, keeps draft changes off main, and applies an approved patch`, async () => {
      await resetLiveRepo();
      try {
        const product = STORE_CATALOG.find((item) => item.sku === scenario.sku)!;
        const item = { ...product, quantity: scenario.service === 'inventory' ? 2 : 1 };
        const request = {
          sessionId: 'integration-test', items: scenario.service === 'inventory' ? [item, item] : [item],
          shippingTier: scenario.tier, shippingCountry: 'US',
          ...(scenario.service !== 'pricing' ? { promo: { discountCode: 'WELCOME10' } } : {}),
        };
        await expect(executeLiveCheckout(request)).rejects.toThrow(scenario.error);
        const file = `src/services/${scenario.service}.ts`;
        const original = await readRepoFile(file);
        const fixed = scenario.fix(original);
        expect(fixed).not.toBe(original);
        const verification = await new LocalSandboxRunner().runTests({
          repoFiles: await readAllRepoFiles(), overlayFiles: { [file]: fixed }, runTypecheck: true,
        });
        expect(verification.passed, verification.combinedOutput).toBe(true);
        expect(verification.typecheckPassed, verification.typecheckOutput).toBe(true);
        const branch = await createLocalPrBranch(`swarm/test-${scenario.service}`, 'test: candidate fix', { [file]: fixed });
        expect(branch.commitHash).toMatch(/^[a-f0-9]+$/);
        expect(await readRepoFile(file)).toBe(original);
        await expect(executeLiveCheckout(request)).rejects.toThrow(scenario.error);
        await applyPatchToLiveMain({ [file]: fixed }, 'test: approve candidate fix');
        if (scenario.service === 'inventory') {
          await expect(executeLiveCheckout(request)).rejects.toMatchObject({ name: 'InsufficientInventoryError' });
        } else {
          await expect(executeLiveCheckout(request)).resolves.toBeDefined();
        }
      } finally { await resetLiveRepo(); }
    }, 30000);
  }
  it('rejects a second operation until the first releases the repository', () => {
    const release = acquireRepoOperation('test');
    expect(release).not.toBeNull();
    expect(acquireRepoOperation('other')).toBeNull();
    release!();
    const next = acquireRepoOperation('next');
    expect(next).not.toBeNull();
    next!();
  });
  it('rejects merge without verification or after a previous merge', () => {
    const ticket = { status: 'QUEUED', pr: null } as Parameters<typeof getMergeBlockReason>[0];
    expect(getMergeBlockReason(ticket)).toContain('open draft');
    ticket.status = 'MERGED';
    expect(getMergeBlockReason(ticket)).toContain('open draft');
  });
  it('prevents sandbox overlays from escaping the temporary directory', async () => {
    await expect(new LocalSandboxRunner().runTests({ repoFiles: {}, overlayFiles: { '../escaped.ts': 'bad' } })).rejects.toThrow('Invalid workspace path');
  });
});


describe('Merge verification gates', () => {
  function verifiedTicket() {
    return {
      status: 'PR_OPENED', pr: { status: 'DRAFT' },
      guardrails: { repro_gate_passed: true },
      reproduction: { failed_on_main: true, test_file: 'tests/pricing.repro.test.ts', test_code: 'test code' },
      patch: { repro_test_passed: true, full_suite_passed: true, typecheck_passed: true,
        security_review: 'APPROVED', sast_checks_passed: true,
        file_contents: { 'src/services/pricing.ts': 'export const total = 1;' } },
    } as unknown as Parameters<typeof getMergeBlockReason>[0];
  }
  it('accepts only a fully verified, approved draft', () => {
    expect(getMergeBlockReason(verifiedTicket())).toBeNull();
    for (const flag of ['repro_test_passed', 'full_suite_passed', 'typecheck_passed', 'sast_checks_passed'] as const) {
      const ticket = verifiedTicket();
      ticket.patch[flag] = false;
      expect(getMergeBlockReason(ticket)).not.toBeNull();
    }
    const ticket = verifiedTicket();
    ticket.patch.security_review = 'CHANGES_REQUESTED';
    expect(getMergeBlockReason(ticket)).toContain('Security review');
  });
  it('rechecks path boundaries and SAST at merge', () => {
    const ticket = verifiedTicket();
    ticket.patch.file_contents = { 'src/services/auth.ts': 'changed' };
    expect(getMergeBlockReason(ticket)).toContain('protected path');
    ticket.patch.file_contents = { 'src/services/pricing.ts': 'eval("bad")' };
    expect(getMergeBlockReason(ticket)).toContain('static security');
  });
});
