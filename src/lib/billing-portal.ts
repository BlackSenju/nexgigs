import "server-only";

import { stripe } from "@/lib/stripe";
import { PLAN_TIERS } from "@/lib/stripe-plans";
import { stripePriceIdFor } from "@/lib/subscription-prices";
import { LIVE_SITE_URL } from "@/lib/site-url";

/** Change this when the settings below change, so Stripe gets a new set. */
const SETTINGS_VERSION = "1";
const LABEL = "nexgigs_portal";

type PortalFlow = NonNullable<NonNullable<Parameters<typeof stripe.billingPortal.sessions.create>[0]>["flow_data"]>;

let cached: { key: string; id: Promise<string> } | null = null;

/** Stripe wants the plans grouped by product. */
async function planProducts(prices: readonly string[]) {
  const found = await Promise.all(prices.map((id) => stripe.prices.retrieve(id)));
  const byProduct = found.reduce((map, price) => {
    const product = typeof price.product === "string" ? price.product : price.product.id;
    return new Map(map).set(product, [...(map.get(product) ?? []), price.id]);
  }, new Map<string, string[]>());
  return Array.from(byProduct, ([product, ids]) => ({ product, prices: ids }));
}

/**
 * NexGigs' own settings for Stripe's billing page, made once per Stripe
 * account and found again by label. They're kept apart from the account's
 * default ones, which another product may use.
 *
 * A pricier plan starts now and charges the difference for the rest of the
 * month; a cheaper one, or a cancellation, waits for the paid month to end.
 */
async function findOrCreateSettings(key: string, prices: readonly string[]): Promise<string> {
  const { data } = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const existing = data.find((settings) => settings.metadata?.[LABEL] === key);
  if (existing) return existing.id;
  const created = await stripe.billingPortal.configurations.create({
    name: "NexGigs plans",
    metadata: { [LABEL]: key },
    business_profile: {
      headline: "Manage your NexGigs plan",
      privacy_policy_url: `${LIVE_SITE_URL}/privacy`,
      terms_of_service_url: `${LIVE_SITE_URL}/terms`,
    },
    features: {
      customer_update: { enabled: true, allowed_updates: ["address", "email"] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: "at_period_end" },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ["price"],
        proration_behavior: "always_invoice",
        schedule_at_period_end: { conditions: [{ type: "decreasing_item_amount" }] },
        products: await planProducts(prices),
      },
    },
  });
  return created.id;
}

function portalSettings(): Promise<string> {
  const prices = PLAN_TIERS.map((tier) => stripePriceIdFor(tier));
  // Stripe labels hold 500 characters; five price ids fit well within that.
  const key = [SETTINGS_VERSION, ...prices].join(",");
  if (cached?.key !== key) {
    const id = findOrCreateSettings(key, prices);
    // A failure isn't remembered, so the next try starts over.
    id.catch(() => { cached = null; });
    cached = { key, id };
  }
  return cached!.id;
}

/** A link to Stripe's billing page: its home, or straight to one step. */
export async function billingPortalUrl(
  customerId: string,
  returnUrl: string,
  flow?: PortalFlow,
): Promise<string> {
  const session = await stripe.billingPortal.sessions.create({
    customer: customerId,
    configuration: await portalSettings(),
    return_url: returnUrl,
    ...(flow ? { flow_data: { ...flow, after_completion: { type: "redirect", redirect: { return_url: returnUrl } } } } : {}),
  });
  return session.url;
}
