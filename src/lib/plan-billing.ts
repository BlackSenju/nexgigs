/**
 * Rules for paid plans: which Stripe subscription counts, whether its
 * features are on, and what the Plans page says about it. Pure functions,
 * shared by the Stripe webhook, checkout, the daily job and the tests.
 */
import { SUBSCRIPTION_TIERS, type SubscriptionTier } from "@/lib/subscription-config";
import { ENDED_PLAN_STATUSES } from "@/lib/founder-perks";

/** Days a member keeps their plan after a payment fails, while Stripe retries the card. */
export const PAYMENT_GRACE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The parts of a Stripe subscription these rules read. */
export interface StripePlan {
  id: string;
  status: string;
  created: number;
  itemId: string | null;
  priceId: string | null;
  /** In dollars. */
  price: number;
  /** Null when neither its price nor its metadata is one of ours. */
  tier: SubscriptionTier | null;
  userId: string | null;
  periodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  nextTier: SubscriptionTier | null;
}

/** The parts of a nexgigs_subscriptions row these rules read. */
export interface PlanRow {
  tier: string;
  status: string | null;
  stripe_subscription_id: string | null;
  founder_perk: boolean;
  current_period_end: string | null;
  stripe_status: string | null;
  cancel_at_period_end: boolean;
  grace_ends_at: string | null;
  next_tier: string | null;
}

export function isPlanTier(value: unknown): value is SubscriptionTier {
  return typeof value === "string" && Object.hasOwn(SUBSCRIPTION_TIERS, value);
}

export function planName(tier: string): string {
  return isPlanTier(tier) ? SUBSCRIPTION_TIERS[tier].name : "Free";
}

/** A real Stripe subscription id, not an "admin_granted_..." marker. */
export function isStripePlanId(id: string | null | undefined): id is string {
  return typeof id === "string" && id.startsWith("sub_");
}

/** True while a row's Stripe subscription may still bill the member. */
export function stillBills(row: Pick<PlanRow, "stripe_subscription_id" | "status"> | null): boolean {
  return Boolean(row) && isStripePlanId(row!.stripe_subscription_id)
    && !(ENDED_PLAN_STATUSES as readonly string[]).includes(row!.status ?? "");
}

/**
 * Subscriptions that bill, or will once paid. "incomplete" isn't here: its
 * first payment never went through, so it must not replace a plan that works.
 */
const LIVE_RANK: Record<string, number> = { active: 3, trialing: 3, past_due: 2, unpaid: 1, paused: 1 };

export function livePlans(plans: readonly StripePlan[]): StripePlan[] {
  return plans.filter((plan) => plan.tier !== null && plan.status in LIVE_RANK);
}

/** The plan a member is on: a paid-up one first, then the newest. */
export function currentPlan(plans: readonly StripePlan[]): StripePlan | null {
  return [...livePlans(plans)].sort((a, b) =>
    LIVE_RANK[b.status] - LIVE_RANK[a.status] || b.created - a.created)[0] ?? null;
}

export function graceEnd(failedAt: Date): Date {
  return new Date(failedAt.getTime() + PAYMENT_GRACE_DAYS * DAY_MS);
}

/** A payment failed. Stripe says "past_due" while it retries the card and may say "unpaid" after. */
export function isLate(stripeStatus: string): boolean {
  return stripeStatus === "past_due" || stripeStatus === "unpaid";
}

/** What goes in `status`. Every feature check reads it: only "active" turns features on. */
export function accessStatus(stripeStatus: string, graceEndsAt: Date | null, now: Date): string {
  if (stripeStatus === "active" || stripeStatus === "trialing") return "active";
  if (isLate(stripeStatus)) return graceEndsAt === null || now < graceEndsAt ? "active" : "past_due";
  return stripeStatus;
}

export type SwitchCheck =
  | { ok: true; when: "now" | "period_end" }
  | { ok: false; reason: "same" | "late" | "cancelling" | "scheduled" };

/** Whether a member on `current` may move to `next` now, and when it would start. */
export function planSwitch(
  current: { tier: SubscriptionTier; stripeStatus: string; cancelAtPeriodEnd: boolean; nextTier: string | null },
  next: SubscriptionTier,
): SwitchCheck {
  if (current.tier === next) return { ok: false, reason: "same" };
  if (current.stripeStatus !== "active" && current.stripeStatus !== "trialing") return { ok: false, reason: "late" };
  if (current.cancelAtPeriodEnd) return { ok: false, reason: "cancelling" };
  if (current.nextTier) return { ok: false, reason: "scheduled" };
  const pricier = SUBSCRIPTION_TIERS[next].price > SUBSCRIPTION_TIERS[current.tier].price;
  return { ok: true, when: pricier ? "now" : "period_end" };
}

/** Shown when a switch can't start yet. Each says what to do first. */
export const SWITCH_BLOCKED: Record<"same" | "late" | "cancelling" | "scheduled", string> = {
  same: "You're already on this plan.",
  late: "Your last payment didn't go through. Update your card first, then switch plans.",
  cancelling: "Your plan is set to end. Choose Manage billing to keep it, then switch plans.",
  scheduled: "You already have a plan change coming up. Choose Manage billing to undo it first.",
};

/** A member's plan as the Plans page shows it. Dates are ISO. */
export interface MyPlan {
  /** paid: billed by Stripe. founder: Founding free months. granted: added by NexGigs. */
  kind: "free" | "paid" | "founder" | "granted";
  tier: SubscriptionTier | "free";
  state: "on" | "ending" | "changing" | "late" | "paused";
  /** When it renews, ends or changes, whichever `state` says. */
  date: string | null;
  nextTier: SubscriptionTier | null;
}

export const FREE_PLAN: MyPlan = { kind: "free", tier: "free", state: "on", date: null, nextTier: null };

export function toMyPlan(row: PlanRow | null): MyPlan {
  if (!row || !isPlanTier(row.tier)) return FREE_PLAN;
  if (!stillBills(row)) {
    if (row.status !== "active") return FREE_PLAN;
    return {
      ...FREE_PLAN, kind: row.founder_perk ? "founder" : "granted", tier: row.tier, date: row.current_period_end,
    };
  }
  const base = { kind: "paid" as const, tier: row.tier, nextTier: null };
  if (row.status !== "active") return { ...base, state: "paused", date: null };
  if (row.grace_ends_at) return { ...base, state: "late", date: row.grace_ends_at };
  if (row.cancel_at_period_end) return { ...base, state: "ending", date: row.current_period_end };
  if (isPlanTier(row.next_tier)) {
    return { ...base, state: "changing", date: row.current_period_end, nextTier: row.next_tier };
  }
  return { ...base, state: "on", date: row.current_period_end };
}

/** Why this member can't switch plans at the moment, or null when they can. */
export function switchBlockedReason(plan: MyPlan): string | null {
  switch (plan.state) {
    case "late":
    case "paused": return SWITCH_BLOCKED.late;
    case "ending": return SWITCH_BLOCKED.cancelling;
    case "changing": return SWITCH_BLOCKED.scheduled;
    default: return null;
  }
}

export function formatPlanDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
}
