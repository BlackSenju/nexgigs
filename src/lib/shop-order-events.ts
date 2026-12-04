// Maps Stripe webhook events onto the shop order ledger. The state machine
// itself lives in SQL (nexgigs_shop_order_apply_stripe_event), which records
// each Stripe event ID once; this module only translates and follows up.
import type Stripe from "stripe";
import { orderLink, type OrderSection } from "@/lib/notification-links";

export type ShopPaymentActionName = "paid" | "payment_failed" | "expired" | "refund" | "dispute";
export type DisputeStatus = "open" | "won" | "lost";

export interface ShopPaymentAction {
  action: ShopPaymentActionName;
  orderId: string | null;
  sessionId: string | null;
  paymentIntentId: string | null;
  amountCents: number | null;
  currency: string | null;
  refundedCents: number | null;
  disputeStatus: DisputeStatus | null;
}

interface ApplyResult {
  outcome: "applied" | "ignored" | "mismatch" | "duplicate" | "unknown_order" | "retry";
  order_id?: string;
  buyer_id?: string;
  seller_id?: string;
  from_status?: string;
  to_status?: string;
}

export interface ShopEventDeps {
  applyEvent(args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }>;
  retrievePaymentIntentMetadata(id: string): Promise<Record<string, string> | null>;
  orderTitle(orderId: string): Promise<string | null>;
  notify(input: { userId: string; type: string; title: string; body: string; link: string }): Promise<void>;
  alert(message: string): Promise<void>;
}

/**
 * "handled": a shop event, fully dealt with (including duplicates), so the
 * webhook stops there. "not_shop": leave it to the other handlers.
 * "retry": ask Stripe to send it again.
 */
export type ShopEventResult = "handled" | "not_shop" | "retry";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function orderIdFrom(metadata: Stripe.Metadata | null | undefined): string | null {
  if (metadata?.nexgigs_type !== "shop_purchase") return null;
  const id = metadata.nexgigs_order_id;
  return typeof id === "string" && UUID.test(id) ? id.toLowerCase() : null;
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

const SESSION_ACTIONS: Partial<Record<Stripe.Event.Type, ShopPaymentActionName>> = {
  "checkout.session.completed": "paid",
  "checkout.session.async_payment_succeeded": "paid",
  "checkout.session.async_payment_failed": "payment_failed",
  "checkout.session.expired": "expired",
};

function disputeStatus(event: Stripe.Event, dispute: Stripe.Dispute): DisputeStatus | null {
  if (event.type === "charge.dispute.created") return "open";
  if (event.type !== "charge.dispute.closed") return null;
  if (dispute.status === "lost") return "lost";
  // An inquiry closed without a chargeback ends in the seller's favour.
  if (dispute.status === "won" || dispute.status === "warning_closed") return "won";
  return null;
}

/** The shop meaning of a Stripe event, or null when it isn't about a shop order. */
export function shopActionFromEvent(event: Stripe.Event): ShopPaymentAction | null {
  const empty = {
    orderId: null, sessionId: null, paymentIntentId: null, amountCents: null,
    currency: null, refundedCents: null, disputeStatus: null,
  };

  const sessionAction = SESSION_ACTIONS[event.type];
  if (sessionAction) {
    const session = event.data.object as Stripe.Checkout.Session;
    const orderId = orderIdFrom(session.metadata);
    if (!orderId) return null;
    // A completed session with a delayed payment method pays later, in
    // checkout.session.async_payment_succeeded.
    if (event.type === "checkout.session.completed" && session.payment_status !== "paid") return null;
    return {
      ...empty,
      action: sessionAction,
      orderId,
      sessionId: session.id,
      paymentIntentId: idOf(session.payment_intent),
      amountCents: session.amount_total,
      currency: session.currency,
    };
  }

  if (event.type === "charge.refunded") {
    const charge = event.data.object as Stripe.Charge;
    const paymentIntentId = idOf(charge.payment_intent);
    if (!paymentIntentId) return null;
    return {
      ...empty, action: "refund", orderId: orderIdFrom(charge.metadata), paymentIntentId,
      refundedCents: charge.amount_refunded,
    };
  }

  if (event.type === "charge.dispute.created" || event.type === "charge.dispute.closed") {
    const dispute = event.data.object as Stripe.Dispute;
    const status = disputeStatus(event, dispute);
    const paymentIntentId = idOf(dispute.payment_intent);
    if (!status || !paymentIntentId) return null;
    return { ...empty, action: "dispute", paymentIntentId, disputeStatus: status };
  }

  return null;
}

function rpcArgs(event: Stripe.Event, action: ShopPaymentAction) {
  return {
    p_event_id: event.id,
    p_event_type: event.type,
    p_action: action.action,
    p_order_id: action.orderId,
    p_session_id: action.sessionId,
    p_payment_intent_id: action.paymentIntentId,
    p_amount_cents: action.amountCents,
    p_currency: action.currency,
    p_refunded_cents: action.refundedCents,
    p_dispute_status: action.disputeStatus,
  };
}

async function apply(deps: ShopEventDeps, event: Stripe.Event, action: ShopPaymentAction) {
  const { data, error } = await deps.applyEvent(rpcArgs(event, action));
  // Thrown so the webhook answers 500 and Stripe retries.
  if (error) throw new Error(`Shop order event failed: ${error.message}`);
  return data as ApplyResult;
}

const MESSAGES: Record<string, { buyer?: [string, string]; seller?: [string, string] }> = {
  paid: {
    buyer: ["Payment confirmed", "Your payment for {title} went through."],
    seller: ["New paid order", "{title} was just paid for. Open the order to see who bought it."],
  },
  refunded: {
    buyer: ["Refund issued", "Your payment for {title} was refunded."],
    seller: ["Order refunded", "The order for {title} was refunded."],
  },
  partially_refunded: {
    buyer: ["Partial refund issued", "Part of your payment for {title} was refunded."],
    seller: ["Order partly refunded", "Part of the order for {title} was refunded."],
  },
};

/**
 * Where each person lands when they tap the notification: a new sale opens on
 * the seller's buttons, a refund on the refunds list.
 */
function sectionFor(toStatus: string, role: "buyer" | "seller"): OrderSection | undefined {
  if (toStatus === "paid") return role === "seller" ? "actions" : undefined;
  return "refunds";
}

async function notifyParties(deps: ShopEventDeps, result: ApplyResult) {
  // A status change always tells both sides. So does a second partial refund:
  // the label stays "partially_refunded", but the ledger only answers
  // "applied" when the refunded total went up, so this is new money back.
  const changed = result.to_status !== result.from_status || result.to_status === "partially_refunded";
  const toStatus = result.to_status && changed ? result.to_status : undefined;
  const messages = toStatus ? MESSAGES[toStatus] : undefined;
  if (!toStatus || !messages || !result.order_id) return;
  const title = (await deps.orderTitle(result.order_id)) ?? "your order";
  const parties = [["buyer", result.buyer_id, messages.buyer], ["seller", result.seller_id, messages.seller]] as const;
  for (const [role, userId, message] of parties) {
    if (!userId || !message) continue;
    await deps.notify({
      userId, type: "order", title: message[0], body: message[1].replace("{title}", title),
      link: orderLink(result.order_id, sectionFor(toStatus, role)),
    });
  }
}

export async function applyShopStripeEvent(event: Stripe.Event, deps: ShopEventDeps): Promise<ShopEventResult> {
  const action = shopActionFromEvent(event);
  if (!action) return "not_shop";

  let result = await apply(deps, event, action);

  // Refunds and disputes identify the payment, not the order. Before the
  // payment is recorded, its metadata says whether it belongs to a shop order.
  if (result.outcome === "unknown_order" && !action.orderId && action.paymentIntentId) {
    const orderId = orderIdFrom(await deps.retrievePaymentIntentMetadata(action.paymentIntentId));
    // A gig or subscription payment: the existing handlers deal with it.
    if (!orderId) return "not_shop";
    result = await apply(deps, event, { ...action, orderId });
  }

  switch (result.outcome) {
    case "retry":
      return "retry";
    case "unknown_order":
    case "duplicate":
    case "ignored":
      // Unknown orders include sessions made by another environment that
      // shares this Stripe account.
      return "handled";
    case "mismatch":
      await deps.alert(`Shop order ${result.order_id} did not match Stripe event ${event.id} (${event.type}); review it in Stripe before fulfilling.`);
      return "handled";
    case "applied":
      // The ledger change is committed; a failed notification must not make
      // Stripe resend an event that will now be skipped as a duplicate.
      try {
        await notifyParties(deps, result);
      } catch (error) {
        console.error("Shop order notification failed", result.order_id, error instanceof Error ? error.message : error);
      }
      if (action.action === "paid" && result.from_status !== "awaiting_payment") {
        await deps.alert(`Shop order ${result.order_id} was paid after it closed (${result.from_status}); check it before fulfilling.`);
      }
      if (action.action === "dispute") {
        await deps.alert(`Payment dispute on shop order ${result.order_id} is now ${action.disputeStatus}.`);
      }
      return "handled";
    default:
      throw new Error(`Unexpected shop order outcome: ${String((result as ApplyResult).outcome)}`);
  }
}
