import { describe, expect, it } from 'vitest';
import { calculateShipping } from '../src/services/shipping';

describe('calculateShipping', () => {
  it('grants free standard shipping over $150', () => {
    const quote = calculateShipping(
      [
        {
          sku: 'MON-4K-27',
          name: 'Studio 4K Monitor',
          unitPriceCents: 49900,
          quantity: 1,
          category: 'hardware',
          dimensions: { weightGrams: 4800, lengthCm: 65, widthCm: 42, heightCm: 14 },
        },
      ],
      'standard',
      49900
    );

    expect(quote.shippingCents).toBe(0);
    expect(quote.totalWeightGrams).toBe(4800);
  });

  it('calculates express shipping with overweight surcharge for physical hardware', () => {
    const quote = calculateShipping(
      [
        {
          sku: 'KEY-MECH-01',
          name: 'Tactile Mechanical Keyboard',
          unitPriceCents: 14900,
          quantity: 2,
          category: 'hardware',
          dimensions: { weightGrams: 900, lengthCm: 36, widthCm: 14, heightCm: 4 },
        },
      ],
      'express',
      29800
    );

    // 1800g -> 800g over 1000g -> ceil(800/500) = 2 units * 150 = 300 cents surcharge
    expect(quote.totalWeightGrams).toBe(1800);
    expect(quote.shippingCents).toBe(1499 + 300);
  });
});
