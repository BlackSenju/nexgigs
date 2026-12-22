import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { notifyDiscord } from "@/lib/discord";
import { sendEmail } from "@/lib/email";
import { planPaymentFailedEmail, planPausedEmail } from "@/lib/emails/plan";
import { sendNotification } from "@/lib/notifications";
import { formatPlanDate, isStripePlanId, planName, type PlanRow } from "@/lib/plan-billing";
import { syncPlan, type PlanSyncDeps, type PlanSyncResult } from "@/lib/plan-sync";
import { safeError } from "@/lib/safe-error";
import { customerExists } from "@/lib/stripe";
import { listStripePlans, stripePlanCustomer } from "@/lib/stripe-plans";

type Admin = ReturnType<typeof createAdminClient>;

const PLAN_COLUMNS =
  "tier, status, stripe_subscription_id, founder_perk, current_period_end, stripe_status, cancel_at_period_end, grace_ends_at, next_tier";
/** Postgres: the member this row is for doesn't exist here. */
const NO_SUCH_MEMBER = "23503";

export async function readPlanRow(admin: Admin, userId: string): Promise<PlanRow | null> {
  const { data, error } = await admin.from("nexgigs_subscriptions").select(PLAN_COLUMNS).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * The Stripe customer that pays for this member's plan. The plan's own
 * customer comes first: if the profile's id was ever lost or replaced, the
 * old customer would still be the one paying.
 */
export async function planCustomer(row: PlanRow | null, savedCustomerId: string | null | undefined): Promise<string | null> {
  if (isStripePlanId(row?.stripe_subscription_id)) {
    const customer = await stripePlanCustomer(row.stripe_subscription_id);
    if (customer) return customer;
  }
  // One saved under an old Stripe account isn't there for this key.
  return savedCustomerId && (await customerExists(savedCustomerId)) ? savedCustomerId : null;
}

/** Matches a row last checked before this one began. */
const notNewerThan = (startedAt: Date) => `plan_synced_at.is.null,plan_synced_at.lte."${startedAt.toISOString()}"`;

function syncDeps(admin: Admin): PlanSyncDeps {
  return {
    listPlans: listStripePlans,
    readRow: (userId) => readPlanRow(admin, userId),
    async saveRow(userId, row, startedAt) {
      const values = { ...row, plan_synced_at: startedAt.toISOString() };
      const update = await admin.from("nexgigs_subscriptions").update(values)
        .eq("user_id", userId).or(notNewerThan(startedAt)).select("user_id");
      if (update.error) throw update.error;
      if ((update.data?.length ?? 0) > 0) return true;
      // No row yet, or a newer check already saved one: then this adds nothing.
      const insert = await admin.from("nexgigs_subscriptions")
        .upsert({ user_id: userId, ...values }, { onConflict: "user_id", ignoreDuplicates: true }).select("user_id");
      if (insert.error?.code === NO_SUCH_MEMBER) {
        safeError("plans.saveRow", insert.error, "");
        return false;
      }
      if (insert.error) throw insert.error;
      return (insert.data?.length ?? 0) > 0;
    },
    async startGrace(userId, subscriptionId, endsAt, startedAt) {
      const { data, error } = await admin.from("nexgigs_subscriptions").update({ grace_ends_at: endsAt })
        .eq("user_id", userId).eq("stripe_subscription_id", subscriptionId).is("grace_ends_at", null)
        // Only on the row this check saved: the member may have paid since.
        .eq("plan_synced_at", startedAt.toISOString())
        .select("user_id");
      if (error) throw error;
      return (data?.length ?? 0) > 0;
    },
    async endRow(userId, subscriptionId, stripeStatus, startedAt) {
      const { data, error } = await admin.from("nexgigs_subscriptions").update({
        status: "cancelled", stripe_status: stripeStatus, cancel_at_period_end: false, grace_ends_at: null, next_tier: null,
        plan_synced_at: startedAt.toISOString(),
      }).eq("user_id", userId).eq("stripe_subscription_id", subscriptionId).or(notNewerThan(startedAt)).select("user_id");
      if (error) throw error;
      return (data?.length ?? 0) > 0;
    },
    tell: (userId, message) => tellMember(admin, userId, message),
    now: () => new Date(),
  };
}

/** A notification in the app and an email. A miss is logged: the plan itself is already saved. */
const tellMember = async (admin: Admin, ...[userId, message]: Parameters<PlanSyncDeps["tell"]>): Promise<void> => {
  const late = message.kind === "late" && message.until !== null;
  const results = await Promise.allSettled([
    sendNotification({
      userId,
      type: "system",
      title: late ? "Your payment didn't go through" : "Your plan is paused",
      body: late
        ? `Fix it by ${formatPlanDate(message.until!)} to keep your ${planName(message.tier)} features.`
        : `Pay what's due and your ${planName(message.tier)} features come back.`,
      link: "/subscription",
    }),
    emailMember(admin, userId, late
      ? planPaymentFailedEmail({ tier: message.tier, until: message.until! })
      : planPausedEmail({ tier: message.tier })),
  ]);
  for (const result of results) {
    if (result.status === "rejected") safeError("plans.tellMember", result.reason, "");
  }
};

async function emailMember(admin: Admin, userId: string, template: { subject: string; html: string }): Promise<void> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error) throw error;
  if (data.user?.email) await sendEmail(data.user.email, template.subject, template.html);
}

/** Copies the customer's plan from Stripe and tells the owner what changed. */
export async function syncPlanFromStripe(admin: Admin, customerId: string, userId: string): Promise<PlanSyncResult> {
  const result = await syncPlan(syncDeps(admin), customerId, userId);
  if (result.change === "started" || result.change === "changed") {
    await notifyDiscord("subscription_upgraded", { name: userId, tier: result.tier ?? "", price: result.price });
  }
  if (result.change === "paused" || result.change === "ended") {
    await notifyDiscord("security_alert", { message: `Subscription ${result.change} for user ${userId}`, user: userId });
  }
  if (result.duplicates.length > 0) {
    await notifyDiscord("security_alert", {
      message: `User ${userId} is being billed for more than one plan: ${result.duplicates.join(", ")}. Cancel and refund the extra one in Stripe.`,
      user: userId,
    });
  }
  return result;
}
