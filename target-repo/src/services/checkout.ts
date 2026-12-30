import { verifyCheckoutSession } from './auth';
import { reserveInventory, DEFAULT_WAREHOUSE_STOCK } from './inventory';
import { calculatePricing } from './pricing';
import { calculateShipping } from './shipping';
import type { CheckoutReceipt, CheckoutRequest } from '../types/checkout';

export function processCheckout(
  request: CheckoutRequest,
  warehouseStock: Record<string, number> = DEFAULT_WAREHOUSE_STOCK
): CheckoutReceipt {
  if (!request.items || request.items.length === 0) {
    throw new Error('Checkout cart cannot be empty');
  }

  verifyCheckoutSession(request.sessionId, request.authToken);

  const pricing = calculatePricing(request);
  const inventory = reserveInventory(request.items, warehouseStock);
  const shipping = calculateShipping(
    request.items,
    request.shippingTier,
    pricing.subtotalCents
  );

  const grandTotalCents = pricing.totalBeforeShippingCents + shipping.shippingCents;

  return {
    orderId: `ORD-${Date.now().toString(36).toUpperCase()}`,
    status: 'CONFIRMED',
    pricing,
    shipping,
    inventory,
    grandTotalCents,
    createdAt: new Date().toISOString(),
  };
}
