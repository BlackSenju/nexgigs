"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { readGoals, type EarningsGoals } from "@/lib/earnings-goals";
import { safeError } from "@/lib/safe-error";

type Result = { ok: true; goals: EarningsGoals } | { ok: false; error: string };

const SAVE_FAILED = "We couldn't save your goals. Please try again.";

/** Saves the signed-in member's own goals. Free for everyone (owner, Dec 30). */
export async function saveEarningsGoals(input: EarningsGoals): Promise<Result> {
  const read = readGoals(input);
  if ("error" in read) return { ok: false, error: read.error };

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to set your goals." };

  // Members can't write the table themselves, so what's saved is always checked above.
  const { error } = await createAdminClient().from("nexgigs_earnings_goals")
    .upsert({ user_id: user.id, ...read.goals, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) return { ok: false, error: safeError("earningsGoals.save", error, SAVE_FAILED) };
  return { ok: true, goals: read.goals };
}
