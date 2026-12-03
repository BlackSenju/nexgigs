import { NextRequest, NextResponse } from "next/server";
import { stripe, verifyWebhookSignature } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { notifyDiscord } from "@/lib/discord";
import { logAuditEvent } from "@/lib/audit";
import { sendNotification } from "@/lib/notifications";
import { applyShopStripeEvent, type ShopEventDeps } from "@/lib/shop-order-events";
import { applyShopRefundFailure, type RefundFailureDeps } from "@/lib/shop-refund-events";
import { applyGigStripeEvent, type GigEventDeps } from "@/lib/gig-hire-events";
import type Stripe from "stripe";
import { safeError } from "@/lib/safe-error";
import { apiError } from "@/lib/api-response";
import type { RpcArgs } from "@/lib/supabase/types";

export const runtime = "nodejs";

function shopEventDeps(supabase: ReturnType<typeof createAdminClient>): ShopEventDeps {
  return {
    // The event handler builds these arguments; the database function checks them.
    applyEvent: async (args) => supabase.rpc(
      "nexgigs_shop_order_apply_stripe_event",
      args as RpcArgs<"nexgigs_shop_order_apply_stripe_event">,
    ),
    retrievePaymentIntentMetadata: async (id) => (await stripe.paymentIntents.retrieve(id)).metadata ?? null,
    orderTitle: async (orderId) => {
      const { data } = await supabase.from("nexgigs_shop_order_lines")
        .select("title, size_label").eq("order_id", orderId).limit(1).maybeSingle();
      // The size tells the seller which one to pack.
      return data?.title ? (data.size_label ? `${data.title} (Size ${data.size_label})` : data.title) : null;
    },
    notify: sendNotification,
    alert: (message) => notifyDiscord("security_alert", { message, user: "system" }),
  };
}

function refundFailureDeps(supabase: ReturnType<typeof createAdminClient>, shop: ShopEventDeps): RefundFailureDeps {
  return {
    markFailed: async (args) => supabase.rpc("nexgigs_shop_order_refund_failed", args),
    orderTitle: shop.orderTitle,
    notify: shop.notify,
    alert: shop.alert,
  };
}

function gigEventDeps(supabase: ReturnType<typeof createAdminClient>, shop: ShopEventDeps): GigEventDeps {
  return {
    applyEvent: async (args) => supabase.rpc(
      "nexgigs_gig_apply_stripe_event",
      args as RpcArgs<"nexgigs_gig_apply_stripe_event">,
    ),
    retrievePaymentIntent: async (id) => {
      const intent = await stripe.paymentIntents.retrieve(id);
      const charge = intent.latest_charge;
      return { metadata: intent.metadata ?? null, chargeId: typeof charge === "string" ? charge : charge?.id ?? null };
    },
    gigTitle: async (jobId) => {
      const { data } = await supabase.from("nexgigs_jobs").select("title").eq("id", jobId).maybeSingle();
      return data?.title ?? null;
    },
    notify: shop.notify,
    alert: shop.alert,
    refundPayment: async (paymentIntentId, idempotencyKey) => {
      const refund = await stripe.refunds.create({
        payment_intent: paymentIntentId,
        metadata: { nexgigs_type: "gig_stray_refund" },
      }, { idempotencyKey });
      return refund.id;
    },
  };
}

// Disable body parsing — Stripe needs the raw body for signature verification
export async function POST(request: NextRequest) {
  const body = await request.text();
  const signature = request.headers.get("stripe-signature");

  if (!signature) {
    return apiError("invalid_request", "Missing signature");
  }

  let event: Stripe.Event;
  try {
    event = verifyWebhookSignature(body, signature);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid signature";
    await notifyDiscord("security_alert", {
      message: `Stripe webhook signature verification failed: ${message}`,
      ip: request.headers.get("x-forwarded-for") ?? "unknown",
    });
    return apiError("invalid_request", "Invalid signature");
  }

  const supabase = createAdminClient();

  try {
    // Shop orders first: the ledger records each event once and may ask for
    // a refund or dispute to be resent until its payment is recorded. Shop
    // events stop here so resent ones repeat no alerts or audit rows below.
    const deps = shopEventDeps(supabase);
    // A shop refund Stripe accepted and then couldn't complete.
    if (await applyShopRefundFailure(event, refundFailureDeps(supabase, deps)) === "handled") {
      return NextResponse.json({ received: true });
    }
    const shop = await applyShopStripeEvent(event, deps);
    if (shop === "retry") {
      return apiError("unavailable", "Shop order payment not recorded yet");
    }
    if (shop === "handled") return NextResponse.json({ received: true });
    // Gig hires next (20261216000000): paid, expired and disputed checkouts.
    if (await applyGigStripeEvent(event, gigEventDeps(supabase, deps)) === "handled") {
      return NextResponse.json({ received: true });
    }

    switch (event.type) {
      // Connect account updates
      case "account.updated": {
        const account = event.data.object as Stripe.Account;
        const userId = account.metadata?.nexgigs_user_id;

        if (userId && account.charges_enabled && account.details_submitted) {
          await supabase
            .from("nexgigs_profiles")
            .update({ stripe_connect_account_id: account.id })
            .eq("id", userId);

          await notifyDiscord("new_signup", {
            name: `${account.individual?.first_name ?? "Unknown"} ${(account.individual?.last_name ?? "")[0] ?? ""}.`,
            accountType: "Stripe Connect activated",
            city: "",
            state: "",
          });
        }
        break;
      }

      // Payment captured (job completed, funds released)
      case "payment_intent.succeeded": {
        const pi = event.data.object as Stripe.PaymentIntent;
        // Gig hires (Checkout) are handled above and never set nexgigs_job_id;
        // this is the old hold-and-capture flow only.
        if (pi.metadata?.nexgigs_type === "gig_hire") break;
        const jobId = pi.metadata?.nexgigs_job_id;
        const giggerId = pi.metadata?.nexgigs_gigger_id;
        const posterId = pi.metadata?.nexgigs_poster_id;

        if (jobId) {
          // Update hired job status
          await supabase
            .from("nexgigs_hired_jobs")
            .update({
              status: "payment_released",
              payment_released_at: new Date().toISOString(),
            })
            .eq("job_id", jobId)
            .eq("escrow_payment_intent_id", pi.id);

          const amountDollars = (pi.amount ?? 0) / 100;
          const feeDollars = (pi.application_fee_amount ?? 0) / 100;

          await notifyDiscord("payment_released", {
            amount: amountDollars,
            gigger: giggerId ?? "unknown",
            platformFee: feeDollars,
          });

          if (posterId) {
            await logAuditEvent(posterId, "payment.captured", "payment", pi.id, {
              amount: amountDollars,
              jobId,
            });
          }
        }
        break;
      }

      // Payment failed
      case "payment_intent.payment_failed": {
        const pi = event.data.object as Stripe.PaymentIntent;
        const posterId = pi.metadata?.nexgigs_poster_id;
        // A declined shop card just leaves its checkout open; not a job alert.
        if (pi.metadata?.nexgigs_type === "shop_purchase" || pi.metadata?.nexgigs_type === "gig_hire") break;

        await notifyDiscord("security_alert", {
          message: `Payment failed for job ${pi.metadata?.nexgigs_job_id ?? "unknown"}`,
          user: posterId ?? "unknown",
        });

        if (posterId) {
          await logAuditEvent(posterId, "payment.disputed", "payment", pi.id, {
            reason: pi.last_payment_error?.message ?? "unknown",
          });
        }
        break;
      }

      // Dispute created
      case "charge.dispute.created": {
        const dispute = event.data.object as Stripe.Dispute;

        await notifyDiscord("security_alert", {
          message: `Payment dispute created: $${(dispute.amount ?? 0) / 100} — ${dispute.reason ?? "unknown reason"}`,
          user: "system",
        });

        await logAuditEvent(null, "payment.disputed", "dispute", dispute.id, {
          amount: (dispute.amount ?? 0) / 100,
          reason: dispute.reason,
        });
        break;
      }

      // Subscription created or renewed
      case "customer.subscription.created":
      case "customer.subscription.updated": {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sub = event.data.object as any;
        const userId = sub.metadata?.nexgigs_user_id;
        const tier = sub.metadata?.nexgigs_tier;

        if (userId && tier) {
          await supabase.from("nexgigs_subscriptions").upsert({
            user_id: userId,
            tier,
            stripe_subscription_id: sub.id,
            // A paid plan replaces any Founding free months, so the daily
            // founder-perks job never switches it off.
            founder_perk: false,
            status: sub.status === "active" ? "active" : sub.status,
            price_monthly: (sub.items?.data?.[0]?.price?.unit_amount ?? 0) / 100,
            current_period_end: sub.current_period_end
              ? new Date(sub.current_period_end * 1000).toISOString()
              : null,
          }, { onConflict: "user_id" });

          await notifyDiscord("subscription_upgraded", {
            name: userId,
            tier,
            price: (sub.items?.data?.[0]?.price?.unit_amount ?? 0) / 100,
          });
        }
        break;
      }

      // Subscription cancelled
      case "customer.subscription.deleted": {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const subDel = event.data.object as any;
        const userId = subDel.metadata?.nexgigs_user_id;

        if (userId) {
          await supabase
            .from("nexgigs_subscriptions")
            .update({ status: "cancelled" })
            .eq("user_id", userId);

          await notifyDiscord("security_alert", {
            message: `Subscription cancelled for user ${userId}`,
            user: userId,
          });
        }
        break;
      }

      default:
        // Unhandled event type
        break;
    }
  } catch (error) {
    // Stripe retries on a 500; the reason stays in our log.
    return apiError("server_error", safeError("stripe.webhook", error, "Webhook handler failed"));
  }

  return NextResponse.json({ received: true });
}
