# ADR-001: Monetary Precision & Integer Cent Arithmetic

- **Status:** Accepted
- **Date:** 2026-01-15
- **Owners:** Checkout Platform Team

## Context
Floating-point dollar calculations caused $0.01 rounding drift across promo codes and multi-region tax jurisdictions.

## Decision
1. All currency amounts (`unitPriceCents`, `subtotalCents`, `discountCents`, `taxCents`, `shippingCents`, `grandTotalCents`) MUST be represented and computed as integer cents.
2. Tax rates MUST be expressed in basis points (BPS) and rounded with `Math.round(...)`.
3. Never introduce floating-point dollar values or `parseFloat` into `src/services/pricing.ts` or `src/services/shipping.ts`.
