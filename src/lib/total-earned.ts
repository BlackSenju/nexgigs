import type { SupabaseClient } from "@supabase/supabase-js";
import { totalEarned, type EarnedHire } from "@/lib/gig-payments";

/**
 * What a member has been paid for finished gigs, in dollars, added up from
 * their own hires (which only they and the hirer can read). Null when it
 * couldn't be read, so a page never shows $0 for "unknown".
 */
export async function fetchTotalEarned(supabase: Pick<SupabaseClient, "from">, userId: string): Promise<number | null> {
  const { data, error } = await supabase
    .from("nexgigs_hired_jobs")
    .select("agreed_price, gigger_commission_rate, gigger_payout_cents")
    .eq("gigger_id", userId)
    .in("status", ["completed", "payment_released"]);
  if (error) {
    console.error("totalEarned.load", error.message);
    return null;
  }
  return totalEarned((data ?? []) as EarnedHire[]);
}
