import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeError } from "@/lib/safe-error";
import { apiError } from "@/lib/api-response";
import { releaseGigPayout } from "@/lib/gig-payout";
import { sendNotification } from "@/lib/notifications";
import { formatCents } from "@/lib/gig-payments";
import { hiredGigLink } from "@/lib/gig-hire-events";
import { notifyDiscord } from "@/lib/discord";

/**
 * GET /api/cron/gig-payments — daily (vercel.json).
 *
 * 1. Pays out gigs the gigger marked done whose 3 days to confirm or report a
 *    problem have passed with no answer from the hirer.
 * 2. Shows one-sided reviews 14 days after their job was confirmed done.
 * 3. Closes checkouts whose Stripe "expired" event never came.
 * 4. Tells the owner about payouts or refunds that started and never finished.
 * 5. Corrects any "gigs completed" count a finished gig should have moved and didn't.
 *
 * Runs once a day, so a payout or review can show up to a day late.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Each payout calls Stripe; the rest wait for tomorrow's run. */
const MAX_PAYOUTS_PER_RUN = 50;
/** A payout or refund still claimed after this long didn't finish. */
const STUCK_AFTER_MS = 15 * 60_000;

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return apiError("server_error", "CRON_SECRET not configured");
  if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return apiError("not_authenticated", "Unauthorized");
  }

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch (err) {
    return apiError("server_error", safeError("cron.gigPayments.admin", err, "Server is not configured for this job"));
  }

  const { data: due, error: dueError } = await admin.from("nexgigs_hired_jobs")
    .select("id, job:nexgigs_jobs(title)")
    .eq("status", "done").lte("confirm_by", new Date().toISOString())
    .order("confirm_by", { ascending: true }).limit(MAX_PAYOUTS_PER_RUN);
  if (dueError) return apiError("server_error", safeError("cron.gigPayments.due", dueError, "Couldn't list due payouts"));

  let paid = 0;
  let failed = 0;
  for (const hire of due ?? []) {
    const result = await releaseGigPayout(hire.id, "auto", null);
    if (!result.ok) { failed += 1; continue; }
    paid += 1;
    const title = (hire.job as { title: string } | null)?.title ?? "your gig";
    const link = hiredGigLink(hire.id);
    await Promise.allSettled([
      sendNotification({ userId: result.giggerId, type: "hired", title: "You've been paid",
        body: `${title} was confirmed done, so ${formatCents(result.cents)} is on its way to your payout account.`, link }),
      sendNotification({ userId: result.posterId, type: "hired", title: "Gig confirmed",
        body: `${title} was confirmed done 3 days after your gigger marked it, and they've been paid.`, link }),
    ]);
  }

  const { data: revealed, error: revealError } = await admin.rpc("nexgigs_gig_reveal_due_ratings", {});
  if (revealError) return apiError("server_error", safeError("cron.gigPayments.reveal", revealError, "Couldn't show due reviews"));

  const { data: closed, error: closeError } = await admin.rpc("nexgigs_gig_close_stale_checkouts", {});
  if (closeError) return apiError("server_error", safeError("cron.gigPayments.close", closeError, "Couldn't close old checkouts"));

  const { data: stuck, error: stuckError } = await admin.from("nexgigs_hired_jobs")
    .select("id, status").in("status", ["releasing", "cancelling"])
    .lt("claimed_at", new Date(Date.now() - STUCK_AFTER_MS).toISOString());
  if (stuckError) return apiError("server_error", safeError("cron.gigPayments.stuck", stuckError, "Couldn't check stuck payouts"));
  if (stuck && stuck.length > 0) {
    await notifyDiscord("security_alert", {
      message: `${stuck.length} gig ${stuck.length === 1 ? "hire is" : "hires are"} stuck mid payout or refund `
        + `(${stuck.map((h) => `${h.id} ${h.status}`).join(", ")}). Retry them in the admin Gig problems tab.`,
      user: "system",
    }).catch(() => undefined);
  }

  // Last, and never fatal: the money steps above matter more.
  // The name is from when it also gave XP (paused in 20261230000000_pause_xp_awards.sql).
  const { error: countError } = await admin.rpc("nexgigs_xp_catch_up", {});
  if (countError) safeError("cron.gigPayments.gigsCompleted", countError, "Couldn't catch up on gigs completed");

  return NextResponse.json({
    ok: true, paid, failed, reviewsShown: revealed ?? 0, checkoutsClosed: closed ?? 0, stuck: stuck?.length ?? 0,
    gigCountsChecked: !countError,
  });
}
