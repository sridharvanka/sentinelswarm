# ADR-002: Null Safety & Defensive Boundaries on Checkout Payloads

- **Status:** Accepted
- **Date:** 2026-02-20
- **Owners:** Checkout Platform Team

## Context
Guest checkouts, mobile clients, and digital SKUs frequently omit optional nested objects (`promo`, `customer`, `item.dimensions`). Unchecked property access or TypeScript non-null assertions (`!`, `as PromoContext`) caused production `TypeError` spikes.

## Decision
1. **No unsafe type assertions (`as T`) or non-null assertions (`!`)** on optional request fields (`order.promo`, `order.customer`, `item.dimensions`).
2. Use optional chaining (`?.`) and nullish coalescing (`??`) everywhere optional nested fields are read.
3. Digital items (`category === 'digital'`) or items without `dimensions` MUST be treated as `0` grams physical weight across ALL shipping tiers (`standard`, `express`, `overnight`), and digital-only carts MUST return `$0` shipping (`Digital Delivery`, `0` estimated days).
4. Missing `promo` or blank `discountCode` MUST resolve cleanly to `null` (no discount) without throwing, regardless of cart subtotal.
