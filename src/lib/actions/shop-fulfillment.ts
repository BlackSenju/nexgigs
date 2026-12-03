"use server";

// Seller-side pickup, delivery and stock settings. Writes go through the
// seller's own session, so RLS and the listing constraints in
// 20261203000000_shop_fulfillment.sql still apply on top of these checks.
import { createClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit";
import {
  PICKUP_SPOT_MESSAGES, fulfillmentSettingsSchema, pickupSpotSchema, toListingColumns,
  type FulfillmentSettings, type PickupSpot,
} from "@/lib/shop-fulfillment";
import { sizeOptionsSchema, type SizeOption } from "@/lib/shop-sizes";
import { asJson } from "@/lib/supabase/types";

type Result = { ok: true } | { ok: false; error: string; field?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * expectedStock is the stock the form loaded. Checkouts change stock while
 * the seller edits, so stock is only written when the seller changed it,
 * and only if it still is what they saw.
 */
export async function updateListingFulfillment(
  itemId: string, input: FulfillmentSettings, expectedStock: number | null,
): Promise<Result> {
  if (typeof itemId !== "string" || !UUID.test(itemId)) return { ok: false, error: "Listing not found" };
  if (expectedStock !== null && (!Number.isInteger(expectedStock) || expectedStock < 0)) {
    return { ok: false, error: "Reload the page and try again" };
  }
  const parsed = fulfillmentSettingsSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: issue?.message ?? "Check these settings", field: issue?.path.join(".") };
  }

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to change this listing" };

  const { stock_quantity: stock, ...columns } = toListingColumns(parsed.data);
  const stockChanged = stock !== expectedStock;
  let query = supabase
    .from("nexgigs_shop_items")
    .update(stockChanged ? { ...columns, stock_quantity: stock } : columns)
    .eq("id", itemId)
    .eq("seller_id", user.id)
    .eq("listing_type", "product");
  if (stockChanged) {
    query = expectedStock === null ? query.is("stock_quantity", null) : query.eq("stock_quantity", expectedStock);
  }
  const { data: updated, error } = await query.select("id");

  if (error) {
    console.error("Listing fulfillment not saved", itemId, error.code);
    return { ok: false, error: "Could not save these settings. Try again." };
  }
  if (!updated?.length) {
    return stockChanged
      ? { ok: false, error: "Someone bought this while you were editing, so stock changed. Reload to see it, then save again.", field: "stockQuantity" }
      : { ok: false, error: "Only the seller can change this listing" };
  }

  await logAuditEvent(user.id, "shop.fulfillment_updated", "shop_item", itemId, {
    pickup: parsed.data.pickupEnabled,
    localDelivery: parsed.data.localDeliveryEnabled,
    shipping: parsed.data.shippingEnabled,
    stockTracked: parsed.data.stockQuantity !== null,
  }).catch(() => {});
  return { ok: true };
}

/**
 * Replaces a listing's sizes and their stock, or removes sizes (null), which
 * keeps their total as the listing's stock. expected is the list the form
 * loaded: a checkout meanwhile changes it, and the save is refused rather
 * than undoing that sale.
 */
export async function updateListingSizes(
  itemId: string, expected: SizeOption[] | null, sizes: SizeOption[] | null,
): Promise<Result> {
  if (typeof itemId !== "string" || !UUID.test(itemId)) return { ok: false, error: "Listing not found" };
  const parsedExpected = expected === null ? null : sizeOptionsSchema.safeParse(expected);
  if (parsedExpected && !parsedExpected.success) return { ok: false, error: "Reload the page and try again" };
  const parsed = sizes === null ? null : sizeOptionsSchema.safeParse(sizes);
  if (parsed && !parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the sizes", field: "sizes" };
  }

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to change this listing" };

  // jsonb equality: the same sizes and stock in the same order, whatever the key order.
  const { data: saved, error } = await supabase.rpc("nexgigs_shop_item_set_sizes", {
    p_item_id: itemId,
    p_expected: parsedExpected ? asJson(parsedExpected.data) : null,
    p_sizes: parsed ? asJson(parsed.data) : null,
  });
  if (error) {
    console.error("Listing sizes not saved", itemId, error.code);
    return { ok: false, error: "Could not save the sizes. Try again." };
  }
  if (saved === "held") {
    return {
      ok: false,
      error: "A buyer is paying for a size you renamed or removed. Try again once their checkout ends, within about an hour.",
      field: "sizes",
    };
  }
  if (saved !== "saved") {
    return {
      ok: false,
      error: "Someone bought this while you were editing, so stock changed. Reload to see it, then save again.",
      field: "sizes",
    };
  }

  await logAuditEvent(user.id, "shop.sizes_updated", "shop_item", itemId, {
    sizes: parsed ? parsed.data.length : 0,
    stockTracked: Boolean(parsed?.data.every((size) => size.stock !== null)),
  }).catch(() => {});
  return { ok: true };
}

export async function savePickupSpot(input: PickupSpot): Promise<Result> {
  const parsed = pickupSpotSchema.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0] as keyof PickupSpot | undefined;
    return { ok: false, error: (field && PICKUP_SPOT_MESSAGES[field]) || "Enter a full US address", field };
  }

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to save your pickup spot" };

  const { error } = await supabase.from("nexgigs_seller_pickup_spots").upsert({
    seller_id: user.id,
    line1: parsed.data.line1,
    line2: parsed.data.line2 || null,
    city: parsed.data.city,
    state: parsed.data.state,
    postal_code: parsed.data.postalCode,
    instructions: parsed.data.instructions || null,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    console.error("Pickup spot not saved", error.code);
    return { ok: false, error: "Could not save your pickup spot. Try again." };
  }
  // No address in the audit log: it is private.
  await logAuditEvent(user.id, "shop.pickup_spot_saved", "profile", user.id, {}).catch(() => {});
  return { ok: true };
}
