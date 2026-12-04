import { NextRequest, NextResponse } from "next/server";
import type { Json } from "@/lib/supabase/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email";
import { accountErasedEmail } from "@/lib/emails/account";
import { safeError } from "@/lib/safe-error";
import { apiError } from "@/lib/api-response";
import { runCleanupSteps } from "@/lib/account-erasure";

/**
 * GET /api/cron/account-deletions — daily (vercel.json).
 *
 * Finishes deleting accounts whose 30 days are up:
 * 1. nexgigs_erase_account wipes the profile and personal records, or
 *    postpones a week if something new is open (a dispute, say), noted for
 *    the admin Deletions tab;
 * 2. their uploaded files are removed from storage;
 * 3. a paid plan still running is cancelled;
 * 4. their sign-in is soft-deleted: Supabase scrubs the email and removes
 *    the login, but keeps the row, because their orders and reviews point at
 *    the profile that points at it;
 * 5. they get a last email saying it's done.
 * Each account is its own step, so one failure doesn't stop the rest. Steps
 * 2-4 that fail are noted on the account and listed in the admin Deletions
 * tab, which can retry them; details stay in the logs.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Accounts per run. Each one is a handful of calls; this keeps a run well under a minute. */
const BATCH = 25;

type Admin = ReturnType<typeof createAdminClient>;

interface RunResult {
  due: number;
  erased: number;
  postponed: number;
  skipped: number;
  problems: string[];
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
    return apiError("server_error", safeError("cron.accountDeletions.admin", err, "Server is not configured for this job"));
  }

  const { data: due, error } = await admin.rpc("nexgigs_accounts_due_for_erasure", { p_limit: BATCH });
  if (error) return apiError("server_error", safeError("cron.accountDeletions.due", error, "Couldn't list accounts to delete"));

  const result: RunResult = { due: due?.length ?? 0, erased: 0, postponed: 0, skipped: 0, problems: [] };
  for (const userId of due ?? []) {
    const outcome = await finishDeletion(admin, userId, result.problems);
    result[outcome] += 1;
  }
  return NextResponse.json({ ok: true, ...result });
}

async function finishDeletion(admin: Admin, userId: string, problems: string[]): Promise<"erased" | "postponed" | "skipped"> {
  // Read the email first: the soft delete below scrubs it.
  const { data: authUser } = await admin.auth.admin.getUserById(userId);
  const email = authUser?.user?.email ?? null;

  const { data, error } = await admin.rpc("nexgigs_erase_account", { p_user_id: userId });
  if (error) {
    problems.push(`${userId}: erase failed (${safeError("cron.accountDeletions.erase", error, "error")})`);
    return "skipped";
  }
  const result = (data ?? {}) as { outcome?: string; blockers?: unknown };
  if (result.outcome === "postponed") {
    const { error: noteError } = await admin.rpc("nexgigs_note_deletion_postponed", {
      p_user_id: userId, p_open_items: Array.isArray(result.blockers) ? (result.blockers as Json) : [],
    });
    if (noteError) problems.push(`${userId}: postponement not noted (${safeError("cron.accountDeletions.notePostponed", noteError, "error")})`);
    return "postponed";
  }
  if (result.outcome !== "erased") return "skipped";

  const failed: string[] = await runCleanupSteps(admin, userId, "cron.accountDeletions");
  const { error: auditError } = await admin.from("nexgigs_audit_log").insert({
    user_id: userId, action: "account.erased", resource_type: "profile", resource_id: userId, metadata: {},
  });
  if (auditError) {
    safeError("cron.accountDeletions.audit", auditError, "");
    failed.push("audit");
  }
  // Not a problem to note: once the sign-in is gone the address is too, so it can't be resent.
  // sendEmail logs its own failures.
  if (email) {
    const { subject, html } = accountErasedEmail();
    await sendEmail(email, subject, html);
  }

  // Always written, so a clean run clears anything an earlier attempt left.
  const { error: noteError } = await admin.rpc("nexgigs_note_erase_problems", { p_user_id: userId, p_problems: failed });
  if (noteError) safeError("cron.accountDeletions.noteProblems", noteError, "");
  for (const step of failed) problems.push(`${userId}: ${step} failed`);
  return "erased";
}
