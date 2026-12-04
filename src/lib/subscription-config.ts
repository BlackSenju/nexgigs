/**
 * Stripe subscription configuration for NexGigs.
 * Maps tier names to Stripe price IDs for checkout.
 */

export const SUBSCRIPTION_TIERS = {
  pro: {
    name: "Pro Gigger",
    price: 7.99,
    stripePriceId: "price_1UipH4Ak2q2S7HjBlwxDr81x",
    stripeProductId: "prod_VjBXeP3eTNvPum",
    commission: 0.03,
    features: [
      "Priority placement in search",
      "Instant job alerts",
      "Unlimited portfolio",
      "2% commission (save 33%)",
      "1 boost per month",
    ],
  },
  elite: {
    name: "Elite Gigger",
    price: 14.99,
    stripePriceId: "price_1UipH3Ak2q2S7HjBAKtyd0VS",
    stripeProductId: "prod_VjBYCu8fBUDZGc",
    commission: 0.01,
    features: [
      "Top placement in all searches",
      "0% commission (keep everything)",
      "Elite badge on profile",
      "3 boosts per month",
      "Shop Pro features free",
      "Priority customer support",
    ],
  },
  business_starter: {
    name: "Business Starter",
    price: 29.99,
    stripePriceId: "price_1UipH3Ak2q2S7HjBE2yYudWd",
    stripeProductId: "prod_VjBY62b91oiOV5",
    posterFee: 0.07,
    features: [
      "Company profile page",
      "Unlimited job posting",
      "AI-powered job descriptions",
      "7% service fee",
    ],
  },
  business_growth: {
    name: "Business Growth",
    price: 79.99,
    stripePriceId: "price_1UipH3Ak2q2S7HjBflSv9eif",
    stripeProductId: "prod_VjBYOw4AL9A0ai",
    posterFee: 0.05,
    features: [
      "Unlimited job postings",
      "Talent pool access",
      "Invoice generation",
      "5% service fee",
      "Priority support",
    ],
  },
  enterprise: {
    name: "Enterprise",
    price: 199.99,
    stripePriceId: "price_1UipH3Ak2q2S7HjB6xfaNFI6",
    stripeProductId: "prod_VjBYkqIpofjN5Z",
    posterFee: 0.03,
    features: [
      "Everything in Growth",
      "Dedicated account manager",
      "ATS webhook integration",
      "3% service fee",
      "Private talent pool",
      "Custom branding",
    ],
  },
} as const;

export type SubscriptionTier = keyof typeof SUBSCRIPTION_TIERS;
