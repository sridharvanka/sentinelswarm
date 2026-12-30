# Post-Mortem PM-2026-04: High-Value Checkout Promo Dereference Incident

- **Incident ID:** INC-2026-0412
- **Severity:** SEV-2 (Checkout Conversion Impact)
- **Service:** `checkout-api`

## Root Cause
A release optimizing promo tier evaluation introduced a direct cast `(promo as PromoContext).discountCode` on a conditional branch for carts over $100. Unit tests only exercised high-value carts with a valid promo object attached, missing guest checkouts where `promo` was `undefined`.

## Lessons & Required Guardrails
1. Every checkout bug fix MUST include a minimal Vitest regression test (`tests/*.repro.test.ts`) that fails on `main` with the exact production error before any source file is modified.
2. Fixes must be minimal and localized to the affected service module — never modify existing tests or `src/services/auth.ts`.
3. Prefer explicit optional chaining (`promo?.discountCode?.trim()`) over type casts.
