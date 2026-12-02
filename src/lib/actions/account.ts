"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe";
import { sendEmail } from "@/lib/email";
import { deletionRequestedEmail } from "@/lib/emails/account";
import { logAuditEvent } from "@/lib/audit";
import { safeError } from "@/lib/safe-error";
import { withinLimit } from "@/lib/request-limits";
import { DELETE_CONFIRM_WORD, parseBlockers, type Blocker } from "@/lib/account-deletion";

type Fail = { ok: false; error: string };

export interface AccountStatus {
  shopClosedAt: string | null;
  deletionScheduledFor: string | null;
  /** Whether they have a shop or listings at all, so "Close shop" only shows when it means something. */
  hasShop: boolean;
  blockers: Blocker[];
}

const SIGN_IN = "Sign in to manage your account";
const TOO_MANY = "That's a lot of changes in a few minutes. Wait a little, then try again.";

// Sentences the SQL functions raise on purpose. 42501 is also Postgres's own
// permission error, which names tables, so that one is checked for.
const PLAIN_ERRORS = new Set(["22023", "P0001", "P0002", "42501"]);
function sqlError(scope: string, error: { code?: string; message?: string } | null, fallback: string): string {
  if (error?.code && PLAIN_ERRORS.has(error.code) && error.message
      && !/row-level security|permission denied/i.test(error.message)) return error.message;
  return safeError(scope, error, fallback);
}

/** Shop and deletion state for the signed-in member, with anything that stops a deletion. */
export async function getAccountStatus(): Promise<{ ok: true; status: AccountStatus } | Fail> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: SIGN_IN };

  const failed = "We couldn't load your account settings. Please refresh the page.";
  const [profile, blockers, items, storefront] = await Promise.all([
    supabase.rpc("nexgigs_my_profile").select("shop_closed_at, deletion_scheduled_for").maybeSingle(),
    supabase.rpc("nexgigs_my_deletion_blockers"),
    supabase.from("nexgigs_shop_items").select("id", { count: "exact", head: true }).eq("seller_id", user.id),
    supabase.from("nexgigs_storefronts").select("id").eq("user_id", user.id).maybeSingle(),
  ]);
  if (profile.error || !profile.data) return { ok: false, error: safeError("account.status", profile.error, failed) };
  if (blockers.error) return { ok: false, error: safeError("account.blockers", blockers.error, failed) };

  return {
    ok: true,
    status: {
      shopClosedAt: profile.data.shop_closed_at,
      deletionScheduledFor: profile.data.deletion_scheduled_for,
      hasShop: Boolean(storefront.data) || (items.count ?? 0) > 0,
      blockers: parseBlockers(blockers.data),
    },
  };
}

/**
 * Close the shop (no new orders, listings out of search, the shop page says
 * it's closed) or reopen it. Orders already placed carry on.
 */
export async function setShopClosed(closed: boolean): Promise<{ ok: true; closedAt: string | null } | Fail> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: SIGN_IN };
  if (!(await withinLimit("accountPerUser", user.id))) return { ok: false, error: TOO_MANY };

  const { data, error } = await supabase.rpc("nexgigs_set_shop_closed", { p_closed: closed === true });
  if (error) {
    return { ok: false, error: sqlError("account.setShopClosed", error, `We couldn't ${closed ? "close" : "reopen"} your shop. Please try again.`) };
  }
  await logAuditEvent(user.id, closed ? "account.shop_closed" : "account.shop_reopened", "profile", user.id);
  revalidatePath("/store/[slug]", "page");
  revalidatePath("/settings/account");
  return { ok: true, closedAt: data ?? null };
}

/**
 * Start the 30 days. Refused while orders or gigs are still open. Closes the
 * shop, emails the member the date, sets any paid plan to end with its
 * current month, and signs them out everywhere. Ends on the public deletion
 * page.
 */
export async function requestAccountDeletion(confirmation: string): Promise<Fail> {
  if (typeof confirmation !== "string" || confirmation.trim().toUpperCase() !== DELETE_CONFIRM_WORD) {
    return { ok: false, error: `Type ${DELETE_CONFIRM_WORD} to confirm.` };
  }
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: SIGN_IN };
  if (!(await withinLimit("accountPerUser", user.id))) return { ok: false, error: TOO_MANY };

  const { data: scheduledFor, error } = await supabase.rpc("nexgigs_request_account_deletion");
  if (error || !scheduledFor) {
    return { ok: false, error: sqlError("account.requestDeletion", error, "We couldn't start deleting your account. Please try again.") };
  }
  await logAuditEvent(user.id, "account.deletion_requested", "profile", user.id, { scheduled_for: scheduledFor });

  // Each of these is worth doing but not worth failing over: the database
  // already hides the account and the daily job finishes the rest.
  const { data: me } = await supabase.rpc("nexgigs_my_profile").select("first_name").maybeSingle();
  await Promise.all([
    markLeaving(user.id, scheduledFor),
    endPaidPlanWithPeriod(user.id, true),
    user.email
      ? sendEmail(user.email, ...emailParts(deletionRequestedEmail({ firstName: me?.first_name ?? "", scheduledFor })))
      : Promise.resolve(),
  ]);

  await supabase.auth.signOut({ scope: "global" });
  revalidatePath("/store/[slug]", "page");
  redirect("/account/delete?requested=1");
}

/** Undo a deletion request during the 30 days, from the page shown after signing back in. */
export async function keepAccount(): Promise<Fail> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: SIGN_IN };
  if (!(await withinLimit("accountPerUser", user.id))) return { ok: false, error: TOO_MANY };

  const { data: undone, error } = await supabase.rpc("nexgigs_cancel_account_deletion");
  if (error) {
    return { ok: false, error: sqlError("account.keep", error, "We couldn't keep your account. Please try again, or contact support.") };
  }
  await markLeaving(user.id, null);
  if (undone) {
    await endPaidPlanWithPeriod(user.id, false);
    await logAuditEvent(user.id, "account.deletion_cancelled", "profile", user.id);
    revalidatePath("/store/[slug]", "page");
  }
  redirect(undone ? "/settings/account?kept=1" : "/dashboard");
}

// ── Helpers ─────────────────────────────────────────────────────────────

function emailParts(email: { subject: string; html: string }): [string, string] {
  return [email.subject, email.html];
}

/**
 * Notes the deletion date on the sign-in itself, so the page middleware can
 * send someone who signs back in to "Keep my account" without a database
 * lookup on every page. The profile stays the record; this is only the hint.
 */
async function markLeaving(userId: string, scheduledFor: string | null): Promise<void> {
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
 * delete their account, and carries on if they keep it.
 */
async function endPaidPlanWithPeriod(userId: string, end: boolean): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: plan } = await admin
      .from("nexgigs_subscriptions")
      .select("stripe_subscription_id, status")
      .eq("user_id", userId)
      .maybeSingle();
    if (!plan?.stripe_subscription_id || plan.status !== "active") return;
    await stripe.subscriptions.update(plan.stripe_subscription_id, { cancel_at_period_end: end });
  } catch (err) {
    safeError("account.paidPlan", err, "");
  }
}
