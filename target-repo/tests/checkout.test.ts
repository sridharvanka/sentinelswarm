import { describe, expect, it } from 'vitest';
import { processCheckout } from '../src/services/checkout';

describe('processCheckout', () => {
  it('completes a standard checkout with promo code', () => {
    const receipt = processCheckout({
      sessionId: 'sess_checkout_101',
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
      promo: { discountCode: 'LAUNCH20' },
      shippingTier: 'standard',
      shippingCountry: 'US',
    });

    expect(receipt.status).toBe('CONFIRMED');
    expect(receipt.pricing.appliedPromoCode).toBe('LAUNCH20');
    expect(receipt.grandTotalCents).toBeGreaterThan(0);
  });
});
