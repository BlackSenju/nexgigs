// Pickup, local delivery and shipping for product listings: the shared rules
// the listing page, checkout route and seller settings use. The database
// enforces the same limits (supabase/migrations/20261203000000_shop_fulfillment.sql).
import { z } from "zod";
import { MAX_PRODUCT_QUANTITY, type PhysicalMethod } from "@/lib/shop-quote";

// 50 states and DC, matching public.nexgigs_is_us_state.
export const US_STATES = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS",
  "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC",
  "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
] as const;

export const DELIVERY_RADIUS_CHOICES = [3, 5, 10, 15, 25, 50] as const;
export const MAX_FEE_CENTS = 50_000;
export const MAX_STOCK = 100_000;

export const METHOD_LABELS: Record<PhysicalMethod, string> = {
  pickup: "Pickup",
  local_delivery: "Local delivery",
  shipping: "Shipping",
};

const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const addressSchema = z.object({
  recipientName: trimmed(100),
  line1: trimmed(200),
  line2: z.string().trim().max(200).optional().nullable(),
  city: trimmed(100),
  state: z.string().trim().toUpperCase().pipe(z.enum(US_STATES)),
  postalCode: z.string().trim().regex(/^\d{5}(-\d{4})?$/),
});
export type ShopAddress = z.infer<typeof addressSchema>;

/** The shape the order function stores. */
export function toStoredAddress(address: ShopAddress) {
  return {
    recipient_name: address.recipientName,
    line1: address.line1,
    line2: address.line2 || null,
    city: address.city,
    state: address.state,
    postal_code: address.postalCode,
  };
}

export interface ListingFulfillment {
  listing_type?: string | null;
  pickup_enabled?: boolean | null;
  local_delivery_enabled?: boolean | null;
  delivery_radius_miles?: number | null;
  delivery_fee_cents?: number | null;
  shipping_enabled?: boolean | null;
  shipping_fee_cents?: number | null;
  stock_quantity?: number | null;
}

export interface OfferedMethod {
  method: PhysicalMethod;
  feeCents: number;
  radiusMiles: number | null;
}

/**
 * The methods a product listing offers, in display order. Pickup only counts
 * once the seller has saved a pickup spot, since it can't be bought before.
 */
export function offeredMethods(item: ListingFulfillment, pickupSpotSaved = true): OfferedMethod[] {
  if (item.listing_type !== "product") return [];
  const offered: OfferedMethod[] = [];
  if (item.pickup_enabled && pickupSpotSaved) offered.push({ method: "pickup", feeCents: 0, radiusMiles: null });
  if (item.local_delivery_enabled && item.delivery_radius_miles) {
    offered.push({ method: "local_delivery", feeCents: item.delivery_fee_cents ?? 0, radiusMiles: item.delivery_radius_miles });
  }
  if (item.shipping_enabled) offered.push({ method: "shipping", feeCents: item.shipping_fee_cents ?? 0, radiusMiles: null });
  return offered;
}

/** How many a buyer may pick: up to 10, and never more than is in stock. */
export function maxQuantity(item: ListingFulfillment): number {
  if (item.stock_quantity === null || item.stock_quantity === undefined) return MAX_PRODUCT_QUANTITY;
  return Math.max(0, Math.min(MAX_PRODUCT_QUANTITY, item.stock_quantity));
}

/** What the order function's error codes mean for the buyer. */
export const CHECKOUT_ERRORS: Record<string, { status: 400 | 404 | 409; message: string }> = {
  listing_unavailable: { status: 404, message: "This listing is no longer available" },
  method_unavailable: { status: 409, message: "The seller doesn't offer that option for this listing" },
  invalid_quantity: { status: 400, message: `Choose a quantity from 1 to ${MAX_PRODUCT_QUANTITY}` },
  out_of_stock: { status: 409, message: "There isn't enough stock left for that quantity" },
  size_required: { status: 400, message: "Choose a size" },
  size_unavailable: { status: 409, message: "That size isn't available any more. Refresh the page to see the sizes." },
  address_required: { status: 400, message: "Enter the address it should go to" },
  invalid_address: { status: 400, message: "Check the address. Delivery and shipping are for US addresses only." },
  pickup_spot_missing: { status: 409, message: "The seller hasn't set up a pickup spot yet. Message them, or choose another option." },
  delivery_area_unknown: { status: 409, message: "We couldn't place that address, so delivery can't be confirmed. Try pickup or shipping." },
  outside_delivery_area: { status: 409, message: "That address is outside the seller's delivery area" },
};

const centsField = z.coerce.number().int().min(0).max(MAX_FEE_CENTS);

/** A seller's fulfillment settings for one product listing. */
export const fulfillmentSettingsSchema = z.object({
  pickupEnabled: z.boolean(),
  localDeliveryEnabled: z.boolean(),
  deliveryRadiusMiles: z.coerce.number().int().min(1).max(50).nullable(),
  deliveryFeeCents: centsField,
  shippingEnabled: z.boolean(),
  shippingFeeCents: centsField,
  // Null: stock isn't tracked (made to order).
  stockQuantity: z.coerce.number().int().min(0).max(MAX_STOCK).nullable(),
}).refine((s) => !s.localDeliveryEnabled || s.deliveryRadiusMiles !== null, {
  message: "Choose how far you deliver", path: ["deliveryRadiusMiles"],
}).refine((s) => s.pickupEnabled || s.localDeliveryEnabled || s.shippingEnabled, {
  message: "Turn on at least one way for buyers to get this item", path: ["pickupEnabled"],
});
export type FulfillmentSettings = z.infer<typeof fulfillmentSettingsSchema>;

export function toListingColumns(s: FulfillmentSettings) {
  return {
    pickup_enabled: s.pickupEnabled,
    local_delivery_enabled: s.localDeliveryEnabled,
    delivery_radius_miles: s.localDeliveryEnabled ? s.deliveryRadiusMiles : null,
    delivery_fee_cents: s.localDeliveryEnabled ? s.deliveryFeeCents : 0,
    shipping_enabled: s.shippingEnabled,
    shipping_fee_cents: s.shippingEnabled ? s.shippingFeeCents : 0,
    stock_quantity: s.stockQuantity,
  };
}

/** The seller's private pickup spot. */
export const pickupSpotSchema = z.object({
  line1: trimmed(200),
  line2: z.string().trim().max(200).optional().nullable(),
  city: trimmed(100),
  state: z.string().trim().toUpperCase().pipe(z.enum(US_STATES)),
  postalCode: z.string().trim().regex(/^\d{5}(-\d{4})?$/),
  instructions: z.string().trim().max(500).optional().nullable(),
});
export type PickupSpot = z.infer<typeof pickupSpotSchema>;

/** What to fix, per pickup spot field. */
export const PICKUP_SPOT_MESSAGES: Record<keyof PickupSpot, string> = {
  line1: "Enter the street address",
  line2: "Keep the unit under 200 characters",
  city: "Enter the city",
  state: "Choose a US state",
  postalCode: "Enter a 5-digit ZIP code",
  instructions: "Keep the instructions under 500 characters",
};
