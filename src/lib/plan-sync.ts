/**
 * Copies a member's plan from Stripe into nexgigs_subscriptions.
 *
 * It always asks Stripe for the customer's plans as they are now, instead of
 * trusting one webhook event: events can arrive late or out of order, and an
 * event about an old plan must not switch off the one that replaced it.
 */
import {
  accessStatus, currentPlan, graceEnd, isLate, isStripePlanId, livePlans, type PlanRow, type StripePlan,
} from "@/lib/plan-billing";

export interface PlanWrite {
  tier: string;
  status: string;
  stripe_subscription_id: string;
  founder_perk: false;
  price_monthly: number;
  current_period_end: string | null;
  stripe_status: string;
  cancel_at_period_end: boolean;
  next_tier: string | null;
  /** Left out while a late payment's days are already counting. */
  grace_ends_at?: null;
}

export interface PlanSyncDeps {
  listPlans(customerId: string): Promise<StripePlan[]>;
  readRow(userId: string): Promise<PlanRow | null>;
  /** False when a check that began later has already saved, so this one is out of date. */
  saveRow(userId: string, row: PlanWrite, startedAt: Date): Promise<boolean>;
  /** Starts the days for a late payment. False when they had already started, or a newer check has saved since. */
  startGrace(userId: string, subscriptionId: string, endsAt: string, startedAt: Date): Promise<boolean>;
  /** Marks a plan ended, only while the row is still about that subscription. False when out of date. */
  endRow(userId: string, subscriptionId: string, stripeStatus: string, startedAt: Date): Promise<boolean>;
  /** Tells the member. Must not throw. */
  tell(userId: string, message: { kind: "late" | "paused"; tier: string; until: string | null }): Promise<void>;
  now(): Date;
}

export interface PlanSyncResult {
  userId: string | null;
  tier: string | null;
  price: number;
  change: "started" | "changed" | "paused" | "ended" | null;
  /** More than one plan is billing this member. */
  duplicates: string[];
}

const NOTHING: PlanSyncResult = { userId: null, tier: null, price: 0, change: null, duplicates: [] };

export async function syncPlan(deps: PlanSyncDeps, customerId: string, knownUserId?: string): Promise<PlanSyncResult> {
  // Every change in Stripe sends an event, and its check begins after the
  // change. So the check that began last is the one to believe.
  const now = deps.now();
  const plans = await deps.listPlans(customerId);
  const plan = currentPlan(plans);
  const userId = knownUserId ?? plan?.userId ?? plans.find((p) => p.userId)?.userId ?? null;
  if (!userId) return NOTHING;
  const row = await deps.readRow(userId);
  const live = livePlans(plans);
  const duplicates = live.length > 1 ? live.map((p) => p.id) : [];
  if (!plan || plan.tier === null) return endPlan(deps, userId, row, plans, now);

  const sameSub = row?.stripe_subscription_id === plan.id;
  const late = isLate(plan.status);
  const running = late && sameSub && row?.grace_ends_at ? new Date(row.grace_ends_at) : null;
  const status = accessStatus(plan.status, running, now);
  const saved = await deps.saveRow(userId, {
    tier: plan.tier,
    status,
    stripe_subscription_id: plan.id,
    // A paid plan replaces any Founding free months, so the daily
    // founder-perks job never switches it off.
    founder_perk: false,
    price_monthly: plan.price,
    current_period_end: plan.periodEnd?.toISOString() ?? null,
    stripe_status: plan.status,
    cancel_at_period_end: plan.cancelAtPeriodEnd,
    next_tier: plan.nextTier,
    ...(late && sameSub ? {} : { grace_ends_at: null }),
  }, now);
  if (!saved) return { userId, tier: plan.tier, price: plan.price, change: null, duplicates };

  if (late && !running) {
    const until = graceEnd(now).toISOString();
    if (await deps.startGrace(userId, plan.id, until, now)) {
      await deps.tell(userId, { kind: "late", tier: plan.tier, until });
    }
  }
  const pausedNow = sameSub && row?.status === "active" && status !== "active";
  if (pausedNow) await deps.tell(userId, { kind: "paused", tier: plan.tier, until: null });

  const change = !sameSub ? "started" : pausedNow ? "paused" : row?.tier !== plan.tier ? "changed" : null;
  return { userId, tier: plan.tier, price: plan.price, change, duplicates };
}

/** No plan is billing: end the row, unless it's a free or admin-given plan or was never this customer's. */
async function endPlan(
  deps: PlanSyncDeps, userId: string, row: PlanRow | null, plans: readonly StripePlan[], startedAt: Date,
): Promise<PlanSyncResult> {
  const subscriptionId = row?.stripe_subscription_id;
  const ended = plans.find((p) => p.id === subscriptionId);
  if (!row || !isStripePlanId(subscriptionId) || !ended || row.status === "cancelled") return { ...NOTHING, userId };
  if (!(await deps.endRow(userId, subscriptionId, ended.status, startedAt))) return { ...NOTHING, userId };
  return { userId, tier: row.tier, price: 0, change: "ended", duplicates: [] };
}
