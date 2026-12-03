"use server";

// What a seller does with a paid shop order: mark it fulfilled, refund it,
// or cancel it; and the buyer's review once it's fulfilled. The rules live in SQL
// (20261207000000_shop_order_seller_actions.sql); these actions check who is
// asking, call Stripe for refunds, and tell the buyer.
//
// Money: refunds reverse the seller's share (reverse_transfer) and return
// the NexGigs fee on the refunded part (refund_application_fee), so a
// refunded order costs nobody a fee. The order's refunded total still only
// changes when Stripe's charge.refunded webhook arrives.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe";
import { logAuditEvent } from "@/lib/audit";
import { sendNotification } from "@/lib/notifications";
import { safeError } from "@/lib/safe-error";
import { withinLimit } from "@/lib/request-limits";
import { fulfillmentWords, formatCents } from "@/lib/shop-order-status";
import { REFUND_REASON_MAX, refundOutcome } from "@/lib/shop-refunds";
import { REVIEW_COMMENT_MAX } from "@/lib/shop-reviews";
import { moderateContent } from "@/lib/moderation";
import { orderLink, type OrderSection } from "@/lib/notification-links";

type Result = { ok: true; message?: string } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Errors the SQL functions raise on purpose, with sentences meant for people.
const PLAIN_ERRORS = new Set(["22023", "P0002", "42501"]);
const TOO_MANY = "You've done that a lot in the last few minutes. Wait a little, then try again.";

function sqlError(scope: string, error: { code?: string; message?: string } | null): string {
  if (error?.code && PLAIN_ERRORS.has(error.code) && error.message) return error.message;
  return safeError(scope, error, "Could not update this order. Try again.");
}

interface ActionJson {
  outcome?: string;
  order_id?: string;
  buyer_id?: string;
  fulfillment_method?: string;
  refund_id?: string;
  status?: "requested" | "succeeded" | "failed";
  amount_cents?: number;
  payment_intent_id?: string | null;
  cancelled?: boolean;
}

async function orderTitle(orderId: string): Promise<string> {
  const admin = createAdminClient();
  const { data } = await admin.from("nexgigs_shop_order_lines")
    .select("title, size_label").eq("order_id", orderId).order("id").limit(1).maybeSingle();
  if (!data?.title) return "your order";
  return data.size_label ? `${data.title} (Size ${data.size_label})` : data.title;
}

async function tellBuyer(
  buyerId: string | undefined, orderId: string, title: string, body: string, section?: OrderSection,
) {
  if (!buyerId) return;
  try {
    await sendNotification({ userId: buyerId, type: "order", title, body, link: orderLink(orderId, section) });
  } catch (error) {
    // The order change is saved; a missed notification must not undo it.
    safeError("shop-orders.notify", error);
  }
}

export async function markOrderFulfilled(orderId: string): Promise<Result> {
  if (typeof orderId !== "string" || !UUID.test(orderId)) return { ok: false, error: "Order not found" };

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to update this order" };
  if (!(await withinLimit("fulfillPerUser", user.id))) return { ok: false, error: TOO_MANY };

  const { data, error } = await supabase.rpc("nexgigs_shop_order_mark_fulfilled", { p_order_id: orderId });
  if (error) return { ok: false, error: sqlError("shop-orders.fulfill", error) };

  const result = (data ?? {}) as ActionJson;
  if (result.outcome === "applied") {
    const done = fulfillmentWords(result.fulfillment_method).done.toLowerCase();
    const title = await orderTitle(orderId);
    // Opens on the review form: a fulfilled order is the one the buyer can review.
    await tellBuyer(result.buyer_id, orderId, `Order ${done}`, `The seller marked ${title} ${done}.`, "review");
    await logAuditEvent(user.id, "shop.order_fulfilled", "shop_order", orderId);
  }
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/orders");
  return { ok: true };
}

export interface RefundInput {
  orderId: string;
  /** Chosen once per refund form, and kept for retries. */
  requestKey: string;
  /** Cents, or null for everything that is left. Ignored for a cancellation. */
  amountCents: number | null;
  reason: string;
  cancel: boolean;
}

/**
 * Asks Stripe to refund part or all of a paid order, or cancels an
 * unfulfilled one with a full refund of what's left. Safe to retry with the
 * same requestKey: the database returns the first request, and Stripe sees
 * the same idempotency key, so the buyer is refunded once.
 */
export async function refundOrder(input: RefundInput): Promise<Result> {
  const { orderId, requestKey, amountCents, cancel } = input ?? ({} as RefundInput);
  if (typeof orderId !== "string" || !UUID.test(orderId)) return { ok: false, error: "Order not found" };
  if (typeof requestKey !== "string" || !UUID.test(requestKey)) return { ok: false, error: "Reload the page and try again" };
  if (amountCents !== null && (!Number.isSafeInteger(amountCents) || amountCents <= 0)) {
    return { ok: false, error: "Enter an amount above $0" };
  }
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length > REFUND_REASON_MAX) return { ok: false, error: `Keep the reason under ${REFUND_REASON_MAX} characters` };

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to refund this order" };
  if (!(await withinLimit("refundPerUser", user.id))) return { ok: false, error: TOO_MANY };

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("nexgigs_shop_order_refund_request", {
    p_actor_id: user.id,
    p_actor: "seller",
    p_order_id: orderId,
    p_idempotency_key: requestKey,
    p_amount_cents: cancel ? null : amountCents,
    p_reason: reason || null,
    p_cancel: Boolean(cancel),
  });
  if (error) return { ok: false, error: sqlError("shop-orders.refund-request", error) };

  const request = (data ?? {}) as ActionJson;
  if (!request.refund_id || !request.amount_cents) {
    return { ok: false, error: safeError("shop-orders.refund-request", "empty result") };
  }
  // A retry of a request Stripe already answered.
  if (request.status === "succeeded") return { ok: true, message: "This refund was already sent." };
  if (request.status === "failed") return { ok: false, error: "Stripe declined this refund. Start a new one, or contact support." };
  if (!request.payment_intent_id) return { ok: false, error: "This payment can't be refunded from here. Contact support." };
  // The same key always replays the first request, whose amount Stripe has
  // already seen. If the seller changed the amount before retrying, say so
  // rather than quietly sending the old one.
  if (!cancel && amountCents !== null && request.amount_cents !== amountCents) {
    return {
      ok: false,
      error: `A ${formatCents(request.amount_cents)} refund is already in progress. Set the amount back to ${formatCents(request.amount_cents)} to finish it, or reload the page to start a new one.`,
    };
  }

  let stripeRefund: { id: string; status: string | null };
  try {
    stripeRefund = await stripe.refunds.create({
      payment_intent: request.payment_intent_id,
      amount: request.amount_cents,
      reverse_transfer: true,
      refund_application_fee: true,
      metadata: { nexgigs_order_id: orderId, nexgigs_refund_id: request.refund_id },
    }, { idempotencyKey: `nexgigs-shop-refund-${request.refund_id}` });
  } catch (stripeError) {
    const e = stripeError as { type?: string; code?: string };
    // Stripe answered no: record it so the amount can be refunded another way.
    if (e?.type === "StripeInvalidRequestError" || e?.type === "StripeCardError") {
      await admin.rpc("nexgigs_shop_order_refund_result", {
        p_refund_id: request.refund_id, p_status: "failed", p_stripe_refund_id: null,
        p_failure_reason: e.code ?? e.type,
      });
      safeError("shop-orders.refund-stripe", stripeError);
      return { ok: false, error: "Stripe couldn't make this refund. Contact NexGigs support and we'll sort it out." };
    }
    // No answer (network, timeout): the request stays open and the same
    // form can retry it under the same key.
    return { ok: false, error: safeError("shop-orders.refund-stripe", stripeError, "Couldn't reach Stripe. Try again in a moment.") };
  }

  const outcome = refundOutcome(stripeRefund.status);
  const refundId = request.refund_id;
  const recordResult = () => admin.rpc("nexgigs_shop_order_refund_result", {
    p_refund_id: refundId,
    p_status: outcome,
    p_stripe_refund_id: outcome === "succeeded" ? stripeRefund.id : null,
    p_failure_reason: outcome === "failed" ? `stripe_status_${stripeRefund.status ?? "unknown"}` : null,
  });
  // One quick retry: recording the result is safe to repeat.
  let { data: resultData, error: resultError } = await recordResult();
  if (resultError) ({ data: resultData, error: resultError } = await recordResult());
  if (resultError && outcome !== "failed") {
    // Stripe has the refund but the order doesn't show it yet. Keep the form's
    // key: tapping again replays the same Stripe refund (no second refund)
    // and records it. charge.refunded catches the ledger up meanwhile.
    safeError("shop-orders.refund-result", resultError);
    return { ok: false, error: "Stripe accepted the refund, but we couldn't save it on the order yet. Tap Refund again to finish. The buyer won't be refunded twice." };
  }
  if (resultError) safeError("shop-orders.refund-result", resultError);
  if (outcome === "failed") {
    return { ok: false, error: "Stripe declined this refund. Contact NexGigs support and we'll sort it out." };
  }

  const result = (resultData ?? {}) as ActionJson;
  const amount = formatCents(request.amount_cents);
  if (result.cancelled) {
    const title = await orderTitle(orderId);
    await tellBuyer(request.buyer_id, orderId, "Order cancelled",
      `The seller cancelled ${title}. ${amount} is being refunded to your card.`, "refunds");
    await logAuditEvent(user.id, "shop.order_cancelled", "shop_order", orderId, { amount_cents: request.amount_cents });
  } else {
    await logAuditEvent(user.id, "shop.order_refund_requested", "shop_order", orderId, { amount_cents: request.amount_cents });
  }
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/orders");
  return {
    ok: true,
    message: result.cancelled
      ? `Order cancelled. ${amount} is on its way back to the buyer.`
      : `${amount} is on its way back to the buyer. Refunds usually reach their card in 5–10 business days.`,
  };
}

export interface ReviewInput {
  orderId: string;
  /** 1 to 5 stars. */
  rating: number;
  comment: string;
}

/**
 * The buyer's review of a fulfilled order, or a change to it. Reviews are
 * public on the listing and the seller's storefront.
 */
export async function submitOrderReview(input: ReviewInput): Promise<Result> {
  const { orderId, rating } = input ?? ({} as ReviewInput);
  if (typeof orderId !== "string" || !UUID.test(orderId)) return { ok: false, error: "Order not found" };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { ok: false, error: "Pick from 1 to 5 stars" };
  const comment = typeof input.comment === "string" ? input.comment.trim() : "";
  if (comment.length > REVIEW_COMMENT_MAX) {
    return { ok: false, error: `Keep your review under ${REVIEW_COMMENT_MAX.toLocaleString("en-US")} characters` };
  }
  if (comment && moderateContent(comment).blocked) {
    return { ok: false, error: "Your review includes words NexGigs doesn't allow. Edit it and try again." };
  }

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to leave a review" };
  if (!(await withinLimit("reviewPerUser", user.id))) return { ok: false, error: TOO_MANY };

  const { data, error } = await supabase.rpc("nexgigs_shop_order_review_submit", {
    p_order_id: orderId, p_rating: rating, p_comment: comment || null,
  });
  if (error) return { ok: false, error: sqlError("shop-orders.review", error) };

  const result = (data ?? {}) as { outcome?: "created" | "updated"; seller_id?: string };
  if (result.outcome === "created" && result.seller_id) {
    const title = await orderTitle(orderId);
    try {
      await sendNotification({
        userId: result.seller_id, type: "review", title: `New ${rating}-star review`,
        body: `A buyer reviewed ${title}.`, link: orderLink(orderId, "review"),
      });
    } catch (notifyError) {
      safeError("shop-orders.review-notify", notifyError);
    }
  }
  await logAuditEvent(user.id, "shop.order_reviewed", "shop_order", orderId, { rating });
  revalidatePath(`/orders/${orderId}`);
  return { ok: true, message: result.outcome === "updated" ? "Review updated." : "Thanks for your review." };
}
