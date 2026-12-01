// What a shop order's status means, in words the buyer and seller see.
// Kept literal: it only states what Stripe has confirmed, and never implies
// NexGigs holds funds or guarantees delivery.

export type PaymentStatus =
  | "awaiting_payment" | "paid" | "failed" | "expired" | "cancelled" | "refunded" | "partially_refunded";
export type OrderDisputeStatus = "none" | "open" | "won" | "lost";
export type OrderRole = "buyer" | "seller";
export type FulfillmentStatus = "unfulfilled" | "fulfilled" | "cancelled";

export interface OrderStatusInput {
  payment_status: PaymentStatus;
  dispute_status: OrderDisputeStatus;
  needs_review: boolean;
  checkout_expires_at: string;
  total_cents: number;
  refunded_cents: number;
  fulfillment_method?: string;
  fulfillment_status?: FulfillmentStatus;
  /**
   * The amount of the latest refund if it didn't go through (Stripe accepted
   * it, then the buyer's card couldn't take it back). See bouncedRefundCents.
   */
  bounced_refund_cents?: number | null;
}

/**
 * A refund that bounced and hasn't been sorted out: the order is held for
 * NexGigs support (needs_review) and the newest refund failed. Returns its
 * amount, or null. Refunds are compared newest first by created_at.
 */
export function bouncedRefundCents(
  needsReview: boolean,
  refunds: { amount_cents: number; status: string; created_at: string }[],
): number | null {
  if (!needsReview || refunds.length === 0) return null;
  const latest = refunds.reduce((a, b) => (b.created_at > a.created_at ? b : a));
  return latest.status === "failed" ? latest.amount_cents : null;
}

/** The seller's button, and the word for the finished state, per fulfillment method. */
const FULFILLMENT_WORDS: Record<string, { action: string; done: string }> = {
  digital: { action: "Mark as delivered", done: "Delivered" },
  service: { action: "Mark as done", done: "Done" },
  pickup: { action: "Mark as picked up", done: "Picked up" },
  local_delivery: { action: "Mark as delivered", done: "Delivered" },
  shipping: { action: "Mark as shipped", done: "Shipped" },
};
const FULFILLMENT_DEFAULT = { action: "Mark as fulfilled", done: "Fulfilled" };

export const fulfillmentWords = (method: string | undefined) =>
  (method && FULFILLMENT_WORDS[method]) || FULFILLMENT_DEFAULT;

/**
 * Whether the seller can still act on a paid order: mark it fulfilled,
 * refund it, or cancel it. Mirrors the checks in
 * 20261207000000_shop_order_seller_actions.sql; the database has the final say.
 */
export function sellerCanAct(order: OrderStatusInput & { paid_at: string | null }) {
  const open = order.paid_at !== null
    && ["paid", "partially_refunded"].includes(order.payment_status)
    && order.dispute_status !== "open"
    && !order.needs_review
    && order.fulfillment_status !== "cancelled";
  return {
    fulfill: open && order.fulfillment_status === "unfulfilled",
    refund: open,
    cancel: open && order.fulfillment_status === "unfulfilled",
  };
}

export interface OrderStatusCopy {
  label: string;
  detail: string;
  tone: "pending" | "success" | "neutral" | "warning";
  /** Still waiting on Stripe, so the page should check again. */
  pending: boolean;
}

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const formatCents = (cents: number) => money.format(cents / 100);

const NO_PAYMENT = "No payment was taken.";

/** What happens next once an order is paid, for each way it can be fulfilled. */
function paidDetail(method: string | undefined, role: OrderRole, otherParty: string): string {
  const buyer = role === "buyer";
  switch (method) {
    case "pickup":
      return buyer
        ? `Collect it from ${otherParty}'s pickup spot below. Message them to agree a time.`
        : `${otherParty} will collect it from your pickup spot. Message them to agree a time.`;
    case "local_delivery":
      return buyer
        ? `${otherParty} delivers it to the address below and will be in touch about timing.`
        : `Deliver it to the address below. Message ${otherParty} to agree a time.`;
    case "shipping":
      return buyer
        ? `${otherParty} ships it to the address below.`
        : `Ship it to the address below, then send ${otherParty} the tracking number in Messages.`;
    default:
      return buyer
        ? `${otherParty} can see your order now.`
        : `Deliver this order to ${otherParty} as your listing describes. Use Messages if you need details from them.`;
  }
}

export function orderStatusCopy(
  order: OrderStatusInput, role: OrderRole, otherParty: string, now = Date.now(),
): OrderStatusCopy {
  if (order.needs_review && order.bounced_refund_cents) {
    const amount = formatCents(order.bounced_refund_cents);
    // Support finishes it (the database refuses seller refunds while the
    // order is held): a second refund to the same card would bounce too.
    return role === "buyer"
      ? {
        label: "Your refund didn't go through",
        detail: `Stripe couldn't put ${amount} back on your card, usually because it expired or was closed. NexGigs support has been told and will work with you on getting the money back. If your card changed, contact support.`,
        tone: "warning",
        pending: false,
      }
      : {
        label: "A refund didn't go through",
        detail: `Stripe couldn't put ${amount} back on ${otherParty}'s card. NexGigs support has been told and will work out the refund with you both, so don't refund this order again. It stays on hold until support has looked at it.`,
        tone: "warning",
        pending: false,
      };
  }
  if (order.needs_review && !["refunded", "partially_refunded"].includes(order.payment_status)) {
    return {
      label: "Payment under review",
      detail: "Stripe reported a payment that doesn't match this order, so it's being checked before anything is fulfilled.",
      tone: "warning",
      pending: false,
    };
  }
  if (order.fulfillment_status === "cancelled") {
    const refunded = order.payment_status === "refunded";
    return {
      label: "Cancelled",
      detail: refunded
        ? `The order was cancelled and ${formatCents(order.refunded_cents)} was refunded.`
        : "The order was cancelled. The refund is on its way and shows here once Stripe confirms it.",
      tone: "neutral",
      pending: false,
    };
  }
  if (order.fulfillment_status === "fulfilled" && ["paid", "partially_refunded"].includes(order.payment_status)) {
    const partly = order.payment_status === "partially_refunded"
      ? ` ${formatCents(order.refunded_cents)} of ${formatCents(order.total_cents)} was refunded.`
      : "";
    return {
      label: fulfillmentWords(order.fulfillment_method).done,
      detail: (role === "buyer"
        ? `${otherParty} marked this order ${fulfillmentWords(order.fulfillment_method).done.toLowerCase()}. If something's wrong, message them.`
        : `You marked this order ${fulfillmentWords(order.fulfillment_method).done.toLowerCase()}.`) + partly,
      tone: "success",
      pending: false,
    };
  }
  switch (order.payment_status) {
    case "awaiting_payment":
      // Past the checkout window, any payment would already have been confirmed.
      if (Date.parse(order.checkout_expires_at) < now) {
        return { label: "Checkout not completed", detail: "No payment was recorded.", tone: "neutral", pending: false };
      }
      return {
        label: "Waiting for payment",
        detail: "Stripe hasn't confirmed this payment yet. This page checks again for a few minutes.",
        tone: "pending",
        pending: true,
      };
    case "paid":
      return {
        label: "Paid",
        detail: paidDetail(order.fulfillment_method, role, otherParty),
        tone: "success",
        pending: false,
      };
    case "refunded":
      return { label: "Refunded", detail: `${formatCents(order.refunded_cents)} was refunded.`, tone: "neutral", pending: false };
    case "partially_refunded":
      return {
        label: "Partly refunded",
        detail: `${formatCents(order.refunded_cents)} of ${formatCents(order.total_cents)} was refunded.`,
        tone: "neutral",
        pending: false,
      };
    case "failed":
      return { label: "Payment failed", detail: NO_PAYMENT, tone: "warning", pending: false };
    case "expired":
      return { label: "Checkout expired", detail: NO_PAYMENT, tone: "neutral", pending: false };
    case "cancelled":
      return { label: "Checkout cancelled", detail: NO_PAYMENT, tone: "neutral", pending: false };
  }
}

export function disputeNote(status: OrderDisputeStatus): string | null {
  switch (status) {
    case "open": return "A payment dispute is open with the card issuer.";
    case "won": return "A payment dispute was closed in the seller's favour.";
    case "lost": return "A payment dispute was closed in the buyer's favour.";
    default: return null;
  }
}

/**
 * The seller's share of a destination charge: Stripe sends the total minus
 * the NexGigs fee to the seller's account. Shown only for a settled, undisputed
 * payment, since refunds and disputes change it.
 */
export function sellerPayoutCents(order: OrderStatusInput & { platform_fee_cents: number }): number | null {
  if (order.payment_status !== "paid" || order.dispute_status !== "none" || order.needs_review) return null;
  return order.total_cents - order.platform_fee_cents;
}
