import { describe, expect, it } from 'vitest';
import { reserveInventory } from '../src/services/inventory';
import { InsufficientInventoryError } from '../src/types/checkout';

describe('reserveInventory', () => {
  it('reserves single-line SKUs when stock is sufficient', () => {
    const res = reserveInventory(
      [
        {
          sku: 'KEY-MECH-01',
          name: 'Tactile Mechanical Keyboard',
          unitPriceCents: 14900,
          quantity: 2,
          category: 'hardware',
        },
      ],
      { 'KEY-MECH-01': 5 }
    );

    expect(res.allocated).toHaveLength(1);
    expect(res.allocated[0].remainingStock).toBe(3);
  });

  it('throws InsufficientInventoryError when a single line exceeds stock', () => {
    expect(() =>
      reserveInventory(
        [
          {
            sku: 'MON-4K-27',
            name: 'Studio 4K Monitor',
            unitPriceCents: 49900,
            quantity: 4,
            category: 'hardware',
          },
        ],
        { 'MON-4K-27': 3 }
      )
    ).toThrow(InsufficientInventoryError);
  });
});
