'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bug,
  CheckCircle2,
  Loader2,
  Package,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  PRODUCTION_SCENARIOS,
  STORE_CATALOG,
  type ProductionScenarioPreset,
} from '@/lib/store/catalog';
import type { SwarmTicketState } from '@/lib/swarm/types';

interface CartLine {
  id: string;
  sku: string;
  quantity: number;
}

interface LiveStorefrontProps {
  onIncidentCaptured: (ticket: SwarmTicketState, autoLaunch: boolean) => void;
  aiGatewayReady: boolean;
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export function LiveStorefront({ onIncidentCaptured, aiGatewayReady }: LiveStorefrontProps) {
  const [cart, setCart] = useState<CartLine[]>([
    { id: 'init-1', sku: 'KEY-MECH-01', quantity: 1 },
  ]);
  const [promoCode, setPromoCode] = useState('');
  const [omitPromoObject, setOmitPromoObject] = useState(true);
  const [shippingTier, setShippingTier] = useState<'standard' | 'express' | 'overnight'>('standard');
  const [shippingCountry, setShippingCountry] = useState('US');
  const [isGuest, setIsGuest] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [lastResult, setLastResult] = useState<
    | null
    | { type: 'success'; receipt: Record<string, unknown> }
    | { type: 'domain_error'; error: string }
    | { type: 'crash'; error: string; stack: string; ticket: SwarmTicketState }
  >(null);

  const addProduct = (sku: string) => {
    setCart((prev) => [...prev, { id: `${sku}-${Date.now()}-${Math.random()}`, sku, quantity: 1 }]);
  };

  const updateQty = (id: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => (line.id === id ? { ...line, quantity: line.quantity + delta } : line))
        .filter((line) => line.quantity > 0)
    );
  };

  const removeLine = (id: string) => {
    setCart((prev) => prev.filter((line) => line.id !== id));
  };

  const loadScenario = (preset: ProductionScenarioPreset) => {
    setCart(
      preset.payload.items.map((item, i) => ({
        id: `preset-${preset.id}-${i}`,
        sku: item.sku,
        quantity: item.quantity,
      }))
    );
    setPromoCode(preset.payload.promoCode ?? '');
    setOmitPromoObject(Boolean(preset.payload.omitPromoObject));
    setShippingTier(preset.payload.shippingTier);
    setShippingCountry(preset.payload.shippingCountry);
    setIsGuest(preset.payload.isGuest);
    setLastResult(null);
  };

  const subtotalCents = cart.reduce((sum, line) => {
    const product = STORE_CATALOG.find((p) => p.sku === line.sku);
    return sum + (product ? product.unitPriceCents * line.quantity : 0);
  }, 0);

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    setSubmitting(true);
    setLastResult(null);

    try {
      const res = await fetch('/api/store/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cart.map((c) => ({ sku: c.sku, quantity: c.quantity })),
          promoCode: promoCode.trim() || undefined,
          omitPromoObject: !promoCode.trim() && omitPromoObject,
          shippingTier,
          shippingCountry,
          isGuest,
        }),
      });

      const data = await res.json();

      if (res.ok && data.ok) {
        setLastResult({ type: 'success', receipt: data.receipt });
      } else if (data.handledDomainError) {
        setLastResult({ type: 'domain_error', error: data.error });
      } else if (data.ticket) {
        setLastResult({
          type: 'crash',
          error: `${data.errorName}: ${data.error}`,
          stack: data.stack,
          ticket: data.ticket,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Real Production Bug Scenarios Banner */}
      <div className="rounded-xl border border-slate-800 bg-[#0b0f17] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Bug className="h-4 w-4 text-rose-400" />
              <h2 className="text-sm font-semibold text-slate-100">
                Real Target Application — Acme Commerce (`target-repo/src/services/checkout.ts`)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Every checkout below executes the real TypeScript backend in `target-repo`. Shop normally or load one of the 3 real production edge cases to fire a live unhandled exception into the swarm. After merging a Swarm PR, re-run the same scenario to verify it succeeds!
            </p>
          </div>
          <span className="rounded-full border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-1 font-mono text-[11px] text-emerald-300">
            Live Runtime · Not Mocked
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {PRODUCTION_SCENARIOS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => loadScenario(preset)}
              className="group flex flex-col justify-between rounded-lg border border-slate-800 bg-[#0f1520] p-3.5 text-left transition hover:border-rose-500/50 hover:bg-[#131b29]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-rose-400">
                    {preset.badge}
                  </span>
                  <Zap className="h-3.5 w-3.5 text-slate-600 transition group-hover:text-rose-400" />
                </div>
                <p className="mt-1.5 text-xs font-semibold text-slate-100">{preset.label}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{preset.summary}</p>
              </div>
              <div className="mt-3 flex items-center gap-1 font-mono text-[10px] text-cyan-400">
                <span>Load into Cart</span>
                <ArrowRight className="h-3 w-3" />
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Main Storefront + Live Cart Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Product Catalog */}
        <div className="space-y-3 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
              <Package className="h-4 w-4 text-cyan-400" />
              Storefront Catalog
            </h3>
            <span className="font-mono text-[11px] text-slate-500">
              Promo codes: WELCOME10 · LAUNCH20 ($100+) · VIP25 ($150+)
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {STORE_CATALOG.map((product) => (
              <div
                key={product.sku}
                className="flex flex-col justify-between rounded-xl border border-slate-800/90 bg-[#0d1117] p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] text-slate-500">{product.sku}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                        product.category === 'digital'
                          ? 'bg-violet-950/60 text-violet-300'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {product.category}
                    </span>
                  </div>
                  <h4 className="mt-1.5 text-sm font-semibold text-slate-100">{product.name}</h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">
                    {product.description}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-800/80 pt-3">
                  <div>
                    <div className="font-mono text-sm font-semibold text-slate-100">
                      {formatCents(product.unitPriceCents)}
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      Warehouse stock: {product.stock}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => addProduct(product.sku)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-medium text-slate-100 transition hover:border-cyan-500/60 hover:bg-cyan-950/40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Line
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Interactive Checkout Panel */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-slate-800/90 bg-[#0d1117] p-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <ShoppingBag className="h-4 w-4 text-emerald-400" />
                Live Checkout Payload
              </h3>
              <span className="font-mono text-xs text-slate-400">
                Subtotal: {formatCents(subtotalCents)}
              </span>
            </div>

            {/* Cart lines */}
            <div className="mt-4 space-y-2">
              {cart.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-800 py-6 text-center text-xs text-slate-500">
                  Cart is empty — add items or pick a scenario above.
                </p>
              ) : (
                cart.map((line) => {
                  const product = STORE_CATALOG.find((p) => p.sku === line.sku);
                  return (
                    <div
                      key={line.id}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#090d14] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-slate-200">
                          {product?.name ?? line.sku}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500">
                          {line.sku} · {formatCents((product?.unitPriceCents ?? 0) * line.quantity)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateQty(line.id, -1)}
                          className="h-6 w-6 rounded border border-slate-700 text-xs text-slate-300 hover:bg-slate-800"
                        >
                          -
                        </button>
                        <span className="w-5 text-center font-mono text-xs">{line.quantity}</span>
                        <button
                          type="button"
                          onClick={() => updateQty(line.id, 1)}
                          className="h-6 w-6 rounded border border-slate-700 text-xs text-slate-300 hover:bg-slate-800"
                        >
                          +
                        </button>
                        <button
                          type="button"
                          onClick={() => removeLine(line.id)}
                          className="ml-1 text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Checkout options */}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-400">
                  Promo Code (optional)
                </label>
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                  placeholder="Leave blank for none"
                  className="mt-1 w-full rounded-lg border border-slate-800 bg-[#07090d] px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400">
                  Shipping Tier
                </label>
                <select
                  value={shippingTier}
                  onChange={(e) =>
                    setShippingTier(e.target.value as 'standard' | 'express' | 'overnight')
                  }
                  className="mt-1 w-full rounded-lg border border-slate-800 bg-[#07090d] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="standard">standard</option>
                  <option value="express">express</option>
                  <option value="overnight">overnight</option>
                </select>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={isGuest}
                  onChange={(e) => setIsGuest(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-900 text-cyan-500"
                />
                Guest Checkout (no customer account)
              </label>

              <select
                value={shippingCountry}
                onChange={(e) => setShippingCountry(e.target.value)}
                className="rounded border border-slate-800 bg-[#07090d] px-2 py-1 font-mono text-[11px] text-slate-300"
              >
                <option value="US">US (8.25% tax)</option>
                <option value="CA">CA (13% tax)</option>
                <option value="GB">GB (20% tax)</option>
                <option value="IN">IN (18% tax)</option>
              </select>
            </div>

            <button
              type="button"
              disabled={submitting || cart.length === 0}
              onClick={handleCheckout}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Executing `POST /api/store/checkout`...
                </>
              ) : (
                <>
                  Place Order (`POST /api/store/checkout`)
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>

          {/* Live Execution Response Card */}
          {lastResult?.type === 'success' && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-4">
              <div className="flex items-center gap-2 text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                <span className="text-xs font-semibold">
                  200 OK · Order Confirmed by Live Checkout Service!
                </span>
              </div>
              <pre className="mt-2.5 max-h-52 overflow-auto rounded-lg bg-[#07090d] p-3 font-mono text-[11px] text-emerald-200/90">
                {JSON.stringify(lastResult.receipt, null, 2)}
              </pre>
            </div>
          )}

          {lastResult?.type === 'domain_error' && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-4">
              <div className="flex items-center gap-2 text-amber-300">
                <AlertTriangle className="h-4 w-4" />
                <span className="text-xs font-semibold">
                  409 Conflict · Handled Domain Error (Not a Crash!)
                </span>
              </div>
              <p className="mt-1.5 font-mono text-xs text-amber-200">{lastResult.error}</p>
              <p className="mt-1 text-[11px] text-slate-400">
                The checkout service cleanly caught insufficient inventory without stock underflow or an unhandled crash.
              </p>
            </div>
          )}

          {lastResult?.type === 'crash' && (
            <div className="rounded-xl border border-rose-500/50 bg-rose-950/25 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-rose-300">
                  <AlertTriangle className="h-4 w-4" />
                  <span className="text-xs font-semibold">
                    500 Unhandled Exception Captured · {lastResult.ticket.issue_id}
                  </span>
                </div>
                <span className="rounded bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] text-rose-200">
                  {lastResult.ticket.crash_context.file}
                  {lastResult.ticket.crash_context.line
                    ? `:${lastResult.ticket.crash_context.line}`
                    : ''}
                </span>
              </div>

              <pre className="mt-2.5 max-h-40 overflow-auto rounded-lg bg-[#07090d] p-3 font-mono text-[11px] text-rose-200">
                {lastResult.stack}
              </pre>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onIncidentCaptured(lastResult.ticket, true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-400"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {aiGatewayReady
                    ? 'Dispatch 5-Agent Swarm Now'
                    : 'Open in Mission Control (Configure Key)'}
                </button>
                <button
                  type="button"
                  onClick={() => onIncidentCaptured(lastResult.ticket, false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  Inspect Ticket First
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
