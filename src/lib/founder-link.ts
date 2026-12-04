import { createAdminClient } from "@/lib/supabase/admin";
import { GRANTABLE_PLAN_FILTER, mayGrantPerkPlan, type ExistingSubscription, type FounderPerkPlan } from "@/lib/founder-perks";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Gives a signed-in account its Founding member badge when it signs in with
 * the email used on /founders. Server-only (not a server action), so a
 * browser can't call it for someone else's account id. The database checks
 * the email is confirmed, so typing a founder's email at sign-up isn't
 * enough to take their perks.
 *
 * Never throws and never blocks signing in: a miss is logged, and the daily
 * founder-perks job links anyone it missed.
 */
export async function linkFounderAccount(userId: string | null | undefined): Promise<void> {
  if (!userId) return;
  try {
    const { error } = await createAdminClient().rpc("nexgigs_link_founders", { p_user_id: userId });
    if (error) console.error("[founders.link]", error.message);
  } catch (error) {
    console.error("[founders.link]", error instanceof Error ? error.message : error);
  }
}

/** The free Founding plan is already on, as picked. */
export function perkPlanIsOn(existing: ExistingSubscription | null, plan: FounderPerkPlan): boolean {
  return existing !== null && existing.founder_perk && existing.status === "active" && existing.tier === plan;
}

/**
 * Turns the founder's picked plan on, unless they pay for one (or an admin
 * gave them one): then it stays saved and turns on once that plan ends.
 * Returns whether it is on now. `endsAt` null means launch day isn't set.
 */
export async function grantFounderPlan(
  admin: Admin,
  userId: string,
  plan: FounderPerkPlan,
  existing: ExistingSubscription | null,
  endsAt: Date | null,
): Promise<{ on: boolean; error: Error | null }> {
  if (perkPlanIsOn(existing, plan)) return { on: true, error: null };
  if (!mayGrantPerkPlan(existing)) return { on: false, error: null };
  if (endsAt && Date.now() >= endsAt.getTime()) return { on: false, error: null };
  // Only plans that are over get replaced, so clearing the Stripe id never
  // orphans a subscription that still bills.
  const row = {
    tier: plan,
    status: "active",
    founder_perk: true,
    stripe_subscription_id: null,
    price_monthly: 0,
    current_period_end: endsAt?.toISOString() ?? null,
  };
  // The filter is checked by the write itself, so a paid plan that lands
  // from Stripe between our read and this write is never overwritten. With
  // no row yet, insert; if one appeared meanwhile, leave it.
  const { data, error } = existing
    ? await admin.from("nexgigs_subscriptions").update(row).eq("user_id", userId).or(GRANTABLE_PLAN_FILTER).select("user_id")
    : await admin.from("nexgigs_subscriptions").upsert({ user_id: userId, ...row }, { onConflict: "user_id", ignoreDuplicates: true }).select("user_id");
  if (error) return { on: false, error: new Error(error.message) };
  return { on: (data?.length ?? 0) > 0, error: null };
}
