export type ShippingTier = 'standard' | 'express' | 'overnight';

export interface ItemDimensions {
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}

export interface CartItem {
  sku: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
  category: 'hardware' | 'apparel' | 'digital';
  /** Digital items (gift cards, licenses) omit physical dimensions. */
  dimensions?: ItemDimensions;
}

export interface PromoContext {
  discountCode?: string;
  campaignId?: string;
}

export interface CustomerContext {
  id: string;
  email: string;
  tier: 'guest' | 'member' | 'vip';
  isGuest: boolean;
}

export interface CheckoutRequest {
  sessionId: string;
  items: CartItem[];
  customer?: CustomerContext;
  /** Optional promotional payload — omitted when customer does not enter a coupon. */
  promo?: PromoContext;
  shippingTier: ShippingTier;
  shippingCountry: string;
  authToken?: string;
}

export interface PricingBreakdown {
  subtotalCents: number;
  discountCents: number;
  appliedPromoCode: string | null;
  taxCents: number;
  totalBeforeShippingCents: number;
}

export interface ShippingQuote {
  tier: ShippingTier;
  carrier: string;
  totalWeightGrams: number;
  shippingCents: number;
  estimatedDays: number;
}

export interface InventoryReservation {
  reservationId: string;
  allocated: Array<{ sku: string; quantity: number; remainingStock: number }>;
}

export interface CheckoutReceipt {
  orderId: string;
  status: 'CONFIRMED';
  pricing: PricingBreakdown;
  shipping: ShippingQuote;
  inventory: InventoryReservation;
  grandTotalCents: number;
  createdAt: string;
}

export class InsufficientInventoryError extends Error {
  public readonly sku: string;
  public readonly requested: number;
  public readonly available: number;

  constructor(sku: string, requested: number, available: number) {
    super(
      `Insufficient stock for SKU ${sku}: requested ${requested}, available ${available}`
    );
    this.name = 'InsufficientInventoryError';
    this.sku = sku;
    this.requested = requested;
    this.available = available;
  }
}
