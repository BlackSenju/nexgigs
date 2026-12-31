"use server";

import { FIRST_YEAR, type PaidGig } from "@/lib/earnings";
import { giggerEarnings } from "@/lib/gig-payments";
import { safeError } from "@/lib/safe-error";
import { createClient } from "@/lib/supabase/server";

type FinishedGigs = { ok: true; name: string; gigs: PaidGig[] } | { ok: false; error: string };
type Person = { first_name: string | null; last_initial: string | null } | null;

const LOAD_FAILED = "We couldn't load your earnings. Please try again.";
const cents = (dollars: number) => Math.round(dollars * 100);
const personName = (p: Person) =>
  p?.first_name ? `${p.first_name}${p.last_initial ? ` ${p.last_initial}.` : ""}` : "A former member";

/**
 * The signed-in member's finished gigs around a year. It reads a day extra on
 * each side, because the browser decides which year a gig belongs to in the
 * member's own time zone (yearlyEarnings).
 */
export async function getFinishedGigs(year: number): Promise<FinishedGigs> {
  if (!Number.isInteger(year) || year < FIRST_YEAR || year > new Date().getUTCFullYear() + 1) {
    return { ok: false, error: LOAD_FAILED };
  }
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to see your earnings." };

  const [hires, profile] = await Promise.all([
    supabase
      .from("nexgigs_hired_jobs")
      .select(`
        id, agreed_price, gigger_commission_rate, gigger_payout_cents, completed_at,
        job:nexgigs_jobs(title, category, city),
        poster:nexgigs_profiles!poster_id(first_name, last_initial)
      `)
      .eq("gigger_id", user.id)
      .in("status", ["completed", "payment_released"])
      .gte("completed_at", new Date(Date.UTC(year - 1, 11, 31)).toISOString())
      .lt("completed_at", new Date(Date.UTC(year + 1, 0, 2)).toISOString()),
    supabase.from("nexgigs_profiles").select("first_name, last_initial").eq("id", user.id).maybeSingle(),
  ]);
  if (hires.error) return { ok: false, error: safeError("earnings.load", hires.error, LOAD_FAILED) };

  const gigs = (hires.data ?? []).flatMap((hire) => {
    if (!hire.completed_at) return [];
    const job = hire.job as unknown as { title: string; category: string; city: string } | null;
    // Each hire keeps the fee rate it was made at, and the payout that was sent.
    const pay = giggerEarnings(hire);
    return [{
      id: hire.id,
      completedAt: hire.completed_at,
      title: job?.title ?? "A gig that was removed",
      category: job?.category ?? "",
      city: job?.city ?? "",
      client: personName(hire.poster as unknown as Person),
      grossCents: cents(pay.gross),
      feeCents: cents(pay.fee),
      netCents: cents(pay.net),
    }];
  });
  const me = profile.data;
  return { ok: true, name: me?.first_name ? personName(me) : "", gigs };
}
