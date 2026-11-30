import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { stripe } from "@/lib/stripe";

const checkoutInput = z.object({
  itemId: z.uuid(),
  tier: z.enum(["basic", "standard", "premium"]).nullish(),
});

export async function POST(request: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const result = checkoutInput.safeParse(await request.json().catch(() => null));
  if (!result.success) {
    return NextResponse.json({ error: "Invalid listing or package" }, { status: 400 });
  }

  // Live shop sales require order reconciliation and fulfillment first.
  if (!/^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY ?? "")) {
    return NextResponse.json({ error: "Shop checkout is currently unavailable" }, { status: 503 });
  }

  const { itemId, tier } = result.data;
  const { data: item, error: itemError } = await supabase
    .from("nexgigs_shop_items")
    .select("id, title, price, price_basic, price_standard, price_premium, listing_type, seller_id")
    .eq("id", itemId)
    .eq("is_active", true)
    .maybeSingle();

  if (itemError) {
    return NextResponse.json({ error: "Could not load listing" }, { status: 500 });
  }
  if (!item) {
    return NextResponse.json({ error: "Item not found or no longer available" }, { status: 404 });
  }
  if (item.seller_id === user.id) {
    return NextResponse.json({ error: "You can't purchase your own listing" }, { status: 400 });
  }
  if (!["digital", "service", "experience"].includes(item.listing_type)) {
    return NextResponse.json({ error: "Checkout is unavailable for this listing" }, { status: 409 });
  }

  const price = Number(tier ? item[`price_${tier}`] : item.price);
  const amountCents = Math.round(price * 100);
  if (!Number.isSafeInteger(amountCents) || price < 1 || amountCents > 99_999_999) {
    return NextResponse.json({
      error: tier ? "This package is no longer available" : "Invalid listing price",
    }, { status: 400 });
  }

  const { data: seller, error: sellerError } = await supabase
    .from("nexgigs_profiles")
    .select("stripe_connect_account_id")
    .eq("id", item.seller_id)
    .maybeSingle();

  if (sellerError) {
    return NextResponse.json({ error: "Could not load seller payment details" }, { status: 500 });
  }
  const connectId = seller?.stripe_connect_account_id;
  if (!connectId) {
    return NextResponse.json({ error: "This seller cannot accept payments yet" }, { status: 409 });
  }

  const feeSetting = process.env.SHOP_MARKETPLACE_FEE_BPS ?? "1000";
  const feeBps = Number(feeSetting);
  if (!/^\d{1,4}$/.test(feeSetting)) {
    return NextResponse.json({ error: "Shop checkout is currently unavailable" }, { status: 503 });
  }

  try {
    const account = await stripe.accounts.retrieve(connectId);
    if (account.metadata?.nexgigs_user_id !== item.seller_id ||
        account.capabilities?.transfers !== "active" || !account.payouts_enabled) {
      return NextResponse.json({ error: "This seller cannot accept payments yet" }, { status: 409 });
    }

    const origin = process.env.SHOP_CHECKOUT_RETURN_ORIGIN || new URL(request.url).origin;
    const listingUrl = new URL(`/shop/${item.id}`, origin).href;
    const metadata = {
      nexgigs_item_id: item.id,
      nexgigs_buyer_id: user.id,
      nexgigs_seller_id: item.seller_id,
      nexgigs_tier: tier ?? "default",
      nexgigs_type: "shop_purchase",
    };
    const tierLabel = tier ? ` (${tier[0].toUpperCase()}${tier.slice(1)})` : "";
    const platformFeeCents = Math.round(amountCents * feeBps / 10_000);
    const session = await stripe.checkout.sessions.create({
      customer_email: user.email,
      mode: "payment",
      payment_method_types: ["card"],
      line_items: [{
        price_data: {
          currency: "usd",
          product_data: { name: `${item.title}${tierLabel}` },
          unit_amount: amountCents,
        },
        quantity: 1,
      }],
      success_url: `${listingUrl}?checkout_returned=true`,
      cancel_url: listingUrl,
      metadata,
      payment_intent_data: {
        ...(platformFeeCents > 0 ? { application_fee_amount: platformFeeCents } : {}),
        transfer_data: { destination: account.id },
        metadata,
      },
    });
    if (session.url) return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("Shop Checkout could not start", error instanceof Error ? error.name : "Unknown error");
  }
  return NextResponse.json({ error: "Could not start checkout" }, { status: 502 });
}
