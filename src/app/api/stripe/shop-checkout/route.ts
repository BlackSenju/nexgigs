import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe";
import { PACKAGE_TIERS, lineLabel, quoteListing, type PackageTier } from "@/lib/shop-quote";

const checkoutInput = z.object({
  itemId: z.uuid(),
  tier: z.enum(PACKAGE_TIERS).nullish(),
  // One per checkout attempt in the buyer's browser; repeats reuse the order.
  requestId: z.uuid().optional(),
});

// Stripe needs a session's expiry at least 30 minutes after it is created.
// The order fixes its expiry an hour out; past this margin, start a new order.
const MIN_SESSION_SECONDS = 31 * 60;

interface StoredOrder {
  order_id: string;
  created: boolean;
  payment_status: string;
  stripe_checkout_session_id: string | null;
  checkout_expires_at: string;
  total_cents: number;
  platform_fee_cents: number;
  matches: boolean;
  lines: { title: string; tier: PackageTier | null; unit_price_cents: number; quantity: number }[];
}

function unavailable() {
  return NextResponse.json({ error: "Shop checkout is currently unavailable" }, { status: 503 });
}

/** The buyer's page drops its request ID on any error, so a retry starts a new order. */
function startAgain(error = "That checkout has ended. Try again to start a new one.") {
  return NextResponse.json({ error, restart: true }, { status: 409 });
}

/** A 4xx from Stripe that proves no session was made (not a lock or idempotency conflict). */
function sessionWasRefused(error: unknown) {
  return (error as { type?: string } | null)?.type === "StripeInvalidRequestError";
}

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

  // Live shop sales stay off until fulfillment and pilot sign-off.
  if (!/^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY ?? "")) return unavailable();

  const feeSetting = process.env.SHOP_MARKETPLACE_FEE_BPS ?? "1000";
  if (!/^\d{1,5}$/.test(feeSetting) || Number(feeSetting) > 10_000) return unavailable();
  const feeBps = Number(feeSetting);

  const { itemId, tier = null, requestId = randomUUID() } = result.data;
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

  const quote = quoteListing(item, tier);
  if (!quote.ok) {
    return NextResponse.json({ error: quote.error }, { status: quote.status });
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

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return unavailable();
  }

  try {
    const account = await stripe.accounts.retrieve(connectId);
    if (account.metadata?.nexgigs_user_id !== item.seller_id ||
        account.capabilities?.transfers !== "active" || !account.payouts_enabled) {
      return NextResponse.json({ error: "This seller cannot accept payments yet" }, { status: 409 });
    }

    const { data: stored, error: orderError } = await admin.rpc("nexgigs_shop_order_create", {
      p_buyer_id: user.id,
      p_seller_id: item.seller_id,
      p_idempotency_key: requestId,
      p_fulfillment_method: quote.fulfillmentMethod,
      p_fee_bps: feeBps,
      p_lines: [quote.line],
    });
    if (orderError || !stored) {
      console.error("Shop order could not be saved", orderError?.code ?? "no data");
      return NextResponse.json({ error: "Could not start checkout" }, { status: 500 });
    }
    const order = stored as StoredOrder;
    if (!order.matches) {
      return NextResponse.json({
        error: "This checkout request was already used. Refresh the page and try again.",
      }, { status: 409 });
    }

    const origin = process.env.SHOP_CHECKOUT_RETURN_ORIGIN || new URL(request.url).origin;
    const orderUrl = new URL(`/orders/${order.order_id}`, origin).href;

    // A repeated request goes back to the same open session, to the order once
    // it has been paid, or asks for a fresh attempt once it ended unpaid.
    if (!order.created) {
      if (order.payment_status !== "awaiting_payment") {
        return ["paid", "refunded", "partially_refunded"].includes(order.payment_status)
          ? NextResponse.json({ url: orderUrl }) : startAgain();
      }
      if (order.stripe_checkout_session_id) {
        const existing = await stripe.checkout.sessions.retrieve(order.stripe_checkout_session_id);
        if (existing.status === "open" && existing.url) return NextResponse.json({ url: existing.url });
        return existing.status === "complete" ? NextResponse.json({ url: orderUrl }) : startAgain();
      }
      // No session recorded yet: carry on. The same parameters under the same
      // idempotency key return any session an earlier attempt already made.
    }

    const expiresAt = Math.floor(Date.parse(order.checkout_expires_at) / 1000);
    if (!Number.isFinite(expiresAt) || expiresAt - Math.floor(Date.now() / 1000) < MIN_SESSION_SECONDS) {
      return startAgain();
    }

    const metadata = {
      nexgigs_type: "shop_purchase",
      nexgigs_order_id: order.order_id,
      nexgigs_item_id: item.id,
      nexgigs_buyer_id: user.id,
      nexgigs_seller_id: item.seller_id,
      nexgigs_tier: tier ?? "default",
    };
    let session;
    try {
      session = await stripe.checkout.sessions.create({
        customer_email: user.email,
        mode: "payment",
        payment_method_types: ["card"],
        client_reference_id: order.order_id,
        line_items: order.lines.map((line) => ({
          price_data: {
            currency: "usd",
            product_data: { name: lineLabel(line) },
            unit_amount: line.unit_price_cents,
          },
          quantity: line.quantity,
        })),
        expires_at: expiresAt,
        success_url: `${orderUrl}?checkout=returned`,
        cancel_url: new URL(`/shop/${item.id}`, origin).href,
        metadata,
        payment_intent_data: {
          ...(order.platform_fee_cents > 0 ? { application_fee_amount: order.platform_fee_cents } : {}),
          transfer_data: { destination: account.id },
          metadata,
        },
      }, { idempotencyKey: `nexgigs-shop-order-${order.order_id}` });
    } catch (error) {
      // Only a refused request proves no session exists. A timeout or a
      // concurrent attempt may have made one, so that order stays open and
      // Stripe's expiry event closes it.
      if (order.created && sessionWasRefused(error)) {
        await admin.rpc("nexgigs_shop_order_cancel_unstarted", {
          p_order_id: order.order_id,
          p_reason: "stripe_session_refused",
        });
      }
      if (!order.created) {
        console.error("Repeated shop checkout could not reach its session", error instanceof Error ? error.name : "Unknown error");
        return startAgain("Checkout is already starting. Try again in a moment.");
      }
      throw error;
    }

    const { data: attached, error: attachError } = await admin.rpc("nexgigs_shop_order_attach_checkout", {
      p_order_id: order.order_id,
      p_session_id: session.id,
    });
    // A different session, or an order closed meanwhile: never hand this one out.
    if (attached === false) {
      console.error("Shop Checkout Session not accepted for order", order.order_id);
      return startAgain("Could not start checkout. Try again.");
    }
    // A failed write is logged, not fatal: the webhook finds the order from
    // the session metadata and records the session then.
    if (attachError) console.error("Shop order session not attached", order.order_id, attachError.code);
    if (session.url) return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("Shop Checkout could not start", error instanceof Error ? error.name : "Unknown error");
  }
  return NextResponse.json({ error: "Could not start checkout" }, { status: 502 });
}
