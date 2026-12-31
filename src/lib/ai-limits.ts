// How much of each AI feature a plan includes per day. The server checks
// these before running anything; screens use them only to decide what to
// show. The Plans page (plan-features.ts) must promise the same numbers.

export type AiFeature = "tips" | "rewrite" | "pricing" | "reply" | "matching" | "instant_match" | "listing_draft";

/** No daily limit. */
export const UNLIMITED = Infinity;

// The listing helper: a draft of a shop item or gig from one line. Proposed,
// not yet confirmed by the owner: free on every plan, 3 a day. Plans that
// promise "Unlimited AI features" have no limit on it, like every other AI feature.
const LISTING_DRAFTS = 3;

const LIMITS: Record<string, Record<AiFeature, number>> = {
  free: { tips: 3, rewrite: 1, pricing: 0, reply: 0, matching: 0, instant_match: 1, listing_draft: LISTING_DRAFTS },
  pro: { tips: 10, rewrite: UNLIMITED, pricing: 3, reply: 0, matching: 0, instant_match: 5, listing_draft: LISTING_DRAFTS },
  elite: { tips: UNLIMITED, rewrite: UNLIMITED, pricing: UNLIMITED, reply: UNLIMITED, matching: 5, instant_match: UNLIMITED, listing_draft: UNLIMITED },
  business_starter: { tips: 5, rewrite: 3, pricing: 1, reply: 0, matching: 0, instant_match: UNLIMITED, listing_draft: LISTING_DRAFTS },
  business_growth: { tips: UNLIMITED, rewrite: UNLIMITED, pricing: UNLIMITED, reply: UNLIMITED, matching: UNLIMITED, instant_match: UNLIMITED, listing_draft: UNLIMITED },
  enterprise: { tips: UNLIMITED, rewrite: UNLIMITED, pricing: UNLIMITED, reply: UNLIMITED, matching: UNLIMITED, instant_match: UNLIMITED, listing_draft: UNLIMITED },
};

const NAMES: Record<AiFeature, string> = {
  tips: "AI assists",
  rewrite: "AI rewrites",
  pricing: "AI pricing suggestions",
  reply: "AI reply suggestions",
  matching: "AI job matches",
  instant_match: "Instant Matches",
  listing_draft: "listing drafts",
};

/** The cheapest plan with the feature, for members whose plan has none of it. */
const COMES_WITH: Partial<Record<AiFeature, string>> = {
  pricing: "Pro",
  reply: "Elite",
  matching: "Elite",
};

/** Uses a day for this plan. An unknown plan gets what free members get. */
export function aiLimit(tier: string | null | undefined, feature: AiFeature): number {
  const plan = tier && Object.hasOwn(LIMITS, tier) ? tier : "free";
  return LIMITS[plan][feature];
}

export function planHasAi(tier: string | null | undefined, feature: AiFeature): boolean {
  return aiLimit(tier, feature) > 0;
}

/** Why the server said no: the plan doesn't have it, or today's are used up. */
export function aiLimitMessage(feature: AiFeature, limit: number): string {
  if (limit === 0) return `${NAMES[feature]} come with ${COMES_WITH[feature] ?? "a paid plan"}.`;
  return `You've used all your ${NAMES[feature]} for today (${limit}). Upgrade for more, or try again tomorrow.`;
}

/** Business plans, the ones made for hiring. */
export function isBusinessPlan(tier: string | null | undefined): boolean {
  return tier === "business_starter" || tier === "business_growth" || tier === "enterprise";
}
