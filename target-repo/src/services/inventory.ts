import {
  InsufficientInventoryError,
  type CartItem,
  type InventoryReservation,
} from '../types/checkout';

export const DEFAULT_WAREHOUSE_STOCK: Record<string, number> = {
  'KEY-MECH-01': 5,
  'MON-4K-27': 3,
  'HUB-USBC-09': 12,
  'HOODIE-DEV-L': 8,
  'GIFT-DIGI-50': 999,
};

/**
 * Reserves inventory for all line items in a checkout cart.
 */
export function reserveInventory(
  items: CartItem[],
  warehouseStock: Record<string, number> = DEFAULT_WAREHOUSE_STOCK
): InventoryReservation {
  const workingStock: Record<string, number> = { ...warehouseStock };

  // Pre-check each line item against available warehouse stock
  for (const item of items) {
    const available = workingStock[item.sku] ?? 0;
    if (item.quantity <= 0) {
      throw new InsufficientInventoryError(item.sku, item.quantity, available);
    }
    if (item.quantity > available) {
      throw new InsufficientInventoryError(item.sku, item.quantity, available);
    }
  }

  const allocated: Array<{ sku: string; quantity: number; remainingStock: number }> = [];

  for (const item of items) {
    const current = workingStock[item.sku] ?? 0;
    const nextStock = current - item.quantity;
    if (nextStock < 0) {
      throw new RangeError(
        `Inventory invariant violation: stock underflow for SKU ${item.sku} (remaining=${nextStock})`
      );
    }
    workingStock[item.sku] = nextStock;
    allocated.push({
      sku: item.sku,
      quantity: item.quantity,
      remainingStock: nextStock,
    });
  }

  return {
    reservationId: `RES-${Date.now().toString(36).toUpperCase()}`,
    allocated,
  };
}
