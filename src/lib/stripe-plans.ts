import "server-only";

import type Stripe from "stripe";
import { isMissingStripeObject, stripe } from "@/lib/stripe";
import { stripePriceIdFor } from "@/lib/subscription-prices";
import { SUBSCRIPTION_TIERS, type SubscriptionTier } from "@/lib/subscription-config";
import { isLate, isPlanTier, type StripePlan } from "@/lib/plan-billing";
import { safeError } from "@/lib/safe-error";

export const PLAN_TIERS = Object.keys(SUBSCRIPTION_TIERS) as SubscriptionTier[];

/**
 * The plan a Stripe price is for. A plan switched in Stripe's portal keeps
 * the metadata of the plan it started as, so the price decides.
 */
function tierForPrice(priceId: string | null): SubscriptionTier | null {
  return priceId ? PLAN_TIERS.find((tier) => stripePriceIdFor(tier) === priceId) ?? null : null;
}

/** The plan that starts when the current phase of a schedule ends, if it's a different one. */
function scheduledTier(schedule: Stripe.Subscription["schedule"], current: SubscriptionTier | null): SubscriptionTier | null {
  if (!schedule || typeof schedule === "string" || schedule.status !== "active") return null;
  const phaseEnd = schedule.current_phase?.end_date;
  const next = schedule.phases.find((phase) => phaseEnd !== undefined && phase.start_date >= phaseEnd);
  const price = next?.items[0]?.price;
  const tier = tierForPrice(typeof price === "string" ? price : price?.id ?? null);
  return tier === current ? null : tier;
}

export function toStripePlan(sub: Stripe.Subscription): StripePlan {
  const item = sub.items.data[0];
  const metaTier = sub.metadata?.nexgigs_tier;
  const tier = tierForPrice(item?.price.id ?? null) ?? (isPlanTier(metaTier) ? metaTier : null);
  // Newer Stripe versions keep the period on the item, older ones on the subscription.
  const end = item?.current_period_end ?? (sub as unknown as { current_period_end?: number }).current_period_end;
  return {
    id: sub.id,
    status: sub.status,
    created: sub.created,
    itemId: item?.id ?? null,
    priceId: item?.price.id ?? null,
    price: (item?.price.unit_amount ?? 0) / 100,
    tier,
    userId: sub.metadata?.nexgigs_user_id ?? null,
    periodEnd: end ? new Date(end * 1000) : null,
    // The portal cancels with either of these, depending on the billing mode.
    cancelAtPeriodEnd: sub.cancel_at_period_end || Boolean(sub.cancel_at),
    nextTier: scheduledTier(sub.schedule, tier),
  };
}

/** Every NexGigs plan this Stripe customer has or had, as Stripe has them now. */
export async function listStripePlans(customerId: string): Promise<StripePlan[]> {
  const { data } = await stripe.subscriptions.list({
    customer: customerId, status: "all", limit: 100, expand: ["data.schedule"],
  });
  return data.map(toStripePlan).filter((plan) => plan.tier !== null);
}

/** The customer a subscription belongs to. Null when it isn't on this Stripe account. */
export async function stripePlanCustomer(subscriptionId: string): Promise<string | null> {
  try {
    const { customer } = await stripe.subscriptions.retrieve(subscriptionId);
    return typeof customer === "string" ? customer : customer.id;
  } catch (error) {
    if (isMissingStripeObject(error)) return null;
    throw error;
  }
}

async function openPlanCheckouts(customerId: string): Promise<Stripe.Checkout.Session[]> {
  const { data } = await stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 100 });
  return data.filter((session) => session.mode === "subscription");
}

/**
 * Closes plan checkouts this customer left open, so an old tab can't start
 * a second plan. Throws if one can't be closed (it may just have been paid).
 */
export async function closeOpenPlanCheckouts(customerId: string): Promise<void> {
  for (const session of await openPlanCheckouts(customerId)) await stripe.checkout.sessions.expire(session.id);
}

/**
 * For two tabs that start a checkout at the same moment: keeps one of them
 * and closes the rest. Both tabs pick the same one. True when it's this one.
 */
export async function keepOneCheckout(customerId: string, sessionId: string): Promise<boolean> {
  const open = (await openPlanCheckouts(customerId)).map((session) => session.id).sort();
  if (open.length < 2) return true;
  for (const id of open.slice(1)) {
    // The other tab may have closed it already.
    await stripe.checkout.sessions.expire(id).catch((error) => safeError("plans.keepOneCheckout", error, ""));
  }
  return open[0] === sessionId;
}

/**
 * Makes the card that pays a plan's next bill the plan's own card. Without
 * this, paying a late bill with a new card leaves the old one on the plan,
 * and next month fails again.
 */
export async function keepPayingCard(subscriptionId: string): Promise<void> {
  await stripe.subscriptions.update(subscriptionId, {
    payment_settings: { save_default_payment_method: "on_subscription" },
  });
}

/**
 * Ends a plan. Paid up: at the end of the month already paid for. Behind on
 * payment: now, and the unpaid bill is dropped, so someone who cancelled is
 * never charged for a month they didn't want.
 */
export async function endStripePlan(sub: Stripe.Subscription, metadata?: Record<string, string>): Promise<"now" | "period_end"> {
  // A switch to a cheaper plan that's still to come would block the cancellation.
  if (sub.schedule) {
    await stripe.subscriptionSchedules.release(typeof sub.schedule === "string" ? sub.schedule : sub.schedule.id);
  }
  if (!isLate(sub.status)) {
    await stripe.subscriptions.update(sub.id, { cancel_at_period_end: true, ...(metadata ? { metadata } : {}) });
    return "period_end";
  }
  // The bill goes first: if a step fails, cancelling again picks up from here.
  const { data: unpaid } = await stripe.invoices.list({ subscription: sub.id, status: "open", limit: 100 });
  for (const invoice of unpaid) {
    if (invoice.id) await stripe.invoices.voidInvoice(invoice.id);
  }
  await stripe.subscriptions.cancel(sub.id, { invoice_now: false, prorate: false });
  return "now";
}
