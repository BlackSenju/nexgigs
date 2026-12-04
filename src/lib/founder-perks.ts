/**
 * Founding 100 perk rules: when the free months run, and when a founder may
 * pick or switch their plan. Pure functions, shared by the server actions,
 * the daily job and the tests. The linking itself happens in the database
 * (nexgigs_link_founders), so founder numbers match the welcome email.
 */

/** How long the free plan lasts, counted from launch day. */
export const FOUNDER_PERK_MONTHS = 6;
/** After the first pick, a founder can switch plans once within this many days. */
export const FOUNDER_PLAN_SWITCH_DAYS = 30;

export const FOUNDER_PERK_PLANS = ["pro", "business_starter"] as const;
export type FounderPerkPlan = (typeof FOUNDER_PERK_PLANS)[number];

/** Who each plan is for, in the founder's own terms. */
export const FOUNDER_PERK_PLAN_INFO: Record<FounderPerkPlan, { name: string; forWho: string }> = {
  pro: { name: "Pro Gigger", forWho: "For people who take gigs or sell" },
  business_starter: { name: "Business Starter", forWho: "For businesses that post jobs" },
};

export function isFounderPerkPlan(value: unknown): value is FounderPerkPlan {
  return typeof value === "string" && (FOUNDER_PERK_PLANS as readonly string[]).includes(value);
}

export interface CalendarDate {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
}

/**
 * Launch day from NEXGIGS_LAUNCH_DATE ("YYYY-MM-DD", a Milwaukee calendar
 * date). Anything else counts as not set, so a typo never starts the clock.
 */
export function parseLaunchDate(value: string | undefined | null): CalendarDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((value ?? "").trim());
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The six-month mark: same day of the month, or the month's last day if it has no such day. */
function sixMonthMark(launch: CalendarDate): CalendarDate {
  const zeroBased = launch.month - 1 + FOUNDER_PERK_MONTHS;
  const year = launch.year + Math.floor(zeroBased / 12);
  const month = (zeroBased % 12) + 1;
  return { year, month, day: Math.min(launch.day, daysInMonth(year, month)) };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The last free day, "YYYY-MM-DD": the day before the six-month mark. */
export function perkLastDay(launch: CalendarDate): string {
  const mark = sixMonthMark(launch);
  const last = new Date(Date.UTC(mark.year, mark.month - 1, mark.day) - 24 * 60 * 60 * 1000);
  return `${last.getUTCFullYear()}-${pad(last.getUTCMonth() + 1)}-${pad(last.getUTCDate())}`;
}

/**
 * When the free plan switches off. 06:00 UTC on the six-month mark is just
 * after midnight in Milwaukee in both summer (05:00 UTC) and winter
 * (06:00 UTC), so founders get the whole of their last day.
 */
export function perkEndsAt(launch: CalendarDate): Date {
  const mark = sixMonthMark(launch);
  return new Date(Date.UTC(mark.year, mark.month - 1, mark.day, 6));
}

export interface FounderPlanState {
  plan: FounderPerkPlan | null;
  chosenAt: Date | null;
  switchedAt: Date | null;
  /** Null until launch day is set: the plan runs with no end date. */
  endsAt: Date | null;
}

export type PlanChange =
  | { ok: true; kind: "first" | "switch" | "same" }
  | { ok: false; reason: "ended" | "already_switched" | "too_late" };

/** Whether a founder may pick `next` now. */
export function planChange(state: FounderPlanState, next: FounderPerkPlan, now: Date): PlanChange {
  if (state.endsAt && now >= state.endsAt) return { ok: false, reason: "ended" };
  if (!state.plan) return { ok: true, kind: "first" };
  if (state.plan === next) return { ok: true, kind: "same" };
  if (state.switchedAt) return { ok: false, reason: "already_switched" };
  if (switchDeadline(state.chosenAt) <= now) return { ok: false, reason: "too_late" };
  return { ok: true, kind: "switch" };
}

/** The end of the one-switch window. With no first pick on record, it's already over. */
export function switchDeadline(chosenAt: Date | null): Date {
  return new Date((chosenAt?.getTime() ?? 0) + FOUNDER_PLAN_SWITCH_DAYS * 24 * 60 * 60 * 1000);
}

export interface ExistingSubscription {
  tier: string;
  status: string | null;
  founder_perk: boolean;
  stripe_subscription_id: string | null;
}

/**
 * Plan statuses that mean the Stripe subscription is over for good. Anything
 * else (trialing, past_due, incomplete, unpaid) may still bill, so its row
 * keeps its Stripe id and isn't replaced.
 */
export const ENDED_PLAN_STATUSES = ["cancelled", "canceled", "expired", "incomplete_expired"] as const;

/**
 * The free plan goes on only where it can't take something away: no plan
 * row, an earlier founder row, a paid plan that has ended, or the free tier
 * with no Stripe subscription. A plan someone pays for (even one behind on
 * payment), or one an admin granted, is left alone.
 */
export function mayGrantPerkPlan(existing: ExistingSubscription | null): boolean {
  if (!existing) return true;
  if (existing.founder_perk) return true;
  if (existing.status && (ENDED_PLAN_STATUSES as readonly string[]).includes(existing.status)) return true;
  return existing.stripe_subscription_id === null && (existing.tier === "free" || existing.status === null);
}

/** The same rule as mayGrantPerkPlan, as a PostgREST filter, so the write itself checks the row as it is then. */
export const GRANTABLE_PLAN_FILTER =
  `founder_perk.eq.true,status.in.(${ENDED_PLAN_STATUSES.join(",")}),and(stripe_subscription_id.is.null,or(tier.eq.free,status.is.null))`;
