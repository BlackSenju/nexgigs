"use server";

import { createClient } from "@/lib/supabase/server";
import { giggerPlanLabel, giggerPlanPoints } from "@/lib/applicant-order";
import { distanceBand, distanceBandIndex } from "@/lib/distance-band";
import { milesBetween } from "@/lib/gig-feed";
import { claimAiUse, releaseAiUse, type AiUse } from "@/lib/ai-usage";
import { gigAreas, memberAreas } from "@/lib/private-location";
import { withinLimits } from "@/lib/request-limits";
import { safeError } from "@/lib/safe-error";

/**
 * Points for closeness, by distance band (nearest first), never by miles.
 * The score is returned to the poster, so anything finer than the band shown
 * would hand back the distance the band is there to hide.
 */
const BAND_POINTS = [20, 16, 12, 6] as const;

interface MatchResult {
  id: string;
  first_name: string;
  last_initial: string;
  avatar_url: string | null;
  city: string;
  state: string;
  bio: string | null;
  gigs_completed: number;
  average_rating: number;
  total_ratings: number;
  /** "1–3 mi" and the like, between approximate areas; null when either is unknown. */
  distanceBand: string | null;
  matchScore: number;
  matchType: "best" | "rising_star" | "new_nearby";
  matchReason: string;
  skills: string[];
}

type Supabase = ReturnType<typeof createClient>;
type MatchSearch = { matches: MatchResult[]; error?: string; limitReached?: boolean };
interface Gig { id: string; category: string; city: string; poster_id: string | null }

export async function findInstantMatches(jobId: string): Promise<MatchSearch> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { matches: [], error: "Not authenticated" };

  // Each lookup compares the gig's area with members' saved areas. Capped so
  // it can't be repeated from many made-up gigs to narrow down where a
  // member lives.
  if (!(await withinLimits([["instantMatchPerUser", user.id]]))) {
    return { matches: [], error: "Too many match searches. Wait a few minutes and try again." };
  }

  // Get the job details
  const { data: job } = await supabase
    .from("nexgigs_jobs")
    .select(
      "id, category, city, state, poster_id, title"
    )
    .eq("id", jobId)
    .single();

  if (!job) return { matches: [], error: "Job not found" };
  if (job.poster_id !== user.id)
    return { matches: [], error: "Not your job" };

  const failed = "We couldn't look for matches. Please try again.";
  // Free members get one gig matched a day, Pro five (owner, Dec 22).
  // Looking at the same gig again that day is free.
  let use: AiUse;
  try {
    use = await claimAiUse(user.id, "instant_match", job.id);
  } catch (error) {
    return { matches: [], error: safeError("instantMatch.claim", error, failed) };
  }
  if (!use.allowed) {
    return {
      matches: [],
      limitReached: true,
      error: use.limit === 1 ? "You've used today's free match" : `You've used today's ${use.limit} matches`,
    };
  }

  // Only a search that finds someone uses up a match.
  try {
    const result = await searchGiggers(supabase, user.id, job);
    if (result.matches.length === 0) await releaseAiUse(use);
    return result;
  } catch (error) {
    await releaseAiUse(use);
    return { matches: [], error: safeError("instantMatch.search", error, failed) };
  }
}

/** Up to three giggers for this gig: the best fit, a rising star and someone new. */
async function searchGiggers(supabase: Supabase, posterId: string, job: Gig): Promise<MatchSearch> {
  // Find giggers with matching skills
  const { data: matchingSkills } = await supabase
    .from("nexgigs_skills")
    .select("user_id, skill_name")
    // The column is `category`; this used to ask for `skill_category`, which
    // doesn't exist, so the lookup failed and nobody ever matched.
    .eq("category", job.category);

  const giggerIds = Array.from(
    new Set((matchingSkills ?? []).map((s) => s.user_id).filter((id): id is string => Boolean(id)))
  );

  if (giggerIds.length === 0) {
    // Fallback: get any giggers in the same city
    const { data: localGiggers } = await supabase
      .from("nexgigs_profiles")
      .select("id")
      .eq("is_gigger", true)
      .eq("city", job.city)
      .neq("id", posterId)
      .limit(20);
    giggerIds.push(...(localGiggers ?? []).map((g) => g.id));
  }

  if (giggerIds.length === 0)
    return {
      matches: [],
      error: "No matching giggers found in your area yet",
    };

  // Remove the poster from matches
  const filteredIds = giggerIds.filter((id) => id !== posterId);

  if (filteredIds.length === 0)
    return {
      matches: [],
      error: "No matching giggers found in your area yet",
    };

  // Fetch full profiles, finished gigs, and ratings for all candidates
  const candidateIds = filteredIds.slice(0, 50);

  const [{ data: profiles }, { data: activityData }, { data: ratingData }, { data: planData, error: planError }] =
    await Promise.all([
      supabase
        .from("nexgigs_profiles")
        .select(
          "id, first_name, last_initial, avatar_url, city, state, bio, created_at"
        )
        .in("id", candidateIds),
      supabase
        .from("nexgigs_user_xp")
        .select("user_id, gigs_completed")
        .in("user_id", candidateIds),
      supabase
        .from("nexgigs_user_ratings")
        .select("user_id, average_rating, total_ratings")
        .in("user_id", candidateIds),
      // Pro and Elite giggers get a small, labelled lift (owner, Dec 4).
      supabase
        .from("nexgigs_subscriptions")
        .select("user_id, tier")
        .in("user_id", candidateIds)
        .eq("status", "active"),
    ]);
  if (planError) console.error("Instant Match plans failed to load", planError.code);
  const planOf = new Map<string, string>();
  for (const row of planData ?? []) {
    const id = String(row.user_id);
    if (giggerPlanPoints(row.tier) > giggerPlanPoints(planOf.get(id))) planOf.set(id, String(row.tier));
  }

  // Where the gig and each candidate are, as approximate areas only. A poster
  // could otherwise post gigs in several places and work out where a
  // candidate lives from how the exact distance changes.
  const [jobAreas, candidateAreas] = await Promise.all([gigAreas([job.id]), memberAreas(candidateIds)]);
  const jobArea = jobAreas.get(job.id) ?? null;

  // Check active job counts (no monopoly)
  const { data: activeJobs } = await supabase
    .from("nexgigs_hired_jobs")
    .select("gigger_id")
    .in("gigger_id", candidateIds)
    .eq("status", "active");

  const activeJobCounts: Record<string, number> = {};
  for (const aj of activeJobs ?? []) {
    if (!aj.gigger_id) continue;
    activeJobCounts[aj.gigger_id] =
      (activeJobCounts[aj.gigger_id] ?? 0) + 1;
  }

  // Build skill map (immutable accumulation)
  const skillMap: Record<string, string[]> = {};
  for (const s of matchingSkills ?? []) {
    if (!s.user_id) continue;
    skillMap[s.user_id] = [...(skillMap[s.user_id] ?? []), s.skill_name];
  }

  // Score all candidates
  const scored: MatchResult[] = (profiles ?? []).map((profile) => {
    const activity = activityData?.find((x) => x.user_id === profile.id);
    const rating = ratingData?.find((r) => r.user_id === profile.id);
    const gigsCompleted = activity?.gigs_completed ?? 0;
    const avgRating = Number(rating?.average_rating ?? 0);
    const totalRatings = rating?.total_ratings ?? 0;
    const activeCount = activeJobCounts[profile.id] ?? 0;

    // Distance between the two approximate areas, shown only as a band.
    const candidateArea = candidateAreas.get(profile.id) ?? null;
    const distance = jobArea && candidateArea ? milesBetween(jobArea, candidateArea) : null;
    const band = distanceBand(distance);

    // Scoring (0-100)
    let score = 0;

    // Skills (30 points max)
    const skills = skillMap[profile.id] ?? [];
    score += Math.min(skills.length * 10, 30);

    // Rating (25 points max)
    score += avgRating * 5;

    // Distance (20 points max — closer is better), scored by band
    if (distance !== null) {
      score += BAND_POINTS[distanceBandIndex(distance)] ?? 0;
    } else if (
      profile.city?.toLowerCase() === job.city?.toLowerCase()
    ) {
      score += 10; // Same city bonus
    }

    // Experience (15 points max)
    score += Math.min(gigsCompleted * 1.5, 15);

    // Activity penalty for overloaded giggers
    if (activeCount >= 5) score -= 30;
    else if (activeCount >= 3) score -= 10;

    // New user boost (first 30 days)
    // No join date on record: not treated as new.
    const daysSinceJoin = profile.created_at
      ? (Date.now() - new Date(profile.created_at).getTime()) / (1000 * 60 * 60 * 24)
      : Number.POSITIVE_INFINITY;
    const isNew = daysSinceJoin <= 30;
    if (isNew) score += 5;

    // Plan lift (10 Elite, 5 Pro)
    const plan = planOf.get(profile.id) ?? null;
    score += giggerPlanPoints(plan);

    // Determine match type
    let matchType: "best" | "rising_star" | "new_nearby" = "best";
    if (gigsCompleted === 0 || isNew) matchType = "new_nearby";
    else if (gigsCompleted < 10 && gigsCompleted > 0)
      matchType = "rising_star";

    // Generate reason
    const reasons: string[] = [];
    if (skills.length > 0) reasons.push(`${job.category} skills`);
    if (band && distance !== null && distance < 3)
      reasons.push(`${band} away`);
    else if (profile.city?.toLowerCase() === job.city?.toLowerCase())
      reasons.push("in your city");
    if (avgRating >= 4.5 && totalRatings >= 3)
      reasons.push(`${avgRating.toFixed(1)} star rating`);
    if (gigsCompleted > 0)
      reasons.push(`${gigsCompleted} gigs completed`);
    if (isNew) reasons.push("new to NexGigs");
    const planLabel = giggerPlanLabel(plan);
    if (planLabel) reasons.push(`${planLabel} gigger`);

    return {
      id: profile.id,
      first_name: profile.first_name,
      last_initial: profile.last_initial,
      avatar_url: profile.avatar_url,
      city: profile.city,
      state: profile.state,
      bio: profile.bio,
      gigs_completed: gigsCompleted,
      average_rating: avgRating,
      total_ratings: totalRatings,
      distanceBand: band,
      matchScore: Math.max(0, Math.round(score)),
      matchType,
      matchReason: reasons.join(" \u00B7 ") || "matches your job",
      skills,
    };
  });

  // Sort by score (immutable)
  const sorted = [...scored].sort((a, b) => b.matchScore - a.matchScore);

  // Filter out giggers with 5+ active jobs
  const eligible = sorted.filter(
    (s) => (activeJobCounts[s.id] ?? 0) < 5
  );

  // Pick 3 using fair slots
  const bestMatch =
    eligible.find((s) => s.matchType === "best") ?? eligible[0];
  const risingStar = eligible.find(
    (s) => s.matchType === "rising_star" && s.id !== bestMatch?.id
  );
  const newNearby = eligible.find(
    (s) =>
      s.matchType === "new_nearby" &&
      s.id !== bestMatch?.id &&
      s.id !== risingStar?.id
  );

  const matches: MatchResult[] = [];

  if (bestMatch) {
    matches.push({ ...bestMatch, matchType: "best" });
  }

  if (risingStar) {
    matches.push({ ...risingStar, matchType: "rising_star" });
  } else {
    // No rising star found — pick next best that isn't already selected
    const next = eligible.find(
      (s) => s.id !== bestMatch?.id && s.id !== newNearby?.id
    );
    if (next) matches.push({ ...next, matchType: "rising_star" });
  }

  if (newNearby) {
    matches.push({ ...newNearby, matchType: "new_nearby" });
  } else {
    const next = eligible.find((s) => !matches.some((m) => m.id === s.id));
    if (next) matches.push({ ...next, matchType: "new_nearby" });
  }

  return { matches };
}
