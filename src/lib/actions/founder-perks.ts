"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logAuditEvent } from "@/lib/audit";
import { safeError } from "@/lib/safe-error";
import { withinLimit } from "@/lib/request-limits";
import { grantFounderPlan, linkFounderAccount } from "@/lib/founder-link";
import {
  isFounderPerkPlan, mayGrantPerkPlan, parseLaunchDate, perkEndsAt, perkLastDay, planChange, switchDeadline,
  type FounderPerkPlan,
} from "@/lib/founder-perks";

type Fail = { ok: false; error: string };

export interface MyFounderPerks {
  number: number;
  plan: FounderPerkPlan | null;
  /** Until when they may switch once, ISO; null once switched, or before the first pick. */
  switchUntil: string | null;
  /** Last free day "YYYY-MM-DD", or null while launch day isn't set. */
  lastDay: string | null;
  ended: boolean;
  /** They pay for a plan already, so the free one is saved but not switched on. */
  paidPlanKept: boolean;
}

const SIGN_IN = "Sign in to see your founder perks.";
const LOAD_FAILED = "We couldn't load your founder perks. Please refresh the page.";
const SAVE_FAILED = "We couldn't save your plan. Please try again.";
const REFUSED: Record<"ended" | "already_switched" | "too_late", string> = {
  ended: "Your free months are over, so the plan can't change now.",
  already_switched: "You've already switched once. Your plan is set for the rest of your free months.",
  too_late: "The 30 days to switch have passed. Your plan is set for the rest of your free months.",
};

function launch() {
  return parseLaunchDate(process.env.NEXGIGS_LAUNCH_DATE);
}

/** The signed-in member's Founding perks, or null if they aren't a founder. */
export async function getMyFounderPerks(): Promise<{ ok: true; perks: MyFounderPerks | null } | Fail> {
  const { data: { user } } = await createClient().auth.getUser();
  if (!user) return { ok: false, error: SIGN_IN };

  // Picks up founders who had an account before they joined /founders.
  await linkFounderAccount(user.id);

  const admin = createAdminClient();
  const [founder, badge, subscription] = await Promise.all([
    admin.from("nexgigs_founders").select("perk_plan, perk_plan_chosen_at, perk_plan_switched_at")
      .eq("user_id", user.id).maybeSingle(),
    admin.from("nexgigs_founder_badges").select("founder_number").eq("user_id", user.id).maybeSingle(),
    admin.from("nexgigs_subscriptions").select("tier, status, founder_perk, stripe_subscription_id")
      .eq("user_id", user.id).maybeSingle(),
  ]);
  const error = founder.error ?? badge.error ?? subscription.error;
  if (error) return { ok: false, error: safeError("founderPerks.get", error, LOAD_FAILED) };
  if (!founder.data || !badge.data) return { ok: true, perks: null };

  const plan = isFounderPerkPlan(founder.data.perk_plan) ? founder.data.perk_plan : null;
  const chosenAt = founder.data.perk_plan_chosen_at ? new Date(founder.data.perk_plan_chosen_at) : null;
  const day = launch();
  const endsAt = day ? perkEndsAt(day) : null;
  const deadline = switchDeadline(chosenAt);
  const now = new Date();
  // A paid plan that ended since: the saved free plan turns back on (the daily job does this too).
  if (plan) {
    const granted = await grantFounderPlan(admin, user.id, plan, subscription.data, endsAt);
    if (granted.error) safeError("founderPerks.get.grant", granted.error, "");
  }
  return {
    ok: true,
    perks: {
      number: badge.data.founder_number,
      plan,
      switchUntil: plan && !founder.data.perk_plan_switched_at && deadline > now ? deadline.toISOString() : null,
      lastDay: day ? perkLastDay(day) : null,
      ended: endsAt !== null && now >= endsAt,
      paidPlanKept: plan !== null && !mayGrantPerkPlan(subscription.data),
    },
  };
}

/**
 * Picks (or once, switches) the founder's free plan and turns it on, unless
 * they already pay for one: then the choice is saved and their paid plan is
 * left alone.
 */
export async function chooseFounderPlan(plan: string): Promise<{ ok: true; perks: MyFounderPerks | null } | Fail> {
  if (!isFounderPerkPlan(plan)) return { ok: false, error: "Pick Pro Gigger or Business Starter." };
  const { data: { user } } = await createClient().auth.getUser();
  if (!user) return { ok: false, error: SIGN_IN };
  if (!(await withinLimit("founderPlanPerUser", user.id))) {
    return { ok: false, error: "That's a lot of changes in a few minutes. Wait a little, then try again." };
  }

  const admin = createAdminClient();
  const { data: founder, error: founderError } = await admin.from("nexgigs_founders")
    .select("id, perk_plan, perk_plan_chosen_at, perk_plan_switched_at").eq("user_id", user.id).maybeSingle();
  if (founderError) return { ok: false, error: safeError("founderPerks.choose.lookup", founderError, SAVE_FAILED) };
  if (!founder) return { ok: false, error: "Founder perks are for the first 100 Milwaukee founders." };

  const day = launch();
  const endsAt = day ? perkEndsAt(day) : null;
  const now = new Date();
  const change = planChange({
    plan: isFounderPerkPlan(founder.perk_plan) ? founder.perk_plan : null,
    chosenAt: founder.perk_plan_chosen_at ? new Date(founder.perk_plan_chosen_at) : null,
    switchedAt: founder.perk_plan_switched_at ? new Date(founder.perk_plan_switched_at) : null,
    endsAt,
  }, plan, now);
  if (!change.ok) return { ok: false, error: REFUSED[change.reason] };

  if (change.kind !== "same") {
    // Conditional on the row as read, so two quick taps can't both switch.
    let update = admin.from("nexgigs_founders").update(
      change.kind === "first"
        ? { perk_plan: plan, perk_plan_chosen_at: now.toISOString() }
        : { perk_plan: plan, perk_plan_switched_at: now.toISOString() },
    ).eq("id", founder.id);
    update = change.kind === "first" ? update.is("perk_plan", null) : update.is("perk_plan_switched_at", null);
    const { data: saved, error: saveError } = await update.select("id");
    if (saveError) return { ok: false, error: safeError("founderPerks.choose.save", saveError, SAVE_FAILED) };
    if (!saved?.length) return { ok: false, error: "Your plan just changed in another tab. Refresh the page to see it." };
  }

  // Turn on what is saved now: another tab may have switched since we read.
  const [{ data: saved, error: savedError }, { data: existing, error: subError }] = await Promise.all([
    admin.from("nexgigs_founders").select("perk_plan").eq("id", founder.id).maybeSingle(),
    admin.from("nexgigs_subscriptions").select("tier, status, founder_perk, stripe_subscription_id").eq("user_id", user.id).maybeSingle(),
  ]);
  const readError = savedError ?? subError;
  if (readError) return { ok: false, error: safeError("founderPerks.choose.subscription", readError, SAVE_FAILED) };
  const savedPlan = isFounderPerkPlan(saved?.perk_plan) ? saved.perk_plan : plan;
  const granted = await grantFounderPlan(admin, user.id, savedPlan, existing, endsAt);
  if (granted.error) return { ok: false, error: safeError("founderPerks.choose.grant", granted.error, SAVE_FAILED) };

  logAuditEvent(user.id, "founder.plan_chosen", "user", user.id, { plan, kind: change.kind }).catch(() => {});
  revalidatePath("/settings");
  return getMyFounderPerks();
}
