"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdmin } from "@/lib/actions/admin";
import { logAuditEvent } from "@/lib/audit";
import { safeError } from "@/lib/safe-error";
import { withinLimit } from "@/lib/request-limits";
import { sendEmail } from "@/lib/email";
import { deletionRequestedEmail } from "@/lib/emails/account";
import { parseBlockers, type Blocker } from "@/lib/account-deletion";
import { accountSqlError, endPaidPlanWithPeriod, markLeaving, runCleanupSteps } from "@/lib/account-erasure";

/**
 * Admin tools for account deletions: start one for a member who emailed
 * support, cancel one on a member's behalf, and see and retry what the daily
 * erase job couldn't finish. The member-facing rules are the same: the
 * database functions are shared (supabase/migrations/20261213000000).
 */

type Fail = { ok: false; error: string };

const NOT_ADMIN = "Not authorized";
const TOO_MANY = "That's a lot of changes in a few minutes. Wait a little, then try again.";

export interface AdminDeletionRow {
  id: string;
  email: string | null;
  name: string;
  /** waiting: in the 30 days. cleanup: erased, but a step after the erase failed. */
  state: "waiting" | "cleanup";
  requestedAt: string | null;
  scheduledFor: string | null;
  erasedAt: string | null;
  /** The admin who started it, or null when the member asked themselves. */
  requestedByName: string | null;
  requestedByAdmin: boolean;
  note: string | null;
  postponedCount: number;
  /** What was open the last time the erase had to wait. */
  openItems: Blocker[];
  /** What is open now, for accounts still waiting. */
  blockers: Blocker[];
  problems: string[];
}

export interface AdminMemberMatch {
  id: string;
  email: string;
  name: string;
  deletionScheduledFor: string | null;
  erasedAt: string | null;
  suspended: boolean;
  blockers: Blocker[];
}

const displayName = (first: string | null, initial: string | null) =>
  first ? `${first}${initial ? ` ${initial}.` : ""}` : "A former member";

/** The signed-in admin's id, or null if they aren't one. */
async function adminId(): Promise<string | null> {
  if (!(await isAdmin())) return null;
  const { data: { user } } = await createClient().auth.getUser();
  return user?.id ?? null;
}

/** Everyone waiting out the 30 days, soonest first, then erased accounts that need a hand. */
export async function getAdminDeletionQueue(): Promise<{ rows: AdminDeletionRow[]; error?: string }> {
  if (!(await isAdmin())) return { rows: [], error: NOT_ADMIN };
  const { data, error } = await createAdminClient().rpc("nexgigs_admin_deletion_queue");
  if (error) return { rows: [], error: safeError("adminDeletions.queue", error, "We couldn't load deletions.") };
  return {
    rows: (data ?? []).map((r) => ({
      id: r.id,
      email: r.email,
      name: displayName(r.first_name, r.last_initial),
      state: r.state === "cleanup" ? "cleanup" : "waiting",
      requestedAt: r.requested_at,
      scheduledFor: r.scheduled_for,
      erasedAt: r.erased_at,
      requestedByName: r.requested_by ? (r.requested_by_name ?? "An admin") : null,
      requestedByAdmin: Boolean(r.requested_by),
      note: r.request_note,
      postponedCount: r.postponed_count ?? 0,
      openItems: parseBlockers(r.open_items),
      blockers: parseBlockers(r.blockers),
      problems: r.erase_problems ?? [],
    })),
  };
}

const emailInput = z.string().trim().toLowerCase().email().max(320);

/** A member by the email they sign in with, to act on a request sent to support. */
export async function adminFindMember(email: string): Promise<{ ok: true; member: AdminMemberMatch | null } | Fail> {
  const id = await adminId();
  if (!id) return { ok: false, error: NOT_ADMIN };
  const parsed = emailInput.safeParse(email);
  if (!parsed.success) return { ok: false, error: "Enter the email address the member signs in with." };

  const { data, error } = await createAdminClient().rpc("nexgigs_admin_find_member", { p_email: parsed.data });
  if (error) return { ok: false, error: safeError("adminDeletions.find", error, "We couldn't look that up. Please try again.") };
  const row = data?.[0];
  if (!row) return { ok: true, member: null };
  return {
    ok: true,
    member: {
      id: row.id,
      email: row.email,
      name: displayName(row.first_name, row.last_initial),
      deletionScheduledFor: row.deletion_scheduled_for,
      erasedAt: row.erased_at,
      suspended: row.suspended,
      blockers: parseBlockers(row.blockers),
    },
  };
}

const startInput = z.object({
  userId: z.string().uuid(),
  note: z.string().trim().min(5, "Say how the request reached us, e.g. which email and when.").max(500),
});

/**
 * Start the 30 days for a member who asked support. Same blockers, same
 * email and the same paid-plan handling as when the member does it. They
 * aren't signed out here: the next page they open shows "Keep your account?".
 */
export async function adminStartDeletion(input: z.input<typeof startInput>): Promise<{ ok: true; scheduledFor: string } | Fail> {
  const id = await adminId();
  if (!id) return { ok: false, error: NOT_ADMIN };
  const parsed = startInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the note and try again." };
  if (!(await withinLimit("adminDeletionPerUser", id))) return { ok: false, error: TOO_MANY };
  const { userId, note } = parsed.data;

  const admin = createAdminClient();
  const { data: scheduledFor, error } = await admin.rpc("nexgigs_start_account_deletion", {
    p_user_id: userId, p_by: id, p_note: note,
  });
  if (error || !scheduledFor) {
    return { ok: false, error: accountSqlError("adminDeletions.start", error, "We couldn't start that deletion. Please try again.") };
  }
  await logAuditEvent(id, "admin.action", "profile", userId, { action: "deletion_started", scheduled_for: scheduledFor });

  // As for the member's own request: worth doing, not worth failing over.
  const [{ data: authUser }, { data: profile }] = await Promise.all([
    admin.auth.admin.getUserById(userId),
    admin.from("nexgigs_profiles").select("first_name").eq("id", userId).maybeSingle(),
  ]);
  const email = authUser?.user?.email;
  const { subject, html } = deletionRequestedEmail({ firstName: profile?.first_name ?? "", scheduledFor });
  await Promise.all([
    markLeaving(userId, scheduledFor),
    endPaidPlanWithPeriod(userId, true),
    email ? sendEmail(email, subject, html) : Promise.resolve(),
  ]);

  revalidatePath("/store/[slug]", "page");
  return { ok: true, scheduledFor };
}

const userInput = z.string().uuid();

/** Undo a deletion during the 30 days on the member's behalf. Reopens a shop the request closed. */
export async function adminCancelDeletion(userId: string): Promise<{ ok: true } | Fail> {
  const id = await adminId();
  if (!id) return { ok: false, error: NOT_ADMIN };
  if (!userInput.safeParse(userId).success) return { ok: false, error: "That member wasn't found" };
  if (!(await withinLimit("adminDeletionPerUser", id))) return { ok: false, error: TOO_MANY };

  const { data: undone, error } = await createAdminClient().rpc("nexgigs_stop_account_deletion", { p_user_id: userId });
  if (error) return { ok: false, error: accountSqlError("adminDeletions.cancel", error, "We couldn't cancel that deletion. Please try again.") };
  await markLeaving(userId, null);
  if (undone) {
    await endPaidPlanWithPeriod(userId, false);
    await logAuditEvent(id, "admin.action", "profile", userId, { action: "deletion_cancelled" });
    revalidatePath("/store/[slug]", "page");
  }
  return { ok: true };
}

/**
 * Run the clean-up steps again for an erased account. Every step is safe to
 * repeat, so all of them run; the problem list is replaced with what still fails.
 */
export async function adminRetryCleanup(userId: string): Promise<{ ok: true; stillFailing: string[] } | Fail> {
  const id = await adminId();
  if (!id) return { ok: false, error: NOT_ADMIN };
  if (!userInput.safeParse(userId).success) return { ok: false, error: "That member wasn't found" };
  if (!(await withinLimit("adminDeletionPerUser", id))) return { ok: false, error: TOO_MANY };

  const admin = createAdminClient();
  const { data: profile, error: profileError } = await admin
    .from("nexgigs_profiles").select("erased_at").eq("id", userId).maybeSingle();
  if (profileError) return { ok: false, error: safeError("adminDeletions.retry", profileError, "We couldn't load that account.") };
  if (!profile?.erased_at) return { ok: false, error: "That account hasn't been erased yet, so there's nothing to clean up." };

  const { data: row } = await admin
    .from("nexgigs_account_deletions").select("erase_problems").eq("user_id", userId).maybeSingle();
  const stillFailing: string[] = await runCleanupSteps(admin, userId, "adminDeletions.retry");
  if (row?.erase_problems?.includes("audit")) {
    const { error: auditError } = await admin.from("nexgigs_audit_log").insert({
      user_id: userId, action: "account.erased", resource_type: "profile", resource_id: userId, metadata: {},
    });
    if (auditError) {
      safeError("adminDeletions.retry.audit", auditError, "");
      stillFailing.push("audit");
    }
  }

  const { error: noteError } = await admin.rpc("nexgigs_note_erase_problems", { p_user_id: userId, p_problems: stillFailing });
  if (noteError) return { ok: false, error: safeError("adminDeletions.retry.note", noteError, "The steps ran, but we couldn't save the result.") };
  await logAuditEvent(id, "admin.action", "profile", userId, { action: "deletion_cleanup_retried", still_failing: stillFailing });
  return { ok: true, stillFailing };
}
