import "server-only";

import { aiLimit, type AiFeature } from "@/lib/ai-limits";
import { safeError } from "@/lib/safe-error";
import { createAdminClient } from "@/lib/supabase/admin";

export interface AiUse {
  allowed: boolean;
  /** Uses a day on their plan; null for no limit, 0 when the plan doesn't have it. */
  limit: number | null;
  /** Left today after this one; null for no limit. */
  remaining: number | null;
  tier: string;
  /** What to give back if nothing came of it; null when nothing was counted. */
  claimId: string | null;
}

/**
 * Checks the member's plan and counts one use, in a single database step, so
 * requests sent at the same moment can't get past the limit. Members can't
 * call it themselves, and it lives outside any "use server" file for the same
 * reason. With a `key` (the gig, for Instant Match) the same key is counted
 * once a day.
 *
 * Throws when it can't tell: each use costs money, so callers must not go on.
 */
export async function claimAiUse(userId: string, feature: AiFeature, key?: string): Promise<AiUse> {
  const admin = createAdminClient();
  const { data: sub, error: planError } = await admin.from("nexgigs_subscriptions").select("tier")
    .eq("user_id", userId).eq("status", "active").maybeSingle();
  if (planError) throw planError;
  const tier = sub?.tier ?? "free";
  const limit = aiLimit(tier, feature);
  if (limit === 0) return { allowed: false, limit: 0, remaining: 0, tier, claimId: null };

  const daily = Number.isFinite(limit) ? limit : null;
  const { data, error } = await admin.rpc("nexgigs_ai_claim", {
    p_user_id: userId,
    p_feature: key ? `${feature}:${key}` : feature,
    // The generated types don't know a function argument can be null.
    p_limit: daily as number,
  });
  if (error) throw error;
  const claim = data?.[0];
  if (!claim) throw new Error("nexgigs_ai_claim returned nothing");
  return {
    allowed: claim.outcome !== "full",
    limit: daily,
    remaining: daily === null ? null : Math.max(0, daily - claim.used),
    tier,
    claimId: claim.claim_id,
  };
}

/** Gives a use back when the feature had nothing to show for it. */
export async function releaseAiUse(use: AiUse): Promise<void> {
  if (!use.claimId) return;
  const { error } = await createAdminClient().from("nexgigs_ai_usage").delete().eq("id", use.claimId);
  if (error) safeError("aiUsage.release", error, "");
}
