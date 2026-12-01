import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { stripe } from "@/lib/stripe";
import { SUBSCRIPTION_TIERS, type SubscriptionTier } from "@/lib/subscription-config";
import { createCustomer } from "@/lib/stripe";
import { stripePriceIdFor } from "@/lib/subscription-prices";
import { stripeReturnOrigin } from "@/lib/stripe-return-origin";

/**
 * POST /api/stripe/subscribe
 * Create a Stripe Checkout Session for a subscription tier.
 */
export async function POST(request: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body = await request.json();
  const tier = body.tier as SubscriptionTier;

  if (typeof tier !== "string" || !Object.hasOwn(SUBSCRIPTION_TIERS, tier)) {
    return NextResponse.json({ error: "Invalid subscription tier" }, { status: 400 });
  }

  // Get or create Stripe customer
  const { data: profile } = await supabase
    .from("nexgigs_profiles")
    .select("stripe_customer_id, first_name, last_initial")
    .eq("id", user.id)
    .single();

  let customerId = profile?.stripe_customer_id;

  if (!customerId) {
    try {
      customerId = await createCustomer(
        user.email!,
        user.id,
        `${profile?.first_name ?? "User"} ${profile?.last_initial ?? ""}`.trim()
      );
      await supabase
        .from("nexgigs_profiles")
        .update({ stripe_customer_id: customerId })
        .eq("id", user.id);
    } catch {
      return NextResponse.json({ error: "Failed to set up billing" }, { status: 500 });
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
    return NextResponse.json(
      { error: "Checkout failed. Please try again." },
      { status: 500 }
    );
  }
}
