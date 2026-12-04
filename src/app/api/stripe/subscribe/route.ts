import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe";
import { SUBSCRIPTION_TIERS, type SubscriptionTier } from "@/lib/subscription-config";
import { createCustomer, customerExists } from "@/lib/stripe";
import { stripePriceIdFor } from "@/lib/subscription-prices";
import { stripeReturnOrigin } from "@/lib/stripe-return-origin";
import { apiError, rateLimited } from "@/lib/api-response";
import { withinLimits } from "@/lib/request-limits";

/**
 * POST /api/stripe/subscribe
 * Create a Stripe Checkout Session for a subscription tier.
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
  const tier = body?.tier as SubscriptionTier;

  if (typeof tier !== "string" || !Object.hasOwn(SUBSCRIPTION_TIERS, tier)) {
    return apiError("invalid_request", "Invalid subscription tier");
  }

  // Get or create Stripe customer. The customer id is a private column: a
  // member reads their own through nexgigs_my_profile().
  const { data: profile } = await supabase.rpc("nexgigs_my_profile").maybeSingle();

  let customerId = profile?.stripe_customer_id;

  // A customer saved under the old Stripe account isn't there for this key: start fresh.
  if (customerId) {
    try {
      if (!(await customerExists(customerId))) customerId = null;
    } catch (error) {
      console.error("Subscription customer check failed", error);
      return apiError("server_error", "Failed to set up billing");
    }
  }

  if (!customerId) {
    try {
      customerId = await createCustomer(
        user.email!,
        user.id,
        `${profile?.first_name ?? "User"} ${profile?.last_initial ?? ""}`.trim()
      );
      // Billing details are written by the server only.
      await createAdminClient()
        .from("nexgigs_profiles")
        .update({ stripe_customer_id: customerId })
        .eq("id", user.id);
    } catch {
      return apiError("server_error", "Failed to set up billing");
    }
  }

  try {
    const origin = stripeReturnOrigin(request.url);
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

    return NextResponse.json({ url: session.url });
  } catch (error) {
    // Stripe and config errors can name keys, price IDs or accounts: log them, show a plain message.
    console.error("Subscription checkout failed", error);
    return apiError("server_error", "Checkout failed. Please try again.");
  }
}
