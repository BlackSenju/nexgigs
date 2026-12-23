// Earnings goals and the numbers behind the dashboard's goal card. Money
// counts on the day a gig was finished, in the member's own time zone.

export type Period = "daily" | "weekly" | "monthly";
export type EarningsGoals = Record<Period, number>;

export const PERIODS: readonly Period[] = ["daily", "weekly", "monthly"];
export const DEFAULT_GOALS: EarningsGoals = { daily: 50, weekly: 300, monthly: 1000 };
/** Matches the check in 20261225000000_plan_features.sql. */
export const MAX_GOAL = 100_000;
/** Days back a streak is counted. */
export const STREAK_DAYS = 30;

/** Setting your own goals comes with the gigger plans. */
export function canSetGoals(tier: string | null | undefined): boolean {
  return tier === "pro" || tier === "elite";
}

/** The goals as whole dollars, or what to fix. */
export function readGoals(input: Record<Period, unknown>): { goals: EarningsGoals } | { error: string } {
  const values = PERIODS.map((period) => [period, Number(input?.[period])] as const);
  const bad = values.some(([, value]) => !Number.isInteger(value) || value < 1 || value > MAX_GOAL);
  if (bad) return { error: `Use whole dollars from $1 to $${MAX_GOAL.toLocaleString("en-US")} for each goal.` };
  return { goals: Object.fromEntries(values) as EarningsGoals };
}

/** Midnight at the start of today, this week (Sunday) and this month. */
export function periodStarts(now: Date): Record<Period, Date> {
  const [year, month, day] = [now.getFullYear(), now.getMonth(), now.getDate()];
  return {
    daily: new Date(year, month, day),
    weekly: new Date(year, month, day - now.getDay()),
    monthly: new Date(year, month, 1),
  };
}

export interface FinishedGig {
  agreed_price: number | string | null;
  completed_at: string | null;
}

export function earnedSince(gigs: readonly FinishedGig[], since: Date): number {
  return gigs
    .filter((gig) => gig.completed_at !== null && new Date(gig.completed_at) >= since)
    .reduce((sum, gig) => sum + Number(gig.agreed_price ?? 0), 0);
}

/** Days in a row with a finished gig. Today not having one yet doesn't break it. */
export function streakDays(gigs: readonly FinishedGig[], now: Date): number {
  const days = new Set(gigs.flatMap((gig) => (gig.completed_at ? [new Date(gig.completed_at).toDateString()] : [])));
  const worked = Array.from({ length: STREAK_DAYS }, (_, i) =>
    days.has(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i).toDateString()));
  const run = worked[0] ? worked : worked.slice(1);
  const firstMiss = run.indexOf(false);
  return firstMiss === -1 ? run.length : firstMiss;
}
