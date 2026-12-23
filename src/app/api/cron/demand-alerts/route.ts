import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { apiError } from "@/lib/api-response";
import { byMember, demandMessage, type MemberDemand } from "@/lib/demand-alerts";
import { sendNotification } from "@/lib/notifications";
import { safeError } from "@/lib/safe-error";

/**
 * GET /api/cron/demand-alerts — daily (vercel.json).
 *
 * Tells Pro and Elite giggers when 3 or more gigs near them, in a category
 * they work in, still need people. At most once a week per category.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Anyone past this is still due tomorrow, and is picked up then. */
const MAX_MEMBERS_PER_RUN = 200;
const AT_ONCE = 5;

type Admin = ReturnType<typeof createAdminClient>;

/** True when an alert went out. */
async function alertMember(admin: Admin, member: MemberDemand): Promise<boolean> {
  const { data, error } = await admin.rpc("nexgigs_demand_claim", {
    p_user_id: member.userId,
    p_categories: member.categories.map(({ category }) => category),
  });
  if (error) throw error;
  const claimed = new Set(data ?? []);
  const categories = member.categories.filter(({ category }) => claimed.has(category));
  if (categories.length === 0) return false;

  try {
    await sendNotification({ userId: member.userId, type: "demand", ...demandMessage(categories) });
    return true;
  } catch (sendError) {
    // Not sent, so it's still due: let tomorrow's run try again.
    const release = await admin.from("nexgigs_demand_alerts").delete()
      .eq("user_id", member.userId).in("category", Array.from(claimed));
    if (release.error) safeError("cron.demandAlerts.release", release.error, "");
    throw sendError;
  }
}

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return apiError("server_error", "CRON_SECRET not configured");
  if (request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return apiError("not_authenticated", "Unauthorized");
  }

  let admin: Admin;
  try {
    admin = createAdminClient();
  } catch (err) {
    return apiError("server_error", safeError("cron.demandAlerts.admin", err, "Server is not configured for this job"));
  }

  const { data, error } = await admin.rpc("nexgigs_demand_due");
  if (error) return apiError("server_error", safeError("cron.demandAlerts.list", error, "Couldn't list who is due an alert"));

  const members = byMember(data ?? []).slice(0, MAX_MEMBERS_PER_RUN);
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < members.length; i += AT_ONCE) {
    const results = await Promise.allSettled(members.slice(i, i + AT_ONCE).map((member) => alertMember(admin, member)));
    for (const result of results) {
      if (result.status === "rejected") {
        failed += 1;
        safeError("cron.demandAlerts.send", result.reason, "");
      } else if (result.value) sent += 1;
    }
  }
  return NextResponse.json({ ok: failed === 0, due: members.length, sent, failed });
}
