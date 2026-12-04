import { SUBSCRIPTION_TIERS, type SubscriptionTier } from "@/lib/subscription-config";

/**
 * Server-only: the Stripe price to charge for a subscription tier.
 *
 * Price IDs belong to one Stripe account, so each environment can point a
 * tier at its own account's price with STRIPE_PRICE_<TIER> (for example the
 * NexGigs sandbox on Preview). Without a variable the ID in
 * subscription-config is used, which keeps Production exactly as it was.
 */
export function stripePriceEnvName(tier: SubscriptionTier): string {
  return `STRIPE_PRICE_${tier.toUpperCase()}`;
}

export function stripePriceIdFor(
  tier: SubscriptionTier,
  env: Record<string, string | undefined> = process.env,
): string {
  const name = stripePriceEnvName(tier);
  const configured = env[name]?.trim();
  if (!configured) return SUBSCRIPTION_TIERS[tier].stripePriceId;
  if (!configured.startsWith("price_")) {
    throw new Error(`${name} must be a Stripe price ID (price_...)`);
  }
  return configured;
}
