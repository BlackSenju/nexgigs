"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logAuditEvent } from "@/lib/audit";
import { currentPlan, isLate, toMyPlan, type MyPlan } from "@/lib/plan-billing";
import { planCustomer, readPlanRow, syncPlanFromStripe } from "@/lib/plan-store";
import { withinLimit } from "@/lib/request-limits";
import { safeError } from "@/lib/safe-error";
import { stripe } from "@/lib/stripe";
import { endStripePlan, listStripePlans } from "@/lib/stripe-plans";

type Result = { ok: true; plan: MyPlan } | { ok: false; error: string };

const LOAD_FAILED = "We couldn't load your plan. Please refresh the page.";

/** The signed-in member's plan. */
export async function getMyPlan(): Promise<Result> {
  const { data: { user } } = await createClient().auth.getUser();
  if (!user) return { ok: false, error: "Sign in to see your plan." };
  try {
    return { ok: true, plan: toMyPlan(await readPlanRow(createAdminClient(), user.id)) };
  } catch (error) {
    return { ok: false, error: safeError("plan.get", error, LOAD_FAILED) };
  }
}

/**
 * Asks Stripe first. For someone coming back from Stripe's pages, whose
 * change may not have reached us yet. If Stripe can't be asked, they see
 * the plan we have saved.
 */
export async function refreshMyPlan(): Promise<Result> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to see your plan." };
  if (await withinLimit("billingPortalPerUser", user.id)) {
    try {
      const admin = createAdminClient();
      const [{ data: profile }, row] = await Promise.all([
        supabase.rpc("nexgigs_my_profile").maybeSingle(), readPlanRow(admin, user.id),
      ]);
      const customerId = await planCustomer(row, profile?.stripe_customer_id);
      if (customerId) await syncPlanFromStripe(admin, customerId, user.id);
    } catch (error) {
      safeError("plan.refresh", error, "");
    }
  }
  return getMyPlan();
}

/**
 * Cancels the signed-in member's own paid plan. It ends with the month they
 * paid for, or now if they're behind on payment (and that bill is dropped).
 */
export async function cancelMyPlan(): Promise<Result> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to see your plan." };
  if (!(await withinLimit("subscribePerUser", user.id))) {
    return { ok: false, error: "You're doing that too often. Wait a few minutes and try again." };
  }
  try {
    const admin = createAdminClient();
    const [{ data: profile, error }, row] = await Promise.all([
      supabase.rpc("nexgigs_my_profile").maybeSingle(), readPlanRow(admin, user.id),
    ]);
    if (error) throw error;
    const customerId = await planCustomer(row, profile?.stripe_customer_id);
    const plan = customerId ? currentPlan(await listStripePlans(customerId)) : null;
    if (!customerId || !plan) return { ok: false, error: "You don't have a paid plan to cancel." };
    if (!plan.cancelAtPeriodEnd || isLate(plan.status)) {
      const ends = await endStripePlan(await stripe.subscriptions.retrieve(plan.id));
      await logAuditEvent(user.id, "subscription.cancelled", "subscription", plan.id, { ends });
    }
    await syncPlanFromStripe(admin, customerId, user.id);
  } catch (error) {
    return { ok: false, error: safeError("plan.cancel", error, "We couldn't cancel your plan. Please try again, or contact support.") };
  }
  return getMyPlan();
}
