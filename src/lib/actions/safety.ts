"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { notifyAdmin } from "@/lib/admin-notify";
import { safeError } from "@/lib/safe-error";
import { withinLimit } from "@/lib/request-limits";
import { REPORT_DETAILS_MAX, REPORT_REASONS, REPORT_TARGETS, TARGET_NOUN } from "@/lib/safety";

type Result = { ok: true } | { ok: false; error: string };

// Errors the SQL functions raise on purpose, with sentences meant for people.
// 42501 is also Postgres's own permission error, which names tables.
const PLAIN_ERRORS = new Set(["22023", "P0002", "42501", "54000"]);
function sqlError(scope: string, error: { code?: string; message?: string } | null, fallback: string): string {
  if (error?.code && PLAIN_ERRORS.has(error.code) && error.message
      && !/row-level security|permission denied/i.test(error.message)) return error.message;
  return safeError(scope, error, fallback);
}

const reportInput = z.object({
  targetType: z.enum(REPORT_TARGETS),
  targetId: z.string().uuid(),
  reason: z.enum(REPORT_REASONS.map((r) => r.value) as [string, ...string[]]),
  details: z.string().max(REPORT_DETAILS_MAX, "Keep the details under 1,000 characters").optional(),
});

/**
 * Report a member, listing, shop, message, gig or order. It goes to the
 * NexGigs review queue and NexGigs is alerted; nothing is hidden until
 * someone there acts on it.
 */
export async function submitReport(input: z.input<typeof reportInput>): Promise<Result> {
  const parsed = reportInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the report and try again." };

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to report something" };
  if (!(await withinLimit("reportPerUser", user.id))) {
    return { ok: false, error: "You've sent a lot of reports in the last hour. Wait a little, then try again, or contact support." };
  }

  const { targetType, targetId, reason, details } = parsed.data;
  const { data, error } = await supabase.rpc("nexgigs_report_submit", {
    p_target_type: targetType,
    p_target_id: targetId,
    p_reason: reason,
    p_details: details ?? null,
  });
  if (error || !data) {
    return { ok: false, error: sqlError("safety.submitReport", error, "We couldn't send that report. Please try again.") };
  }

  const report = data as { report_id: string; created: boolean };
  // Reporting the same thing again only updates the open report: one alert.
  if (report.created) {
    await notifyAdmin({
      eventType: "report_submitted",
      title: `New report: ${TARGET_NOUN[targetType]} (${REPORT_REASONS.find((r) => r.value === reason)?.label ?? reason})`,
      description: "Review it in the Reports tab on the admin page.",
      metadata: { report_id: report.report_id, target: targetType },
    });
  }
  return { ok: true };
}

const memberId = z.string().uuid();

/**
 * Block a member: neither of you can message the other or buy from the
 * other, and you stop seeing each other's listings and shop. Orders already
 * under way still finish. They aren't told.
 */
export async function blockMember(userId: string): Promise<Result> {
  return changeBlock("nexgigs_block_member", userId, "We couldn't block that member. Please try again.");
}

export async function unblockMember(userId: string): Promise<Result> {
  return changeBlock("nexgigs_unblock_member", userId, "We couldn't unblock that member. Please try again.");
}

async function changeBlock(fn: "nexgigs_block_member" | "nexgigs_unblock_member", userId: string, fallback: string): Promise<Result> {
  if (!memberId.safeParse(userId).success) return { ok: false, error: "That member wasn't found" };
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to block members" };
  if (!(await withinLimit("blockPerUser", user.id))) {
    return { ok: false, error: "You've done that a lot in the last few minutes. Wait a little, then try again." };
  }
  const { error } = await supabase.rpc(fn, { p_user_id: userId });
  if (error) return { ok: false, error: sqlError(`safety.${fn}`, error, fallback) };
  return { ok: true };
}

/** Whether you have blocked this member. Never says whether they blocked you. */
export async function isBlocking(userId: string): Promise<boolean> {
  if (!memberId.safeParse(userId).success) return false;
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase.from("nexgigs_blocks")
    .select("blocked_id").eq("blocker_id", user.id).eq("blocked_id", userId).maybeSingle();
  return Boolean(data);
}

export interface BlockedMember {
  id: string;
  name: string;
  avatarUrl: string | null;
  blockedAt: string;
}

/** The members you've blocked, newest first. */
export async function getBlockedMembers(): Promise<{ members: BlockedMember[]; error?: string }> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { members: [], error: "Sign in to see who you've blocked" };

  const { data: blocks, error } = await supabase.from("nexgigs_blocks")
    .select("blocked_id, created_at").eq("blocker_id", user.id)
    .order("created_at", { ascending: false }).limit(500);
  if (error) return { members: [], error: safeError("safety.getBlockedMembers", error, "We couldn't load that list. Please try again.") };
  if (!blocks?.length) return { members: [] };

  const { data: profiles } = await supabase.from("nexgigs_profiles")
    .select("id, first_name, last_initial, avatar_url").in("id", blocks.map((b) => b.blocked_id));
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  return {
    members: blocks.map((b) => {
      const p = byId.get(b.blocked_id);
      return {
        id: b.blocked_id,
        name: p?.first_name ? `${p.first_name}${p.last_initial ? ` ${p.last_initial}.` : ""}` : "A former member",
        avatarUrl: p?.avatar_url ?? null,
        blockedAt: b.created_at,
      };
    }),
  };
}
