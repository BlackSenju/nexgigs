import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeError } from "@/lib/safe-error";
import { apiError } from "@/lib/api-response";
import { isFounderPerkPlan, parseLaunchDate, perkEndsAt } from "@/lib/founder-perks";
import { grantFounderPlan } from "@/lib/founder-link";

/**
 * GET /api/cron/founder-perks — daily (vercel.json).
 *
 * 1. Links founders whose account uses the same confirmed email but never
 *    signed in since joining /founders (they get their badge).
 * 2. Once NEXGIGS_LAUNCH_DATE is set, gives every Founding free plan its end
 *    date: six months from launch day for everyone.
 * 3. Switches off Founding free plans whose end date has passed. Paid plans
 *    are never touched: Stripe sets founder_perk back to false.
 * 4. Turns the saved free plan back on for founders whose paid plan ended.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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
    return apiError("server_error", safeError("cron.founderPerks.admin", err, "Server is not configured for this job"));
  }

  const { data: linked, error: linkError } = await admin.rpc("nexgigs_link_founders", {});
  if (linkError) return apiError("server_error", safeError("cron.founderPerks.link", linkError, "Couldn't link founders"));

  const launch = parseLaunchDate(process.env.NEXGIGS_LAUNCH_DATE);
  if (!launch) {
    const restored = await restoreFreePlans(admin, null);
    if (restored === null) return apiError("server_error", "Couldn't restore free plans");
    return NextResponse.json({ ok: true, linked: linked ?? 0, launchSet: false, dated: 0, ended: 0, restored });
  }

  const endsAt = perkEndsAt(launch).toISOString();
  const { data: dated, error: dateError } = await admin.from("nexgigs_subscriptions")
    .update({ current_period_end: endsAt })
    .eq("founder_perk", true).eq("status", "active").is("current_period_end", null)
    .select("user_id");
  if (dateError) return apiError("server_error", safeError("cron.founderPerks.date", dateError, "Couldn't date the free plans"));

  const { data: ended, error: endError } = await admin.from("nexgigs_subscriptions")
    .update({ status: "expired" })
    .eq("founder_perk", true).eq("status", "active").lte("current_period_end", new Date().toISOString())
    .select("user_id");
  if (endError) return apiError("server_error", safeError("cron.founderPerks.end", endError, "Couldn't end the free plans"));

  const restored = await restoreFreePlans(admin, perkEndsAt(launch));
  if (restored === null) return apiError("server_error", "Couldn't restore free plans");
  return NextResponse.json({ ok: true, linked: linked ?? 0, launchSet: true, dated: dated?.length ?? 0, ended: ended?.length ?? 0, restored });
}

/** Founders with a saved plan whose plan row isn't it (a paid plan ended): turn the free one on. Null on a failed read. */
async function restoreFreePlans(admin: ReturnType<typeof createAdminClient>, endsAt: Date | null): Promise<number | null> {
  if (endsAt && Date.now() >= endsAt.getTime()) return 0;
  const { data: founders, error } = await admin.from("nexgigs_founders")
    .select("user_id, perk_plan").not("user_id", "is", null).not("perk_plan", "is", null);
  if (error) {
    safeError("cron.founderPerks.restore", error, "");
    return null;
  }
  const userIds = (founders ?? []).map((f) => f.user_id as string);
  if (userIds.length === 0) return 0;
  const { data: plans, error: planError } = await admin.from("nexgigs_subscriptions")
    .select("user_id, tier, status, founder_perk, stripe_subscription_id").in("user_id", userIds);
  if (planError) {
    safeError("cron.founderPerks.restore", planError, "");
    return null;
  }
  const byUser = new Map((plans ?? []).map((p) => [p.user_id, p]));
  let restored = 0;
  for (const f of founders ?? []) {
    if (!f.user_id || !isFounderPerkPlan(f.perk_plan)) continue;
    const existing = byUser.get(f.user_id) ?? null;
    const before = existing?.founder_perk && existing.status === "active" && existing.tier === f.perk_plan;
    const result = await grantFounderPlan(admin, f.user_id, f.perk_plan, existing, endsAt);
    if (result.error) safeError("cron.founderPerks.restore", result.error, "");
    else if (result.on && !before) restored += 1;
  }
  return restored;
}
