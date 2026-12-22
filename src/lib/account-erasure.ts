import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe";
import { sendNotification } from "@/lib/notifications";
import { isLate, isStripePlanId, stillBills } from "@/lib/plan-billing";
import { endStripePlan } from "@/lib/stripe-plans";
import { safeError } from "@/lib/safe-error";

/**
 * The server-side steps of deleting an account, shared by the member's own
 * actions (lib/actions/account.ts), the admin tools
 * (lib/actions/admin-deletions.ts) and the daily erase job
 * (app/api/cron/account-deletions). The rules live in the database
 * (supabase/migrations/20261212000000 and 20261213000000).
 */

type Admin = ReturnType<typeof createAdminClient>;

/** Clean-up steps after the database erase, in the order they run. Each can be retried on its own. */
export const CLEANUP_STEPS = ["files", "plan", "founder", "signIn"] as const;
export type CleanupStep = (typeof CLEANUP_STEPS)[number];

/** Label on a Stripe plan that was ended by an account deletion request. */
const ENDED_WITH_ACCOUNT = "nexgigs_ended_with_account";
/** Its value when a switch to a cheaper plan was still to come. */
const HAD_SWITCH = "had_switch";

/** Storage folders a member's uploads live in (see lib/actions/uploads.ts and profile-images.ts). */
const FOLDERS = (userId: string): Array<[bucket: string, folder: string]> => [
  ["avatars", userId],
  ["portfolio", userId],
  ["portfolio", `shop_${userId}`],
  ["shop", userId],
];

// Sentences the SQL functions raise on purpose. 42501 is also Postgres's own
// permission error, which names tables, so that one is checked for.
const PLAIN_ERRORS = new Set(["22023", "P0001", "P0002", "42501"]);

/** The database's own sentence when it raised one on purpose, otherwise a logged, generic message. */
export function accountSqlError(scope: string, error: { code?: string; message?: string } | null, fallback: string): string {
  if (error?.code && PLAIN_ERRORS.has(error.code) && error.message
      && !/row-level security|permission denied/i.test(error.message)) return error.message;
  return safeError(scope, error, fallback);
}

/**
 * Notes the deletion date on the sign-in itself, so the page middleware can
 * send someone who signs back in to "Keep my account" without a database
 * lookup on every page. The profile stays the record; this is only the hint.
 */
export async function markLeaving(userId: string, scheduledFor: string | null): Promise<void> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.auth.admin.updateUserById(userId, {
      app_metadata: { deletion_scheduled_for: scheduledFor },
    });
    if (error) safeError("account.markLeaving", error, "");
  } catch (err) {
    safeError("account.markLeaving", err, "");
  }
}

/**
 * A paid plan ends with the month already paid for when someone asks to
 * delete their account, and carries on if they keep it. The plan is labelled
 * when this ends it, so keeping the account never restarts a plan the member
 * had already cancelled themselves. One behind on payment ends right away.
 */
export async function endPaidPlanWithPeriod(userId: string, end: boolean): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: plan } = await admin
      .from("nexgigs_subscriptions")
      .select("stripe_subscription_id, status")
      .eq("user_id", userId)
      .maybeSingle();
    if (!plan?.stripe_subscription_id || !stillBills(plan)) return;
    const sub = await stripe.subscriptions.retrieve(plan.stripe_subscription_id);
    const endedHere = Boolean(sub.metadata?.[ENDED_WITH_ACCOUNT]);
    if (!end) {
      if (endedHere) {
        await stripe.subscriptions.update(sub.id, { cancel_at_period_end: false, metadata: { [ENDED_WITH_ACCOUNT]: "" } });
        if (sub.metadata[ENDED_WITH_ACCOUNT] === HAD_SWITCH) {
          await sendNotification({
            userId,
            type: "system",
            title: "Choose your cheaper plan again",
            body: "Your plan is back, but the switch you had coming up was dropped. Pick it again to pay less next month.",
            link: "/subscription",
          });
        }
      }
      return;
    }
    const late = isLate(sub.status);
    if (sub.status === "canceled" || (!late && (endedHere || sub.cancel_at_period_end || sub.cancel_at))) return;
    await endStripePlan(sub, { [ENDED_WITH_ACCOUNT]: sub.schedule ? HAD_SWITCH : "1" });
  } catch (err) {
    safeError("account.paidPlan", err, "");
  }
}

/**
 * Runs the clean-up steps for an erased account and returns the ones that
 * failed. Every step is safe to run again: files already gone, a plan
 * already cancelled and a sign-in already removed all count as done.
 * Details go to the server logs under `scope`, never back to the caller.
 */
export async function runCleanupSteps(admin: Admin, userId: string, scope: string): Promise<CleanupStep[]> {
  const run: Record<CleanupStep, () => Promise<void>> = {
    files: () => removeUploads(admin, userId),
    plan: () => cancelPaidPlan(admin, userId),
    founder: () => unlinkFounder(admin, userId),
    signIn: () => removeSignIn(admin, userId),
  };
  const failed: CleanupStep[] = [];
  for (const step of CLEANUP_STEPS) {
    try {
      await run[step]();
    } catch (err) {
      safeError(`${scope}.${step}`, err, "");
      failed.push(step);
    }
  }
  return failed;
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
  const { data: plan, error } = await admin
    .from("nexgigs_subscriptions")
    .select("stripe_subscription_id, status")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!plan?.stripe_subscription_id || plan.status === "cancelled") return;
  // A plan an admin added has a marker here, not a Stripe id.
  if (isStripePlanId(plan.stripe_subscription_id)) {
    const subscription = await stripe.subscriptions.retrieve(plan.stripe_subscription_id);
    if (subscription.status !== "canceled") await stripe.subscriptions.cancel(plan.stripe_subscription_id);
  }
  const { error: updateError } = await admin.from("nexgigs_subscriptions").update({ status: "cancelled" }).eq("user_id", userId);
  if (updateError) throw updateError;
}

/**
 * Takes the Founding member badge off an erased account and frees the founder
 * row, so the number never shows on a deleted profile. The sign-in is only
 * soft-deleted, so the foreign keys never fire on their own.
 */
async function unlinkFounder(admin: Admin, userId: string): Promise<void> {
  const { error: badgeError } = await admin.from("nexgigs_founder_badges").delete().eq("user_id", userId);
  if (badgeError) throw badgeError;
  const { error: founderError } = await admin.from("nexgigs_founders").update({ user_id: null, linked_at: null, perk_plan: null, perk_plan_chosen_at: null, perk_plan_switched_at: null })
    .eq("user_id", userId);
  if (founderError) throw founderError;
  // The free Founding plan ends with the account; paid plans are handled by the plan step.
  const { error: perkError } = await admin.from("nexgigs_subscriptions").update({ status: "expired" })
    .eq("user_id", userId).eq("founder_perk", true);
  if (perkError) throw perkError;
}

/**
 * Soft-deletes the sign-in: Supabase scrubs the email and removes the login
 * but keeps the row, because orders and reviews point at the profile that
 * points at it. Already gone counts as done, so a retry is harmless.
 */
async function removeSignIn(admin: Admin, userId: string): Promise<void> {
  const { error } = await admin.auth.admin.deleteUser(userId, true);
  if (error && !isUserGone(error)) throw error;
}

/** Supabase's answer for a sign-in that is already deleted. */
export function isUserGone(error: { status?: number; code?: string; message?: string }): boolean {
  return error.status === 404 || error.code === "user_not_found" || /user not found/i.test(error.message ?? "");
}
