export interface CatalogProduct {
  sku: string;
  name: string;
  description: string;
  unitPriceCents: number;
  category: 'hardware' | 'apparel' | 'digital';
  stock: number;
  dimensions?: {
    weightGrams: number;
    lengthCm: number;
    widthCm: number;
    heightCm: number;
  };
}

export const STORE_CATALOG: CatalogProduct[] = [
  {
    sku: 'KEY-MECH-01',
    name: 'Tactile 75% Mechanical Keyboard',
    description: 'CNC aluminum frame, hot-swappable tactile switches, QMK/VIA firmware.',
    unitPriceCents: 14900,
    category: 'hardware',
    stock: 5,
    dimensions: { weightGrams: 920, lengthCm: 36, widthCm: 14, heightCm: 4 },
  },
  {
    sku: 'MON-4K-27',
    name: 'Studio 4K Reference Monitor 27"',
    description: 'Matte IPS panel, 99% DCI-P3, single-cable 96W USB-C power delivery.',
    unitPriceCents: 49900,
    category: 'hardware',
    stock: 3,
    dimensions: { weightGrams: 4800, lengthCm: 65, widthCm: 42, heightCm: 14 },
  },
  {
    sku: 'HUB-USBC-09',
    name: 'Thunderbolt 4 Pro Dock',
    description: '11-port anodized aluminum dock with dual 4K60 display and 2.5GbE.',
    unitPriceCents: 4900,
    category: 'hardware',
    stock: 12,
    dimensions: { weightGrams: 240, lengthCm: 12, widthCm: 6, heightCm: 2 },
  },
  {
    sku: 'HOODIE-DEV-L',
    name: 'Heavyweight Systems Hoodie',
    description: '480gsm organic brushed cotton fleece, minimalist embroidered emblem.',
    unitPriceCents: 7800,
    category: 'apparel',
    stock: 8,
    dimensions: { weightGrams: 610, lengthCm: 34, widthCm: 28, heightCm: 6 },
  },
  {
    sku: 'GIFT-DIGI-50',
    name: 'Acme Digital Gift Card ($50)',
    description: 'Instant email delivery. Digital SKU with no physical parcel dimensions.',
    unitPriceCents: 5000,
    category: 'digital',
    stock: 999,
  },
];

export interface ProductionScenarioPreset {
  id: string;
  label: string;
  badge: string;
  summary: string;
  expectedError: string;
  payload: {
    items: Array<{ sku: string; quantity: number }>;
    promoCode?: string;
    omitPromoObject?: boolean;
    shippingTier: 'standard' | 'express' | 'overnight';
    shippingCountry: string;
    isGuest: boolean;
  };
}

export const PRODUCTION_SCENARIOS: ProductionScenarioPreset[] = [
  {
    id: 'guest-high-value-no-promo',
    label: 'Guest Checkout > $100 (No Promo)',
    badge: 'pricing.ts · TypeError',
    summary:
      'High-value guest order ($149) with no coupon entered triggers undefined promo.discountCode dereference.',
    expectedError: "TypeError: Cannot read properties of undefined (reading 'discountCode')",
    payload: {
      items: [{ sku: 'KEY-MECH-01', quantity: 1 }],
      omitPromoObject: true,
      shippingTier: 'standard',
      shippingCountry: 'US',
      isGuest: true,
    },
  },
  {
    id: 'duplicate-sku-overflow',
    label: 'Split-Line Duplicate SKU Overflow',
    badge: 'inventory.ts · RangeError',
    summary:
      'Two separate cart lines of MON-4K-27 (qty 2 + qty 2 = 4 > 3 stock) bypass per-line stock checks and underflow.',
    expectedError: 'RangeError: Inventory invariant violation: stock underflow',
    payload: {
      items: [
        { sku: 'MON-4K-27', quantity: 2 },
        { sku: 'MON-4K-27', quantity: 2 },
      ],
      promoCode: 'LAUNCH20',
      shippingTier: 'standard',
      shippingCountry: 'US',
      isGuest: false,
    },
  },
  {
    id: 'digital-express-shipping',
    label: 'Digital Gift Card + Express Shipping',
    badge: 'shipping.ts · TypeError',
    summary:
      'Checkout containing a digital gift card (no physical dimensions) with Express shipping crashes weight computation.',
    expectedError: "TypeError: Cannot read properties of undefined (reading 'weightGrams')",
    payload: {
      items: [{ sku: 'GIFT-DIGI-50', quantity: 1 }],
      promoCode: 'WELCOME10',
      shippingTier: 'express',
      shippingCountry: 'US',
      isGuest: false,
    },
  },
];
