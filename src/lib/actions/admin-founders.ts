"use server";

import { isAdmin } from "@/lib/actions/admin";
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
  unsubscribed: boolean;
  playAddedAt: string | null;
  createdAt: string;
}

type Fail = { ok: false; error: string };

/** Most founders we'd ever list on one screen; the launch is 100 spots plus a waitlist. */
const LIST_LIMIT = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getAdminFounders(): Promise<{ ok: true; founders: AdminFounder[] } | Fail> {
  if (!(await isAdmin())) return { ok: false, error: "Admin access required." };
  const { data, error } = await createAdminClient()
    .from("nexgigs_founders")
    .select("id, email, first_name, zip_code, in_launch_area, offers, business_name, instagram, device, play_email, referral_code, referred_by, unsubscribed_at, play_added_at, created_at")
    .order("created_at", { ascending: true })
    .limit(LIST_LIMIT);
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
      unsubscribed: row.unsubscribed_at !== null,
      playAddedAt: row.play_added_at,
      createdAt: row.created_at,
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
