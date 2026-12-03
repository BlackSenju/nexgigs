// Maps Stripe webhook events onto gig hires. The state machine lives in SQL
// (nexgigs_gig_apply_stripe_event), which records each Stripe event ID once;
// this module only translates and follows up, like shop-order-events.ts.
import type Stripe from "stripe";

export type GigEventActionName = "paid" | "expired" | "dispute";

export interface GigEventAction {
  action: GigEventActionName;
  hiredJobId: string | null;
  sessionId: string | null;
  paymentIntentId: string | null;
  amountCents: number | null;
}

interface ApplyResult {
  outcome: "applied" | "ignored" | "mismatch" | "duplicate" | "unknown";
  hired_job_id?: string;
  job_id?: string;
  poster_id?: string;
  gigger_id?: string;
  from_status?: string;
  to_status?: string;
  /** The payment the hire has on record, if any. */
  payment_intent_id?: string | null;
}

export interface GigEventDeps {
  applyEvent(args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }>;
  /** The payment's metadata and its charge, which pays the gigger out later. */
  retrievePaymentIntent(id: string): Promise<{ metadata: Record<string, string> | null; chargeId: string | null } | null>;
  gigTitle(jobId: string): Promise<string | null>;
  notify(input: { userId: string; type: string; title: string; body: string; link: string }): Promise<void>;
  alert(message: string): Promise<void>;
  /** Refunds a payment in full; returns the refund's id. */
  refundPayment(paymentIntentId: string, idempotencyKey: string): Promise<string>;
}

/** "handled": a gig hire event, fully dealt with. "not_gig": leave it to the other handlers. */
export type GigEventResult = "handled" | "not_gig";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GIG_HIRE_TYPE = "gig_hire";

export function hiredJobIdFrom(metadata: Stripe.Metadata | Record<string, string> | null | undefined): string | null {
  if (metadata?.nexgigs_type !== GIG_HIRE_TYPE) return null;
  const id = metadata.nexgigs_hired_job_id;
  return typeof id === "string" && UUID.test(id) ? id.toLowerCase() : null;
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

const SESSION_ACTIONS: Partial<Record<Stripe.Event.Type, GigEventActionName>> = {
  "checkout.session.completed": "paid",
  "checkout.session.async_payment_succeeded": "paid",
  // No money came in, so the hire closes like an unpaid checkout.
  "checkout.session.async_payment_failed": "expired",
  "checkout.session.expired": "expired",
};

/** The gig meaning of a Stripe event, or null when it can't be about a hire. */
export function gigActionFromEvent(event: Stripe.Event): GigEventAction | null {
  const sessionAction = SESSION_ACTIONS[event.type];
  if (sessionAction) {
    const session = event.data.object as Stripe.Checkout.Session;
    const hiredJobId = hiredJobIdFrom(session.metadata);
    if (!hiredJobId) return null;
    // A delayed payment method pays later, in async_payment_succeeded.
    if (event.type === "checkout.session.completed" && session.payment_status !== "paid") return null;
    return {
      action: sessionAction, hiredJobId, sessionId: session.id,
      paymentIntentId: idOf(session.payment_intent), amountCents: session.amount_total,
    };
  }

  if (event.type === "charge.dispute.created") {
    const dispute = event.data.object as Stripe.Dispute;
    const paymentIntentId = idOf(dispute.payment_intent);
    if (!paymentIntentId) return null;
    return { action: "dispute", hiredJobId: null, sessionId: null, paymentIntentId, amountCents: null };
  }

  return null;
}

async function apply(deps: GigEventDeps, event: Stripe.Event, action: GigEventAction, chargeId: string | null) {
  const { data, error } = await deps.applyEvent({
    p_event_id: event.id,
    p_event_type: event.type,
    p_action: action.action,
    p_hired_job_id: action.hiredJobId,
    p_session_id: action.sessionId,
    p_payment_intent_id: action.paymentIntentId,
    p_charge_id: chargeId,
    p_amount_cents: action.amountCents,
  });
  // Thrown so the webhook answers 500 and Stripe retries.
  if (error) throw new Error(`Gig hire event failed: ${error.message}`);
  return data as ApplyResult;
}

export function hiredGigLink(hiredJobId: string): string {
  return `/gigs/hired/${hiredJobId}`;
}

async function notifyPaid(deps: GigEventDeps, result: ApplyResult) {
  if (!result.hired_job_id || !result.job_id) return;
  const title = (await deps.gigTitle(result.job_id)) ?? "your gig";
  const link = hiredGigLink(result.hired_job_id);
  if (result.gigger_id) {
    await deps.notify({
      userId: result.gigger_id, type: "hired", title: "You're hired",
      body: `You were hired for ${title}. The payment is in, and it's paid out to you when the job is done.`, link,
    });
  }
  if (result.poster_id) {
    await deps.notify({
      userId: result.poster_id, type: "hired", title: "Payment confirmed",
      body: `Your payment for ${title} went through. Message your gigger to plan the job.`, link,
    });
  }
}

/**
 * A payment the hire didn't take: a checkout paid after it was closed or
 * replaced, or for the wrong amount. Nobody is hired on it, so the money goes
 * straight back. A payment the hire already has on record is never touched.
 */
async function refundStrayPayment(deps: GigEventDeps, event: Stripe.Event, action: GigEventAction, result: ApplyResult) {
  const paymentIntentId = action.paymentIntentId;
  if (action.action !== "paid" || !paymentIntentId || result.payment_intent_id === paymentIntentId) {
    await deps.alert(`Gig hire ${result.hired_job_id} did not match Stripe event ${event.id} (${event.type}, hire was ${result.from_status}). Check it in Stripe.`);
    return;
  }
  try {
    const refundId = await deps.refundPayment(paymentIntentId, `nexgigs-gig-stray-refund-${paymentIntentId}`);
    await deps.alert(`Gig hire ${result.hired_job_id} got a payment it couldn't use (${paymentIntentId}, hire was ${result.from_status}). Refunded in full: ${refundId}.`);
  } catch (error) {
    // The event is already recorded, so a Stripe resend would be skipped: say so loudly.
    await deps.alert(`Gig hire ${result.hired_job_id} got a payment it couldn't use (${paymentIntentId}) and the automatic refund failed: `
      + `${error instanceof Error ? error.message : String(error)}. Refund it by hand in Stripe.`);
  }
}

export async function applyGigStripeEvent(event: Stripe.Event, deps: GigEventDeps): Promise<GigEventResult> {
  const action = gigActionFromEvent(event);
  if (!action) return "not_gig";

  let chargeId: string | null = null;
  if (action.action === "dispute") {
    // A dispute names the payment, not the hire: its metadata says whose it is.
    const payment = await deps.retrievePaymentIntent(action.paymentIntentId as string);
    if (!hiredJobIdFrom(payment?.metadata)) return "not_gig";
  } else if (action.action === "paid" && action.paymentIntentId) {
    chargeId = (await deps.retrievePaymentIntent(action.paymentIntentId))?.chargeId ?? null;
  }

  const result = await apply(deps, event, action, chargeId);
  switch (result.outcome) {
    case "unknown":
      // Includes hires made by another environment sharing this Stripe account.
    case "duplicate":
    case "ignored":
      return "handled";
    case "mismatch":
      await refundStrayPayment(deps, event, action, result);
      return "handled";
    case "applied":
      if (action.action === "paid" && result.to_status === "active") {
        // The hire is committed; a failed notification must not make Stripe
        // resend an event that will now be skipped as a duplicate.
        try {
          await notifyPaid(deps, result);
        } catch (error) {
          console.error("Gig hire notification failed", result.hired_job_id, error instanceof Error ? error.message : error);
        }
      }
      if (action.action === "dispute") {
        await deps.alert(result.to_status === "problem"
          ? `Payment dispute on gig hire ${result.hired_job_id}. The payout is on hold in the admin Gig problems tab.`
          : `Payment dispute on gig hire ${result.hired_job_id}, which was already ${result.from_status}. Answer it in Stripe.`);
      }
      return "handled";
    default:
      throw new Error(`Unexpected gig hire outcome: ${String((result as ApplyResult).outcome)}`);
  }
}
