import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { apiError } from "@/lib/api-response";
import { ENDED_PLAN_STATUSES } from "@/lib/founder-perks";
import { isStripePlanId } from "@/lib/plan-billing";
import { syncPlanFromStripe } from "@/lib/plan-store";
import { safeError } from "@/lib/safe-error";
import { stripePlanCustomer } from "@/lib/stripe-plans";

/**
 * GET /api/cron/plan-payments — daily (vercel.json).
 *
 * Checks two kinds of plan against Stripe: ones whose days to fix a late
 * payment are up (their features pause), and ones past the end of their paid
 * month, in case a message from Stripe never came. Stripe has the last word,
 * so someone who just paid is never paused.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_PLANS_PER_RUN = 100;
const AT_ONCE = 5;
/** Stripe charges about an hour after a month ends; a day leaves room for its messages. */
const RENEWAL_SLACK_MS = 24 * 60 * 60 * 1000;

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
    return apiError("server_error", safeError("cron.planPayments.admin", err, "Server is not configured for this job"));
  }

  const now = new Date();
  const renewedBy = new Date(now.getTime() - RENEWAL_SLACK_MS).toISOString();
  const { data, error } = await admin.from("nexgigs_subscriptions")
    .select("user_id, stripe_subscription_id")
    .like("stripe_subscription_id", "sub\\_%")
    .not("status", "in", `(${ENDED_PLAN_STATUSES.join(",")})`)
    .or(`grace_ends_at.lte."${now.toISOString()}",current_period_end.lte."${renewedBy}"`)
    // Plans still switched on first: those are the ones to pause. Then the ones
    // checked longest ago, so a long list of unpaid plans takes turns.
    .order("status", { ascending: true }).order("plan_synced_at", { ascending: true, nullsFirst: true })
    .limit(MAX_PLANS_PER_RUN);
  if (error) return apiError("server_error", safeError("cron.planPayments.list", error, "Couldn't list plans to check"));

  const check = async (row: { user_id: string | null; stripe_subscription_id: string | null }) => {
    if (!row.user_id || !isStripePlanId(row.stripe_subscription_id)) return null;
    const customerId = await stripePlanCustomer(row.stripe_subscription_id);
    if (!customerId) throw new Error(`Plan ${row.stripe_subscription_id} isn't on this Stripe account`);
    return (await syncPlanFromStripe(admin, customerId, row.user_id)).change;
  };

  const rows = data ?? [];
  let paused = 0;
  let failed = 0;
  for (let i = 0; i < rows.length; i += AT_ONCE) {
    const results = await Promise.allSettled(rows.slice(i, i + AT_ONCE).map(check));
    for (const result of results) {
      if (result.status === "rejected") {
        failed += 1;
        safeError("cron.planPayments.check", result.reason, "");
      } else if (result.value === "paused") paused += 1;
    }
  }
  return NextResponse.json({ ok: failed === 0, checked: rows.length, paused, failed });
}
