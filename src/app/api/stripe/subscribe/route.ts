import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCustomer, stripe } from "@/lib/stripe";
import { billingPortalUrl } from "@/lib/billing-portal";
import { SWITCH_BLOCKED, currentPlan, isPlanTier, planSwitch, type StripePlan } from "@/lib/plan-billing";
import { planCustomer, readPlanRow } from "@/lib/plan-store";
import { closeOpenPlanCheckouts, keepOneCheckout, listStripePlans } from "@/lib/stripe-plans";
import type { SubscriptionTier } from "@/lib/subscription-config";
import { stripePriceIdFor } from "@/lib/subscription-prices";
import { stripeReturnOrigin } from "@/lib/stripe-return-origin";
import { apiError, rateLimited } from "@/lib/api-response";
import { withinLimits } from "@/lib/request-limits";

const OTHER_TAB = "You started checkout in another tab. Finish there, or try again.";

/**
 * POST /api/stripe/subscribe
 * Create a Stripe Checkout Session for a subscription tier.
 *
 * One plan per member: someone who already pays for a plan is sent to
 * Stripe's page to switch it, never to a second checkout.
 */
export async function POST(request: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return apiError("not_authenticated", "Not authenticated");
  }

  if (!(await withinLimits([["subscribePerUser", user.id]]))) {
    return rateLimited(10 * 60, "Too many checkout attempts. Wait a few minutes and try again.");
  }

  const body = await request.json().catch(() => null);
  const tier: unknown = body?.tier;

  if (!isPlanTier(tier)) {
    return apiError("invalid_request", "Invalid subscription tier");
  }

  // Get or create Stripe customer. The customer id is a private column: a
  // member reads their own through nexgigs_my_profile().
  const { data: profile, error: profileError } = await supabase.rpc("nexgigs_my_profile").maybeSingle();
  if (profileError) {
    console.error("Subscription profile check failed", profileError);
    return apiError("server_error", "Failed to set up billing");
  }

  // Null for someone new, or when the saved customer is from an old Stripe account: start fresh.
  let customerId: string | null;
  try {
    customerId = await planCustomer(await readPlanRow(createAdminClient(), user.id), profile?.stripe_customer_id);
  } catch (error) {
    console.error("Subscription customer check failed", error);
    return apiError("server_error", "Failed to set up billing");
  }

  if (!customerId) {
    try {
      customerId = await createCustomer(
        user.email!,
        user.id,
        `${profile?.first_name ?? "User"} ${profile?.last_initial ?? ""}`.trim()
      );
      // Billing details are written by the server only. If this isn't saved,
      // stop: the next checkout would make another customer and miss this one's plan.
      // It's only saved over the id we read, so two tabs can't end up with a customer each.
      const saved = profile?.stripe_customer_id ?? null;
      const update = createAdminClient().from("nexgigs_profiles").update({ stripe_customer_id: customerId }).eq("id", user.id);
      const { data, error } = await (saved === null
        ? update.is("stripe_customer_id", null)
        : update.eq("stripe_customer_id", saved)).select("id");
      if (error) throw error;
      if (!data?.length) return apiError("conflict", OTHER_TAB);
    } catch (error) {
      console.error("Subscription customer setup failed", error);
      return apiError("server_error", "Failed to set up billing");
    }
  }

  try {
    const origin = stripeReturnOrigin(request.url);
    // Older checkouts close first, so one can't be paid after we look.
    await closeOpenPlanCheckouts(customerId);
    const current = currentPlan(await listStripePlans(customerId));
    if (current) return await switchPlan(customerId, current, tier, `${origin}/subscription?billing=done`);

    // Create Checkout Session
    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: "subscription",
      payment_method_types: ["card"],
      line_items: [
        {
          price: stripePriceIdFor(tier),
          quantity: 1,
        },
      ],
      success_url: `${origin}/subscription?success=true&tier=${tier}`,
      cancel_url: `${origin}/subscription?canceled=true`,
      metadata: {
        nexgigs_user_id: user.id,
        nexgigs_tier: tier,
      },
      subscription_data: {
        metadata: {
          nexgigs_user_id: user.id,
          nexgigs_tier: tier,
        },
      },
    });

    if (!(await keepOneCheckout(customerId, session.id))) return apiError("conflict", OTHER_TAB);
    return NextResponse.json({ url: session.url });
  } catch (error) {
    // Stripe and config errors can name keys, price IDs or accounts: log them, show a plain message.
    console.error("Subscription checkout failed", error);
    return apiError("server_error", "Checkout failed. Please try again.");
  }
}

/** Stripe's page to confirm a switch. It shows what's charged today, or when the cheaper plan starts. */
async function switchPlan(customerId: string, current: StripePlan, tier: SubscriptionTier, returnUrl: string) {
  if (!current.tier || !current.itemId) throw new Error(`Plan ${current.id} has no price to switch`);
  const check = planSwitch({
    tier: current.tier, stripeStatus: current.status, cancelAtPeriodEnd: current.cancelAtPeriodEnd, nextTier: current.nextTier,
  }, tier);
  if (!check.ok) return apiError("conflict", SWITCH_BLOCKED[check.reason]);
  const url = await billingPortalUrl(customerId, returnUrl, {
    type: "subscription_update_confirm",
    subscription_update_confirm: {
      subscription: current.id,
      items: [{ id: current.itemId, price: stripePriceIdFor(tier), quantity: 1 }],
    },
  });
  return NextResponse.json({ url });
}
