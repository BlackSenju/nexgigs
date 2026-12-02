import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe";
import { sendEmail } from "@/lib/email";
import { accountErasedEmail } from "@/lib/emails/account";
import { safeError } from "@/lib/safe-error";
import { apiError } from "@/lib/api-response";

/**
 * GET /api/cron/account-deletions — daily (vercel.json).
 *
 * Finishes deleting accounts whose 30 days are up:
 * 1. nexgigs_erase_account wipes the profile and personal records, or
 *    postpones a week if something new is open (a dispute, say);
 * 2. their uploaded files are removed from storage;
 * 3. a paid plan still running is cancelled;
 * 4. their sign-in is soft-deleted: Supabase scrubs the email and removes
 *    the login, but keeps the row, because their orders and reviews point at
 *    the profile that points at it;
 * 5. they get a last email saying it's done.
 * Each account is its own step, so one failure doesn't stop the rest; a
 * failed step after the erase is retried by hand from the logs.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Accounts per run. Each one is a handful of calls; this keeps a run well under a minute. */
const BATCH = 25;

/** Storage folders a member's uploads live in (see lib/actions/uploads.ts and profile-images.ts). */
const FOLDERS = (userId: string): Array<[bucket: string, folder: string]> => [
  ["avatars", userId],
  ["portfolio", userId],
  ["portfolio", `shop_${userId}`],
  ["shop", userId],
];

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
  const outcome = (data as { outcome?: string } | null)?.outcome;
  if (outcome === "postponed") return "postponed";
  if (outcome !== "erased") return "skipped";

  const step = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (err) {
      problems.push(`${userId}: ${name} failed (${safeError(`cron.accountDeletions.${name}`, err, "error")})`);
    }
  };

  await step("files", () => removeUploads(admin, userId));
  await step("plan", () => cancelPaidPlan(admin, userId));
  await step("signIn", async () => {
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId, true);
    if (deleteError) throw deleteError;
  });
  await step("audit", async () => {
    await admin.from("nexgigs_audit_log").insert({
      user_id: userId, action: "account.erased", resource_type: "profile", resource_id: userId, metadata: {},
    });
  });
  if (email) {
    const { subject, html } = accountErasedEmail();
    await step("email", async () => { await sendEmail(email, subject, html); });
  }
  return "erased";
}

async function removeUploads(admin: Admin, userId: string): Promise<void> {
  for (const [bucket, folder] of FOLDERS(userId)) {
    // Each upload is one file directly in the folder; loop in case there are more than a page.
    for (let round = 0; round < 20; round += 1) {
      const { data: files, error } = await admin.storage.from(bucket).list(folder, { limit: 100 });
      if (error) {
        // A bucket this project doesn't have isn't a problem.
        if (/not found/i.test(error.message)) break;
        throw error;
      }
      const paths = (files ?? []).filter((file) => file.id).map((file) => `${folder}/${file.name}`);
      if (paths.length === 0) break;
      const { error: removeError } = await admin.storage.from(bucket).remove(paths);
      if (removeError) throw removeError;
    }
  }
}

async function cancelPaidPlan(admin: Admin, userId: string): Promise<void> {
  const { data: plan } = await admin
    .from("nexgigs_subscriptions")
    .select("stripe_subscription_id, status")
    .eq("user_id", userId)
    .maybeSingle();
  if (!plan?.stripe_subscription_id || plan.status === "cancelled") return;
  const subscription = await stripe.subscriptions.retrieve(plan.stripe_subscription_id);
  if (subscription.status !== "canceled") await stripe.subscriptions.cancel(plan.stripe_subscription_id);
  await admin.from("nexgigs_subscriptions").update({ status: "cancelled" }).eq("user_id", userId);
}
