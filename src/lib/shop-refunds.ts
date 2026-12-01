// Refund rules shared by the seller's refund form and the server action.
// The database (20261207000000_shop_order_seller_actions.sql) re-checks all
// of this under a lock; these only give the seller a clear answer first.

export const REFUND_REASON_MAX = 500;

export interface RefundRow {
  amount_cents: number;
  status: "requested" | "succeeded" | "failed";
}

/**
 * What the seller can still refund: the total, minus what Stripe has
 * refunded or accepted, minus refunds still waiting on Stripe. Matches
 * nexgigs_shop_order_refund_committed.
 */
export function refundableCents(totalCents: number, refundedCents: number, refunds: RefundRow[]): number {
  const sum = (status: RefundRow["status"]) =>
    refunds.filter((r) => r.status === status).reduce((total, r) => total + r.amount_cents, 0);
  return Math.max(0, totalCents - Math.max(refundedCents, sum("succeeded")) - sum("requested"));
}

export type AmountResult = { ok: true; cents: number } | { ok: false; error: string };

/** Turns what the seller typed ("12", "12.5", "$12.50") into cents. */
export function parseRefundAmount(input: string, maxCents: number): AmountResult {
  const text = input.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { ok: false, error: "Enter an amount like 12.50" };
  const [whole, fraction = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents <= 0) return { ok: false, error: "Enter an amount above $0" };
  if (cents > maxCents) {
    return { ok: false, error: `You can refund up to $${(maxCents / 100).toFixed(2)} on this order` };
  }
  return { ok: true, cents };
}

/**
 * How a Stripe refund's status lands in our records. "pending" means Stripe
 * accepted it and the money is on its way; a later failure arrives as a
 * webhook. Anything else is treated as declined.
 */
export function refundOutcome(stripeStatus: string | null | undefined): "succeeded" | "failed" {
  return stripeStatus === "succeeded" || stripeStatus === "pending" || stripeStatus === "requires_action"
    ? "succeeded" : "failed";
}
