// How a hirer's applicant list is ordered. Pro and Elite giggers are listed
// first by default: that is the placement those plans sell (owner, Dec 4).
// "Best rated" ignores plans entirely, so a hirer can always put reviews first.

export type ApplicantSort = "recommended" | "best_rated";

/** Gigger plans that buy placement. Business plans are for hiring, not applying. */
const GIGGER_PLAN_RANK: Record<string, number> = { elite: 0, pro: 1 };

export function giggerPlanRank(plan: string | null | undefined): number {
  return GIGGER_PLAN_RANK[plan ?? ""] ?? 2;
}

/**
 * Instant Match points for a gigger's plan, out of about 100. Enough to break
 * close calls, not enough to outrank a clearly better fit; the match reason
 * says so, so the lift is never hidden.
 */
export function giggerPlanPoints(plan: string | null | undefined): number {
  if (plan === "elite") return 10;
  if (plan === "pro") return 5;
  return 0;
}

/** "Elite" or "Pro" for a badge, or null for a free gigger. */
export function giggerPlanLabel(plan: string | null | undefined): "Elite" | "Pro" | null {
  if (plan === "elite") return "Elite";
  if (plan === "pro") return "Pro";
  return null;
}

export interface RankableApplicant {
  plan: string | null;
  averageRating: number;
  totalRatings: number;
  createdAt: string;
}

const newestFirst = (a: RankableApplicant, b: RankableApplicant) =>
  Date.parse(b.createdAt) - Date.parse(a.createdAt);

/** A new, sorted copy: the list passed in is left as it is. */
export function sortApplicants<T extends RankableApplicant>(apps: readonly T[], sort: ApplicantSort): T[] {
  if (sort === "best_rated") {
    return [...apps].sort((a, b) =>
      // Unreviewed giggers go after reviewed ones, then more reviews win a tie.
      (b.totalRatings > 0 ? b.averageRating : -1) - (a.totalRatings > 0 ? a.averageRating : -1)
      || b.totalRatings - a.totalRatings
      || newestFirst(a, b));
  }
  return [...apps].sort((a, b) => giggerPlanRank(a.plan) - giggerPlanRank(b.plan) || newestFirst(a, b));
}
