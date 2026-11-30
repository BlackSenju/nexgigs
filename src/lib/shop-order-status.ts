// What a shop order's status means, in words the buyer and seller see.
// Kept literal: it only states what Stripe has confirmed, and never implies
// NexGigs holds funds or guarantees delivery.

export type PaymentStatus =
  | "awaiting_payment" | "paid" | "failed" | "expired" | "cancelled" | "refunded" | "partially_refunded";
export type OrderDisputeStatus = "none" | "open" | "won" | "lost";
export type OrderRole = "buyer" | "seller";

export interface OrderStatusInput {
  payment_status: PaymentStatus;
  dispute_status: OrderDisputeStatus;
  needs_review: boolean;
  checkout_expires_at: string;
  total_cents: number;
  refunded_cents: number;
  fulfillment_method?: string;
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
  if (order.needs_review && !["refunded", "partially_refunded"].includes(order.payment_status)) {
    return {
      label: "Payment under review",
      detail: "Stripe reported a payment that doesn't match this order, so it's being checked before anything is fulfilled.",
      tone: "warning",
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
