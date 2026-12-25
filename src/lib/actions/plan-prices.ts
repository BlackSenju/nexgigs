"use server";

// A seller changing the title, price and billing of a plan already in the
// shop. Writes go through the seller's own session, so RLS and the check in
// 20261227000000_plan_weekly_price.sql still apply on top of these checks.
import { createClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit";
import { moderateShopItem } from "@/lib/moderation";
import { hasPackages, planPricesSchema, type PlanPricesInput } from "@/lib/plan-prices";
import { safeError } from "@/lib/safe-error";

type Result = { ok: true } | { ok: false; error: string; field?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function updatePlanPrices(itemId: string, input: PlanPricesInput): Promise<Result> {
  if (typeof itemId !== "string" || !UUID.test(itemId)) return { ok: false, error: "Listing not found" };
  const parsed = planPricesSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: issue?.message ?? "Check these prices", field: issue?.path.join(".") };
  }
  const { title, price, interval, weeklyPrice } = parsed.data;

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to change this listing" };

  const { data: item, error: loadError } = await supabase
    .from("nexgigs_shop_items")
    .select("description, listing_type, recurring_interval, price_basic, price_standard, price_premium")
    .eq("id", itemId)
    .eq("seller_id", user.id)
    .eq("is_active", true)
    .maybeSingle();
  if (loadError) {
    return { ok: false, error: safeError("shop.updatePlanPrices", loadError, "We couldn't save that. Please try again.") };
  }
  if (!item || !(item.listing_type === "subscription" || item.recurring_interval)) {
    return { ok: false, error: "Only the seller can change this listing" };
  }
  if (weeklyPrice !== null && hasPackages(item)) {
    return { ok: false, error: "A listing with packages can't have a weekly price too", field: "weeklyPrice" };
  }

  const check = moderateShopItem({ title, description: item.description ?? "", price });
  if (check.blocked) return { ok: false, error: check.blockReason ?? "This listing contains prohibited content." };

  const { data: updated, error } = await supabase
    .from("nexgigs_shop_items")
    .update({ title, price, recurring_interval: interval, price_weekly: weeklyPrice })
    .eq("id", itemId)
    .eq("seller_id", user.id)
    .select("id");
  if (error) return { ok: false, error: safeError("shop.updatePlanPrices", error, "We couldn't save that. Please try again.") };
  if (!updated?.length) return { ok: false, error: "Only the seller can change this listing" };

  await logAuditEvent(user.id, "shop.plan_prices_updated", "shop_item", itemId, { price, interval, weeklyPrice }).catch(() => {});
  return { ok: true };
}
