// A refund Stripe accepted can still fail days later, for example when the
// buyer's card was closed. Stripe then sends refund.failed (and
// refund.updated with status "failed"). This marks our refund record
// failed and flags the order, through nexgigs_shop_order_refund_failed,
// then tells both people and NexGigs.
import type Stripe from "stripe";
import { formatCents } from "@/lib/shop-order-status";
import { orderLink } from "@/lib/notification-links";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FAILURE_EVENTS = new Set(["refund.failed", "refund.updated", "charge.refund.updated"]);

export interface RefundFailure {
  /** Our refund record, from the metadata the refund action sets. */
  refundId: string | null;
  stripeRefundId: string;
  reason: string | null;
}

/** The failed shop refund an event reports, or null when it isn't one. */
export function refundFailureFromEvent(event: Stripe.Event): RefundFailure | null {
  if (!FAILURE_EVENTS.has(event.type)) return null;
  const refund = event.data.object as Stripe.Refund;
  if (refund?.object !== "refund" || refund.status !== "failed" || typeof refund.id !== "string") return null;
  const refundId = refund.metadata?.nexgigs_refund_id;
  const orderId = refund.metadata?.nexgigs_order_id;
  // Shop refunds always carry both; anything else is a gig or subscription refund.
  if (typeof orderId !== "string" || !UUID.test(orderId)) return null;
  return {
    refundId: typeof refundId === "string" && UUID.test(refundId) ? refundId.toLowerCase() : null,
    stripeRefundId: refund.id,
    reason: refund.failure_reason ?? null,
  };
}

interface FailedResult {
  outcome: "applied" | "unchanged" | "unknown_refund" | "mismatch";
  order_id?: string;
  buyer_id?: string;
  seller_id?: string;
  amount_cents?: number;
  cancels_order?: boolean;
}

export interface RefundFailureDeps {
  markFailed(args: { p_refund_id: string | null; p_stripe_refund_id: string; p_reason: string | null }):
    Promise<{ data: unknown; error: { message: string } | null }>;
  orderTitle(orderId: string): Promise<string | null>;
  notify(input: { userId: string; type: string; title: string; body: string; link: string }): Promise<void>;
  alert(message: string): Promise<void>;
}

/** "handled" when the event was a shop refund failure; "not_shop" otherwise. Throws to have Stripe resend. */
export async function applyShopRefundFailure(event: Stripe.Event, deps: RefundFailureDeps): Promise<"handled" | "not_shop"> {
  const failure = refundFailureFromEvent(event);
  if (!failure) return "not_shop";

  const { data, error } = await deps.markFailed({
    p_refund_id: failure.refundId, p_stripe_refund_id: failure.stripeRefundId, p_reason: failure.reason,
  });
  if (error) throw new Error(`Shop refund failure could not be recorded: ${error.message}`);
  const result = (data ?? {}) as FailedResult;

  if (result.outcome === "mismatch" || result.outcome === "unknown_refund") {
    await deps.alert(`Stripe refund ${failure.stripeRefundId} failed but doesn't match a shop refund (${result.outcome}${result.order_id ? `, order ${result.order_id}` : ""}). Check it in Stripe.`);
    return "handled";
  }
  if (result.outcome !== "applied" || !result.order_id) return "handled";

  const amount = formatCents(result.amount_cents ?? 0);
  // The failure is recorded now, so a resent event would come back
  // "unchanged" and alert nobody: never throw past this point.
  try {
    await deps.alert(`Refund of ${amount} on shop order ${result.order_id} failed after Stripe accepted it (${failure.reason ?? "no reason given"}). The order is flagged; get the buyer their money another way.`);
  } catch (alertError) {
    console.error("Refund failure alert failed", result.order_id, alertError instanceof Error ? alertError.message : alertError);
  }

  // The flag and the alert are what matter; a missed notification must not
  // make Stripe resend an event that is already recorded.
  try {
    const title = (await deps.orderTitle(result.order_id)) ?? "your order";
    // Opens on the refunds list, where the one that didn't go through is shown.
    const link = orderLink(result.order_id, "refunds");
    if (result.buyer_id) {
      await deps.notify({
        userId: result.buyer_id, type: "order", link, title: "A refund didn't go through",
        body: `Your card couldn't take back ${amount} for ${title}. NexGigs support is looking into it.`,
      });
    }
    if (result.seller_id) {
      await deps.notify({
        userId: result.seller_id, type: "order", link, title: "A refund didn't go through",
        body: `The ${amount} refund for ${title} bounced back from the buyer's card. NexGigs support is handling it; the order is on hold until then.`,
      });
    }
  } catch (notifyError) {
    console.error("Refund failure notification failed", result.order_id, notifyError instanceof Error ? notifyError.message : notifyError);
  }
  return "handled";
}
