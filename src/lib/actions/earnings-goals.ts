"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canSetGoals, readGoals, type EarningsGoals } from "@/lib/earnings-goals";
import { safeError } from "@/lib/safe-error";

type Result = { ok: true; goals: EarningsGoals } | { ok: false; error: string };

const SAVE_FAILED = "We couldn't save your goals. Please try again.";

/** Saves the signed-in member's own goals, if their plan includes it. */
export async function saveEarningsGoals(input: EarningsGoals): Promise<Result> {
  const read = readGoals(input);
  if ("error" in read) return { ok: false, error: read.error };

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to set your goals." };

  const { data: sub, error: planError } = await supabase.from("nexgigs_subscriptions").select("tier")
    .eq("user_id", user.id).eq("status", "active").maybeSingle();
  if (planError) return { ok: false, error: safeError("earningsGoals.plan", planError, SAVE_FAILED) };
  if (!canSetGoals(sub?.tier)) return { ok: false, error: "Setting your own goals comes with Pro." };

  // Members can't write the table themselves, so the plan check above always runs.
  const { error } = await createAdminClient().from("nexgigs_earnings_goals")
    .upsert({ user_id: user.id, ...read.goals, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) return { ok: false, error: safeError("earningsGoals.save", error, SAVE_FAILED) };
  return { ok: true, goals: read.goals };
}
