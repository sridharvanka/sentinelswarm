import { localLabUnavailable } from '@/lib/public-demo';
import { getSandboxNetworkPolicy } from '@/lib/sandbox';
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { metric } from '@vercel/functions';
import { saveTicketState } from '@/lib/db/store';
import { executeLiveCheckout, getHeadCommitShort } from '@/lib/repo/git';
import { STORE_CATALOG } from '@/lib/store/catalog';
import type { SwarmTicketState } from '@/lib/swarm/types';

interface IncomingCartLine {
  sku: string;
  quantity: number;
}

interface CheckoutApiBody {
  items: IncomingCartLine[];
  promoCode?: string;
  omitPromoObject?: boolean;
  shippingTier?: 'standard' | 'express' | 'overnight';
  shippingCountry?: string;
  isGuest?: boolean;
  customerEmail?: string;
}

function parseFrameFromStack(stack: string): { file: string; line: number | null } {
  const match = stack.match(/(src\/[a-zA-Z0-9/_-]+\.ts):(\d+)/);
  if (match) {
    return { file: match[1], line: Number(match[2]) };
  }
  return { file: 'src/services/checkout.ts', line: null };
}

export async function POST(request: Request) {
  const unavailable = localLabUnavailable();
  if (unavailable) return unavailable;
  const start = Date.now();
  try {
    const body = (await request.json()) as CheckoutApiBody;
    if (!Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'Cart must contain at least one item.' },
        { status: 400 }
      );
    }

    const hydratedItems = body.items.map((line) => {
      const product = STORE_CATALOG.find((p) => p.sku === line.sku);
      if (!product) {
        throw new Error(`Unknown SKU: ${line.sku}`);
      }
      return {
        sku: product.sku,
        name: product.name,
        unitPriceCents: product.unitPriceCents,
        quantity: line.quantity,
        category: product.category,
        ...(product.dimensions ? { dimensions: product.dimensions } : {}),
      };
    });

    const checkoutPayload: Record<string, unknown> = {
      sessionId: `sess_${crypto.randomBytes(4).toString('hex')}`,
      items: hydratedItems,
      shippingTier: body.shippingTier ?? 'standard',
      shippingCountry: body.shippingCountry ?? 'US',
      ...(body.isGuest
        ? {}
        : {
            customer: {
              id: 'cust_demo_01',
              email: body.customerEmail || 'sridhar@sridharvanka.me',
              tier: 'member',
              isGuest: false,
            },
            authToken: 'tok_live_demo_session',
          }),
      ...(!body.omitPromoObject && body.promoCode?.trim()
        ? { promo: { discountCode: body.promoCode.trim() } }
        : {}),
    };

    try {
      const receipt = await executeLiveCheckout(checkoutPayload);
      metric('checkout.latency_ms', Date.now() - start, { outcome: 'success' });
      return NextResponse.json({ ok: true, receipt });
    } catch (err) {
      const errorObj = err instanceof Error ? err : new Error(String(err));

      // Expected domain business error (e.g. InsufficientInventoryError after fix) is NOT a crash
      if (errorObj.name === 'InsufficientInventoryError') {
        metric('checkout.latency_ms', Date.now() - start, { outcome: 'out_of_stock' });
        return NextResponse.json(
          {
            ok: false,
            handledDomainError: true,
            errorName: errorObj.name,
            error: errorObj.message,
          },
          { status: 409 }
        );
      }

      // Unhandled production exception → Capture real Sentry-compatible incident ticket!
      const stack = errorObj.stack || `${errorObj.name}: ${errorObj.message}`;
      const frame = parseFrameFromStack(stack);
      const headCommit = await getHeadCommitShort();
      const issueId = `SENTRY-${crypto.randomUUID()}`;
      const now = new Date().toISOString();

      const ticket: SwarmTicketState = {
        issue_id: issueId,
        created_at: now,
        updated_at: now,
        status: 'QUEUED',
        crash_context: {
          service: 'checkout-api',
          error: `${errorObj.name}: ${errorObj.message}`,
          error_name: errorObj.name,
          file: frame.file,
          line: frame.line,
          suspected_commit: headCommit,
          stack_trace: stack,
          request_payload: checkoutPayload,
          affected_session_rate: '1.8% of checkout sessions',
        },
        explorer_findings: null,
        reproduction: {
          test_file: null,
          test_code: null,
          failed_on_main: false,
          failure_output: null,
          sandbox_driver: null,
          duration_ms: null,
        },
        patch: {
          files_modified: [],
          file_contents: {},
          diff: '',
          repro_test_passed: false,
          full_suite_passed: false,
          typecheck_passed: false,
          test_output: null,
          security_review: 'PENDING',
          review_summary: null,
          review_findings: [],
          sast_checks_passed: false,
        },
        pr: null,
        guardrails: {
          patch_attempts: 0,
          max_patch_attempts: 3,
          tokens_used: 0,
          token_budget: 80000,
          repro_gate_passed: false,
          blocked_edits: [],
          sandbox_network_policy: getSandboxNetworkPolicy(),
          escalation_reason: null,
        },
        events: [
          {
            id: crypto.randomUUID(),
            timestamp: now,
            agent: 'system',
            type: 'error',
            title: `Production crash captured (${issueId})`,
            detail: `${errorObj.name}: ${errorObj.message} at ${frame.file}${frame.line ? `:${frame.line}` : ''}`,
          },
        ],
      };

      await saveTicketState(ticket);
      metric('checkout.latency_ms', Date.now() - start, { outcome: 'unhandled_crash' });

      return NextResponse.json(
        {
          ok: false,
          handledDomainError: false,
          errorName: errorObj.name,
          error: errorObj.message,
          stack,
          ticket,
        },
        { status: 500 }
      );
    }
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Bad request' },
      { status: 400 }
    );
  }
}
