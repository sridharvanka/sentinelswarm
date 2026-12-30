# ADR-003: Inventory Allocation & Duplicate SKU Aggregation

- **Status:** Accepted
- **Date:** 2026-03-11
- **Owners:** Fulfillment & Inventory Team

## Context
Cart payloads may contain multiple line items referencing the same SKU (e.g., separate gift-wrapped and standard lines, or split promotional bundles). Checking each line independently against warehouse stock permits over-allocation.

## Decision
1. `reserveInventory` MUST aggregate requested quantities per SKU across all cart line items BEFORE validating against warehouse availability.
2. If total requested quantity for any SKU exceeds available stock (or any quantity is `<= 0`), throw `InsufficientInventoryError(sku, totalRequested, available)` — NEVER allow stock to underflow or throw an unhandled `RangeError`.
3. Warehouse stock state must never be mutated partially when an order fails validation.
