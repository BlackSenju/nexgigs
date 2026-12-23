/**
 * What each plan includes, shown on the Plans page and the Business page.
 * Only list what works today: anything else goes in NOT_AVAILABLE_YET, which
 * the Plans page shows apart from the plans, so nobody pays for it.
 */
export const GIGGER_PLANS = {
  free: [
    "Unlimited job applications & posting",
    "Full messaging",
    "Portfolio & shop listings",
    "Keep 100% of what you earn on gigs",
    "AI Profile Builder",
    "3 AI assists per day",
    "1 AI rewrite per day",
    "1 AI Instant Match per day",
    "Distance & Near Me sorting",
    "XP and levels",
  ],
  pro: [
    "Everything in Free",
    "10 AI assists/day + unlimited rewrites",
    "AI Pricing Suggestions (3/day)",
    "Bundle deals & package tiers",
    "Pro badge on profile",
    "Listed ahead of free giggers when you apply",
    "A lift in Instant Match",
    "Instant job alerts",
    "High demand alerts",
    "AI Instant Match (5/day)",
    "Set your own earnings goals",
  ],
  elite: [
    "Everything in Pro",
    "Unlimited AI features",
    "Elite badge on profile",
    "Listed first when you apply",
    "A bigger lift in Instant Match",
    "AI Conversation Assist",
    "AI Job Matching (5/day)",
  ],
} as const;

export const BUSINESS_PLANS = {
  business_starter: [
    "Company profile page",
    "Unlimited job posting",
    "Full messaging with giggers",
    "7% service fee on hires (save 30%)",
    "AI-powered job descriptions",
    "Business badge on listings",
    "Applicant management dashboard",
    "Unlimited AI Instant Match",
  ],
  business_growth: [
    "Everything in Starter",
    "5% service fee (save 50%)",
    "Unlimited AI features",
    "Talent pool (save giggers)",
    "Analytics dashboard",
    "Invoice generation",
  ],
  enterprise: [
    "Everything in Growth",
    "3% service fee (save 70%)",
    "Bulk hiring tools",
  ],
} as const;

/** Planned, but not built: move an item into a plan above only once it works. */
export const NOT_AVAILABLE_YET = {
  gigger: [
    "Open Today posts",
    "Slow-day boosts",
    "Free instant payouts",
    "Yearly tax summary",
    "Priority customer support",
  ],
  business: [
    "Priority support",
    "Dedicated account manager",
    "Custom branding",
    "ATS integration",
  ],
} as const;
