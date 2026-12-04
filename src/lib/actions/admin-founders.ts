"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isAdmin } from "@/lib/actions/admin";
import { createClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit";
import { safeError } from "@/lib/safe-error";
import { accountSqlError } from "@/lib/account-erasure";
import { isFounderPerkPlan, type FounderPerkPlan } from "@/lib/founder-perks";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email";
import { founderPlayInviteEmail } from "@/lib/emails/founders";
import { PLAY_MARK_LIMIT as MARK_LIMIT, type FounderDevice, type FounderOffer } from "@/lib/founders";

export interface AdminFounder {
  id: string;
  email: string;
  firstName: string;
  zipCode: string;
  inLaunchArea: boolean;
  offers: FounderOffer;
  businessName: string | null;
  instagram: string | null;
  device: FounderDevice;
  playEmail: string | null;
  referralCode: string;
  referrals: number;
  /** Where they came from: a ?src= code, "invite" for an invite link, or null if we can't tell. */
  source: string | null;
  unsubscribed: boolean;
  playAddedAt: string | null;
  createdAt: string;
  /** 1 to 100 for founders, null for the waitlist. */
  founderNumber: number | null;
  /** The NexGigs account that has the perks, once linked. */
  linkedUserId: string | null;
  perkPlan: FounderPerkPlan | null;
}

type Fail = { ok: false; error: string };

/** Most founders we'd ever list on one screen; the launch is 100 spots plus a waitlist. */
const LIST_LIMIT = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getAdminFounders(): Promise<{ ok: true; founders: AdminFounder[] } | Fail> {
  if (!(await isAdmin())) return { ok: false, error: "Admin access required." };
  const admin = createAdminClient();
  const [{ data, error }, numbers] = await Promise.all([
    admin
      .from("nexgigs_founders")
      .select("id, email, first_name, zip_code, in_launch_area, offers, business_name, instagram, device, play_email, referral_code, referred_by, signup_source, unsubscribed_at, play_added_at, created_at, user_id, perk_plan")
      .order("created_at", { ascending: true })
      .limit(LIST_LIMIT),
    admin.rpc("nexgigs_founder_numbers"),
  ]);
  if (numbers.error) console.error("[admin-founders.numbers]", numbers.error.message);
  const numberById = new Map((numbers.data ?? []).map((n) => [n.founder_id, n.founder_number]));
  if (error) {
    console.error("[admin-founders.list]", error.message);
    return { ok: false, error: "Couldn't load founders. Try again." };
  }
  const rows = data ?? [];
  const referrals = new Map<string, number>();
  for (const row of rows) {
    if (row.referred_by) referrals.set(row.referred_by, (referrals.get(row.referred_by) ?? 0) + 1);
  }
  return {
    ok: true,
    founders: rows.map((row) => ({
      id: row.id,
      email: row.email,
      firstName: row.first_name,
      zipCode: row.zip_code,
      inLaunchArea: row.in_launch_area,
      offers: row.offers as FounderOffer, // the table's check constraint limits it to these
      businessName: row.business_name,
      instagram: row.instagram,
      device: row.device as FounderDevice,
      playEmail: row.play_email,
      referralCode: row.referral_code,
      referrals: referrals.get(row.id) ?? 0,
      source: row.signup_source ?? (row.referred_by ? "invite" : null),
      unsubscribed: row.unsubscribed_at !== null,
      playAddedAt: row.play_added_at,
      createdAt: row.created_at,
      founderNumber: numberById.get(row.id) ?? null,
      linkedUserId: row.user_id,
      perkPlan: isFounderPerkPlan(row.perk_plan) ? row.perk_plan : null,
    })),
  };
}

/**
 * After pasting these founders' Google accounts into the Play Console tester
 * list: record it and email each one the opt-in link. Only founders not
 * already marked are touched, so pressing twice sends nothing twice.
 */
export async function adminMarkAddedToPlay(ids: string[]): Promise<{ ok: true; marked: number; emailed: number; failed: number } | Fail> {
  if (!(await isAdmin())) return { ok: false, error: "Admin access required." };
  if (!Array.isArray(ids) || ids.length === 0) return { ok: false, error: "Pick at least one founder." };
  if (ids.length > MARK_LIMIT) return { ok: false, error: `Mark up to ${MARK_LIMIT} at a time.` };
  if (!ids.every((id) => typeof id === "string" && UUID.test(id))) return { ok: false, error: "Some of those aren't founders." };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("nexgigs_founders")
    .select("id, first_name, email, play_email, manage_token, unsubscribed_at")
    .in("id", ids)
    .eq("device", "android")
    .is("play_added_at", null);
  if (error) {
    console.error("[admin-founders.mark]", error.message);
    return { ok: false, error: "Couldn't load those founders. Try again." };
  }

  // Email first, then record only the ones that worked, so a failed email
  // leaves the founder in the waiting list to try again.
  const candidates = data ?? [];
  const outcomes = await Promise.all(candidates.map(async (f) => {
    // Someone who stopped our emails is recorded as added, just not emailed.
    if (f.unsubscribed_at !== null) return { id: f.id, emailed: false, done: true };
    const { subject, html } = founderPlayInviteEmail({ firstName: f.first_name, playEmail: f.play_email ?? f.email, manageToken: f.manage_token });
    const sent = await sendEmail(f.email, subject, html);
    if (!sent.success) console.error("[admin-founders.mark] invite not sent:", sent.error);
    return { id: f.id, emailed: sent.success, done: sent.success };
  }));

  const doneIds = outcomes.filter((o) => o.done).map((o) => o.id);
  if (doneIds.length > 0) {
    const { error: markError } = await admin.from("nexgigs_founders")
      .update({ play_added_at: new Date().toISOString() })
      .in("id", doneIds).is("play_added_at", null);
    if (markError) {
      console.error("[admin-founders.mark]", markError.message);
      return { ok: false, error: "The emails went out, but saving failed. Don't press again; refresh and check." };
    }
  }
  return { ok: true, marked: doneIds.length, emailed: outcomes.filter((o) => o.emailed).length, failed: candidates.length - doneIds.length };
}

async function adminId(): Promise<string | null> {
  if (!(await isAdmin())) return null;
  const { data: { user } } = await createClient().auth.getUser();
  return user?.id ?? null;
}

const linkInput = z.object({
  founderId: z.string().regex(UUID),
  email: z.string().trim().toLowerCase().email().max(320),
});

/**
 * Gives a founder their perks on an account with a different email from the
 * one they used on /founders (they asked support). Same email links by itself.
 */
export async function adminLinkFounder(founderId: string, email: string): Promise<{ ok: true; founderNumber: number } | Fail> {
  const id = await adminId();
  if (!id) return { ok: false, error: "Admin access required." };
  const parsed = linkInput.safeParse({ founderId, email });
  if (!parsed.success) return { ok: false, error: "Enter the email the founder signs in to NexGigs with." };

  const admin = createAdminClient();
  const { data: members, error: findError } = await admin.rpc("nexgigs_admin_find_member", { p_email: parsed.data.email });
  if (findError) return { ok: false, error: safeError("adminFounders.find", findError, "We couldn't look that up. Please try again.") };
  const member = members?.[0];
  if (!member || member.erased_at) return { ok: false, error: "No NexGigs account uses that email." };

  const { data: number, error } = await admin.rpc("nexgigs_admin_link_founder", { p_founder_id: parsed.data.founderId, p_user_id: member.id });
  // The function's own P0001 sentences are written for people (see the migration); anything else is logged.
  if (error) return { ok: false, error: accountSqlError("adminFounders.link", error, "We couldn't link that founder. Please try again.") };
  await logAuditEvent(id, "admin.action", "founder", parsed.data.founderId, { action: "founder_linked", user_id: member.id });
  revalidatePath("/admin");
  return { ok: true, founderNumber: number };
}

/** Undoes a link made to the wrong account: badge off, free plan off, founder free to link again. */
export async function adminUnlinkFounder(founderId: string): Promise<{ ok: true } | Fail> {
  const id = await adminId();
  if (!id) return { ok: false, error: "Admin access required." };
  if (typeof founderId !== "string" || !UUID.test(founderId)) return { ok: false, error: "That isn't a founder." };

  const admin = createAdminClient();
  const { data: founder, error: findError } = await admin.from("nexgigs_founders").select("user_id").eq("id", founderId).maybeSingle();
  if (findError) return { ok: false, error: safeError("adminFounders.unlink.find", findError, "We couldn't load that founder. Please try again.") };
  const userId = founder?.user_id;
  if (!userId) return { ok: false, error: "That founder isn't linked to an account." };

  // Plan choice resets too, so the right account gets its own pick and switch.
  const steps = [
    () => admin.from("nexgigs_founder_badges").delete().eq("user_id", userId),
    () => admin.from("nexgigs_subscriptions").update({ status: "expired" }).eq("user_id", userId).eq("founder_perk", true),
    () => admin.from("nexgigs_founders")
      .update({ user_id: null, linked_at: null, perk_plan: null, perk_plan_chosen_at: null, perk_plan_switched_at: null })
      .eq("id", founderId),
  ];
  for (const step of steps) {
    const { error } = await step();
    if (error) return { ok: false, error: safeError("adminFounders.unlink", error, "The unlink stopped partway. Press it again to finish.") };
  }
  await logAuditEvent(id, "admin.action", "founder", founderId, { action: "founder_unlinked", user_id: userId });
  revalidatePath("/admin");
  return { ok: true };
}
