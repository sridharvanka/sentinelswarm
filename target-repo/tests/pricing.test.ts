import { describe, expect, it } from 'vitest';
import { calculatePricing } from '../src/services/pricing';
import type { CheckoutRequest } from '../src/types/checkout';

describe('calculatePricing', () => {
  it('computes subtotal and tax for small guest orders without promo', () => {
    const req: CheckoutRequest = {
      sessionId: 'sess_test_001',
      items: [
        {
          sku: 'HUB-USBC-09',
          name: 'USB-C Dock',
          unitPriceCents: 4900,
          quantity: 1,
          category: 'hardware',
          dimensions: { weightGrams: 240, lengthCm: 12, widthCm: 6, heightCm: 2 },
        },
      ],
      shippingTier: 'standard',
      shippingCountry: 'US',
    };

    const result = calculatePricing(req);
    expect(result.subtotalCents).toBe(4900);
    expect(result.discountCents).toBe(0);
    expect(result.appliedPromoCode).toBeNull();
    expect(result.taxCents).toBe(404);
    expect(result.totalBeforeShippingCents).toBe(5304);
  });

  it('applies LAUNCH20 promo code on high-value orders', () => {
    const req: CheckoutRequest = {
      sessionId: 'sess_test_002',
      items: [
        {
          sku: 'KEY-MECH-01',
          name: 'Tactile Mechanical Keyboard',
          unitPriceCents: 14900,
          quantity: 1,
          category: 'hardware',
          dimensions: { weightGrams: 920, lengthCm: 36, widthCm: 14, heightCm: 4 },
        },
      ],
      promo: { discountCode: ' launch20 ' },
      shippingTier: 'standard',
      shippingCountry: 'US',
    };

    const result = calculatePricing(req);
    expect(result.subtotalCents).toBe(14900);
    expect(result.discountCents).toBe(2980);
    expect(result.appliedPromoCode).toBe('LAUNCH20');
  });
});
