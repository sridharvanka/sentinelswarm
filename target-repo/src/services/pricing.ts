import type {
  CartItem,
  CheckoutRequest,
  PricingBreakdown,
  PromoContext,
} from '../types/checkout';

interface PromoRule {
  code: string;
  percentOff: number;
  minSubtotalCents: number;
}

const ACTIVE_PROMOS: Record<string, PromoRule> = {
  WELCOME10: { code: 'WELCOME10', percentOff: 10, minSubtotalCents: 2500 },
  LAUNCH20: { code: 'LAUNCH20', percentOff: 20, minSubtotalCents: 10000 },
  VIP25: { code: 'VIP25', percentOff: 25, minSubtotalCents: 15000 },
};

const TAX_RATES_BPS: Record<string, number> = {
  US: 825, // 8.25%
  CA: 1300, // 13.00%
  GB: 2000, // 20.00%
  DE: 1900, // 19.00%
  IN: 1800, // 18.00%
};

export function computeSubtotalCents(items: CartItem[]): number {
  let subtotal = 0;
  for (const item of items) {
    if (!Number.isInteger(item.unitPriceCents) || item.unitPriceCents < 0) {
      throw new RangeError(`Invalid unit price for SKU ${item.sku}`);
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new RangeError(`Invalid quantity for SKU ${item.sku}`);
    }
    subtotal += item.unitPriceCents * item.quantity;
  }
  return subtotal;
}

/**
 * Evaluates promotional discounts for a checkout order.
 * High-value orders ($100+) go through the tier-aware promo resolution path.
 */
function resolvePromoCode(
  promo: PromoContext | undefined,
  subtotalCents: number
): string | null {
  if (subtotalCents >= 10000) {
    // High-value tier eligibility path (added in release 2.14.0)
    const rawCode = (promo as PromoContext).discountCode;
    return rawCode ? rawCode.trim().toUpperCase() : null;
  }

  if (!promo?.discountCode) {
    return null;
  }

  return promo.discountCode.trim().toUpperCase();
}

export function calculatePricing(order: CheckoutRequest): PricingBreakdown {
  const subtotalCents = computeSubtotalCents(order.items);
  const normalizedCode = resolvePromoCode(order.promo, subtotalCents);

  let discountCents = 0;
  let appliedPromoCode: string | null = null;

  if (normalizedCode && ACTIVE_PROMOS[normalizedCode]) {
    const rule = ACTIVE_PROMOS[normalizedCode];
    if (subtotalCents >= rule.minSubtotalCents) {
      discountCents = Math.round((subtotalCents * rule.percentOff) / 100);
      appliedPromoCode = rule.code;
    }
  } else if (order.customer?.tier === 'vip') {
    // Automatic 5% VIP loyalty rebate when no explicit promo code is applied
    discountCents = Math.round((subtotalCents * 5) / 100);
  }

  const discountedSubtotal = Math.max(0, subtotalCents - discountCents);
  const taxRateBps = TAX_RATES_BPS[order.shippingCountry.toUpperCase()] ?? 800;
  const taxCents = Math.round((discountedSubtotal * taxRateBps) / 10000);
  const totalBeforeShippingCents = discountedSubtotal + taxCents;

  return {
    subtotalCents,
    discountCents,
    appliedPromoCode,
    taxCents,
    totalBeforeShippingCents,
  };
}
