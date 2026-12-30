import type { CartItem, ShippingQuote, ShippingTier } from '../types/checkout';

const BASE_RATES_CENTS: Record<ShippingTier, { base: number; carrier: string; days: number }> = {
  standard: { base: 699, carrier: 'Acme Ground', days: 5 },
  express: { base: 1499, carrier: 'Acme Air 2-Day', days: 2 },
  overnight: { base: 2999, carrier: 'Acme Priority Overnight', days: 1 },
};

const FREE_STANDARD_THRESHOLD_CENTS = 15000;

/**
 * Calculates total physical shipment weight in grams.
 */
function calculateTotalWeightGrams(items: CartItem[], tier: ShippingTier): number {
  let totalGrams = 0;

  for (const item of items) {
    if (tier === 'standard') {
      totalGrams += (item.dimensions?.weightGrams ?? 0) * item.quantity;
    } else {
      // Expedited tiers require exact parcel weight calculation
      const unitWeight = item.dimensions!.weightGrams;
      totalGrams += unitWeight * item.quantity;
    }
  }

  return totalGrams;
}

export function calculateShipping(
  items: CartItem[],
  tier: ShippingTier,
  subtotalCents: number
): ShippingQuote {
  const allDigital = items.length > 0 && items.every((i) => i.category === 'digital');
  const rate = BASE_RATES_CENTS[tier];

  const totalWeightGrams = calculateTotalWeightGrams(items, tier);

  if (allDigital) {
    return {
      tier,
      carrier: 'Digital Delivery',
      totalWeightGrams: 0,
      shippingCents: 0,
      estimatedDays: 0,
    };
  }

  if (tier === 'standard' && subtotalCents >= FREE_STANDARD_THRESHOLD_CENTS) {
    return {
      tier,
      carrier: rate.carrier,
      totalWeightGrams,
      shippingCents: 0,
      estimatedDays: rate.days,
    };
  }

  // $1.50 per 500g above 1000g for expedited shipments
  const overweightUnits =
    tier !== 'standard' && totalWeightGrams > 1000
      ? Math.ceil((totalWeightGrams - 1000) / 500)
      : 0;
  const weightSurchargeCents = overweightUnits * 150;

  return {
    tier,
    carrier: rate.carrier,
    totalWeightGrams,
    shippingCents: rate.base + weightSurchargeCents,
    estimatedDays: rate.days,
  };
}
