"use server";

import { createClient } from "@/lib/supabase/server";
import { moderateShopItem } from "@/lib/moderation";
import { logAuditEvent } from "@/lib/audit";
import { notifyDiscord } from "@/lib/discord";
import { sanitizeOrSearch, clampLimit } from "@/lib/postgrest";
import { dollarsToCents } from "@/lib/shop-quote";
import { fulfillmentSettingsSchema, toListingColumns } from "@/lib/shop-fulfillment";
import { parseFeeBps } from "@/lib/fees";
import { newListingWeeklyPrice } from "@/lib/plan-prices";
import { safeError } from "@/lib/safe-error";

export type ListingType = "product" | "digital" | "service" | "experience" | "subscription";

/**
 * The NexGigs fee shop checkout charges, in basis points (1000 = 10%), read
 * from the same setting the checkout route uses. Null when it can't be read,
 * so sellers are shown no figure rather than a wrong one.
 */
export async function getShopFeeBps(): Promise<number | null> {
  return parseFeeBps(process.env.SHOP_MARKETPLACE_FEE_BPS);
}

export async function createShopListing(input: {
  title: string;
  description: string;
  category: string;
  subcategory?: string;
  listingType: ListingType;
  price: number;
  priceBasic?: number;
  priceStandard?: number;
  pricePremium?: number;
  basicDescription?: string;
  standardDescription?: string;
  premiumDescription?: string;
  // Physical product fields
  condition?: string;
  shippingType?: string;
  shippingPrice?: number;
  meetupEnabled?: boolean;
  meetupLocation?: string;
  localDeliveryEnabled?: boolean;
  deliveryRadiusMiles?: number;
  /** Dollars, as typed. */
  deliveryFee?: string;
  /** Null: stock isn't tracked. */
  stockQuantity?: number | null;
  // Service fields
  sessionDuration?: number;
  sessionFormat?: string;
  groupMaxSize?: number;
  recurringInterval?: string;
  /** Dollars. Only for a plan billed monthly, without packages. */
  weeklyPrice?: number;
  subjects?: string[];
  certifications?: string[];
  equipmentProvided?: boolean;
  locationType?: string;
  availability?: Record<string, string[]>;
  // Policy
  refundPolicy?: string;
  customRefundText?: string;
  // Images
  imageUrls?: string[];
}) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  // SECURITY: Check tier for Pro+ features (bundles, package tiers)
  const { data: sub } = await supabase
    .from("nexgigs_subscriptions")
    .select("tier")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .single();
  const tier = sub?.tier ?? "free";
  const isPro = ["pro", "elite", "business_starter", "business_growth", "enterprise"].includes(tier);

  // Strip Pro-only fields from free user input
  const sanitizedInput = isPro ? input : {
    ...input,
    priceBasic: undefined,
    priceStandard: undefined,
    pricePremium: undefined,
    basicDescription: undefined,
    standardDescription: undefined,
    premiumDescription: undefined,
  };

  const weeklyPrice = newListingWeeklyPrice({
    weeklyPrice: input.weeklyPrice,
    recurringInterval: input.recurringInterval,
    hasPackages: Boolean(sanitizedInput.priceBasic || sanitizedInput.priceStandard || sanitizedInput.pricePremium),
  });
  if (weeklyPrice === undefined) {
    return { error: "Check the weekly price: $1 to $10,000, on a plan billed monthly without packages." };
  }

  // Content moderation
  const modResult = moderateShopItem({
    title: input.title,
    description: input.description,
    price: input.price,
  });

  if (modResult.blocked) {
    return { error: modResult.blockReason ?? "This listing contains prohibited content." };
  }

  // Products store explicit pickup, delivery, shipping and stock settings;
  // the database keeps shipping_type and friends in step with them.
  let fulfillment = {};
  if (input.listingType === "product") {
    const shippingType = input.shippingType ?? "none";
    const ships = ["shipping", "both"].includes(shippingType);
    // A fee only matters for a method that is turned on.
    const settings = fulfillmentSettingsSchema.safeParse({
      pickupEnabled: ["none", "meetup", "both"].includes(shippingType) || Boolean(input.meetupEnabled),
      localDeliveryEnabled: Boolean(input.localDeliveryEnabled),
      deliveryRadiusMiles: input.localDeliveryEnabled ? input.deliveryRadiusMiles ?? null : null,
      deliveryFeeCents: input.localDeliveryEnabled ? dollarsToCents(input.deliveryFee || "0") ?? -1 : 0,
      shippingEnabled: ships,
      shippingFeeCents: ships ? dollarsToCents(input.shippingPrice ?? 0) ?? -1 : 0,
      stockQuantity: input.stockQuantity ?? null,
    });
    if (!settings.success) {
      return { error: "Check the delivery, shipping and quantity details: fees up to $500, delivery up to 50 miles." };
    }
    fulfillment = toListingColumns(settings.data);
  }

  const { data: item, error } = await supabase
    .from("nexgigs_shop_items")
    .insert({
      seller_id: user.id,
      title: input.title,
      description: input.description,
      category: input.category,
      subcategory: input.subcategory,
      listing_type: input.listingType,
      item_type: input.listingType === "product" ? "physical" : "digital",
      price: input.price,
      price_basic: sanitizedInput.priceBasic,
      price_standard: sanitizedInput.priceStandard,
      price_premium: sanitizedInput.pricePremium,
      basic_description: sanitizedInput.basicDescription,
      standard_description: sanitizedInput.standardDescription,
      premium_description: sanitizedInput.premiumDescription,
      condition: input.condition ?? "new",
      shipping_type: input.shippingType ?? "none",
      shipping_price: input.shippingPrice ?? 0,
      meetup_enabled: input.meetupEnabled ?? false,
      meetup_location: input.meetupLocation,
      ...fulfillment,
      session_duration_minutes: input.sessionDuration,
      session_format: input.sessionFormat,
      group_max_size: input.groupMaxSize,
      recurring_interval: input.recurringInterval,
      ...(weeklyPrice === null ? {} : { price_weekly: weeklyPrice }),
      subjects: input.subjects,
      certifications: input.certifications,
      equipment_provided: input.equipmentProvided ?? false,
      location_type: input.locationType ?? "flexible",
      availability: input.availability ?? {},
      refund_policy: input.refundPolicy ?? "no_refunds",
      custom_refund_text: input.customRefundText,
      image_url: input.imageUrls?.[0] ?? null,
      image_urls: input.imageUrls ?? [],
    })
    .select()
    .single();

  if (error) return { error: safeError("shop.createShopListing", error, "We couldn't save that. Please try again.") };

  // Notifications
  Promise.all([
    notifyDiscord("shop_item_listed", {
      name: input.title,
      accountType: `${input.listingType} - $${input.price}`,
      city: "",
      state: "",
    }),
    logAuditEvent(user.id, "shop.item_listed", "shop_item", item.id, {
      listingType: input.listingType,
      price: input.price,
    }),
  ]).catch(() => {});

  return { item, warnings: modResult.warnings };
}

/**
 * Get all shop listings with optional filters.
 */
export async function getShopListings(filters?: {
  category?: string;
  listingType?: ListingType;
  search?: string;
  sellerId?: string;
  limit?: number;
}) {
  const supabase = createClient();
  let query = supabase
    .from("nexgigs_shop_items")
    .select(`
      *,
      seller:nexgigs_profiles!seller_id(id, first_name, last_initial, avatar_url, city, state)
    `)
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  if (filters?.category) query = query.eq("category", filters.category);
  if (filters?.listingType) query = query.eq("listing_type", filters.listingType);
  if (filters?.sellerId) query = query.eq("seller_id", filters.sellerId);
  if (filters?.search) {
    // Same sanitization as getJobs — strip PostgREST `or()` control chars.
    const safe = sanitizeOrSearch(filters.search);
    if (safe.length > 0) {
      query = query.or(`title.ilike.%${safe}%,description.ilike.%${safe}%`);
    }
  }
  query = query.limit(clampLimit(filters?.limit));

  const { data } = await query;
  return data ?? [];
}

/**
 * Delete (deactivate) a shop listing. Only the seller can do this.
 */
export async function deleteShopListing(itemId: string) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  // Verify ownership
  const { data: item } = await supabase
    .from("nexgigs_shop_items")
    .select("seller_id")
    .eq("id", itemId)
    .single();

  if (!item) return { error: "Listing not found" };
  if (item.seller_id !== user.id) return { error: "You can only delete your own listings" };

  // Soft delete — set is_active to false
  const { error } = await supabase
    .from("nexgigs_shop_items")
    .update({ is_active: false })
    .eq("id", itemId);

  if (error) return { error: safeError("shop.deleteShopListing", error, "We couldn't complete that. Please try again.") };

  await logAuditEvent(user.id, "shop.item_deleted", "shop_item", itemId, {});

  return { success: true };
}
