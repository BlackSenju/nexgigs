"use server";

import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { unstable_noStore as noStore } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email";
import { notifyDiscord } from "@/lib/discord";
import { founderWelcomeEmail } from "@/lib/emails/founders";
import {
  FOUNDER_LIMIT, founderSignupSchema, founderStanding, isLaunchAreaZip, isReferralCode, makeReferralCode,
  type FounderDevice, type FounderSignupInput,
} from "@/lib/founders";

type Fail = { ok: false; error: string };

export interface FounderJoined {
  ok: true;
  alreadyJoined: boolean;
  standing: "founder" | "waitlist_full" | "waitlist_area";
  position: number;
  referralCode: string;
  device: FounderDevice;
}

/**
 * Sign-ups allowed from one address per 15 minutes. Higher than the sign-in
 * limit on purpose: at a market or a meetup, many people share one Wi-Fi.
 */
const SIGNUPS_PER_ADDRESS = 20;

const TRY_AGAIN = "Something went wrong on our side. Please try again in a minute.";
const TOO_MANY = "That's a lot of sign-ups from one place. Wait a few minutes, then try again.";

function clientAddress(): string {
  const h = headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || "unknown";
}

/** Logs the detail on the server and hands back a plain sentence. */
function failed(scope: string, error: unknown): Fail {
  console.error(`[founders.${scope}]`, error instanceof Error ? error.message : error);
  return { ok: false, error: TRY_AGAIN };
}

/** Spots left in the launch area, for the counter on the page. */
export async function getFounderSpotsLeft(): Promise<number | null> {
  // Next would otherwise keep the first count it saw and show it forever.
  noStore();
  try {
    const { count, error } = await createAdminClient()
      .from("nexgigs_founders").select("id", { count: "exact", head: true }).eq("in_launch_area", true);
    if (error) throw error;
    return Math.max(0, FOUNDER_LIMIT - (count ?? 0));
  } catch (error) {
    console.error("[founders.spots]", error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Join the Founding 100 (or the waitlist outside the launch area). `website`
 * is a field people can't see; anything typed there is a bot.
 */
export async function joinFounders(input: FounderSignupInput & { website?: string }): Promise<FounderJoined | Fail> {
  const parsed = founderSignupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const data = parsed.data;
  if (input.website) {
    // Looks fine to a bot, stores nothing.
    return { ok: true, alreadyJoined: false, standing: "waitlist_area", position: 0, referralCode: "", device: data.device };
  }
  if (!checkRateLimit(`founders:${clientAddress()}`, SIGNUPS_PER_ADDRESS).allowed) return { ok: false, error: TOO_MANY };

  const admin = createAdminClient();
  const { data: existing, error: existingError } = await admin
    .from("nexgigs_founders").select("id").eq("email", data.email).maybeSingle();
  if (existingError) return failed("lookup", existingError);
  if (existing) {
    // Don't reveal someone else's place or invite code to whoever typed their email.
    return { ok: true, alreadyJoined: true, standing: "waitlist_area", position: 0, referralCode: "", device: data.device };
  }

  let referredBy: string | null = null;
  if (isReferralCode(data.ref)) {
    const { data: referrer } = await admin.from("nexgigs_founders").select("id").eq("referral_code", data.ref).maybeSingle();
    referredBy = referrer?.id ?? null;
  }

  const inLaunchArea = isLaunchAreaZip(data.zipCode);
  const row = {
    email: data.email,
    first_name: data.firstName,
    zip_code: data.zipCode,
    in_launch_area: inLaunchArea,
    offers: data.offers,
    business_name: data.businessName ?? null,
    instagram: data.instagram ?? null,
    device: data.device,
    play_email: data.device === "android" ? (data.playEmail ?? data.email) : null,
    referred_by: referredBy,
    consented_at: new Date().toISOString(),
  };

  // A fresh code clashing with an existing one is unlikely; try a few times.
  let inserted: { referral_code: string; manage_token: string; created_at: string } | null = null;
  for (let attempt = 0; attempt < 3 && !inserted; attempt += 1) {
    const { data: created, error } = await admin.from("nexgigs_founders")
      .insert({ ...row, referral_code: makeReferralCode(randomBytes(8)) })
      .select("referral_code, manage_token, created_at").single();
    if (!error) { inserted = created; break; }
    if (error.code !== "23505") return failed("insert", error);
    // The same email in a race with itself: treat as already joined.
    if (/email/i.test(error.message ?? "")) return joinFounders({ ...input, website: undefined });
  }
  if (!inserted) return failed("insert", "referral code clashes");

  const position = (await positionOf(inserted.created_at, inLaunchArea)) ?? 0;
  const standing = founderStanding(position, inLaunchArea);

  const { subject, html } = founderWelcomeEmail({
    firstName: data.firstName, standing, position, device: data.device,
    referralCode: inserted.referral_code, manageToken: inserted.manage_token,
  });
  const [sent] = await Promise.all([
    sendEmail(data.email, subject, html),
    notifyDiscord("new_signup", {
      name: `${data.firstName} (founders page)`,
      accountType: `${standing === "founder" ? `Founder #${position}` : "Waitlist"} · ${data.offers} · ${data.device}`,
      city: data.zipCode,
      state: inLaunchArea ? "launch area" : "outside",
    }).catch(() => {}),
  ]);

  if (!sent.success) console.error("[founders.welcome] email not sent:", sent.error);

  return { ok: true, alreadyJoined: false, standing, position, referralCode: inserted.referral_code, device: data.device };
}

/** Their place among launch-area sign-ups (1-based), or among everyone outside it. */
async function positionOf(createdAt: string, inLaunchArea: boolean): Promise<number | null> {
  const { count, error } = await createAdminClient()
    .from("nexgigs_founders").select("id", { count: "exact", head: true })
    .eq("in_launch_area", inLaunchArea).lte("created_at", createdAt);
  return error ? null : (count ?? 0);
}

const BAD_LINK = "That link isn't valid. Reply to any of our emails and we'll take you off the list.";
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The "Unsubscribe" link in founder emails. Keeps their spot; only stops the emails. */
export async function leaveFounderEmails(token: string): Promise<{ ok: true } | Fail> {
  if (typeof token !== "string" || !TOKEN.test(token)) return { ok: false, error: BAD_LINK };
  const admin = createAdminClient();
  const { data: founder, error: findError } = await admin.from("nexgigs_founders")
    .select("id, unsubscribed_at").eq("manage_token", token).maybeSingle();
  if (findError) return failed("leave", findError);
  if (!founder) return { ok: false, error: BAD_LINK };
  if (founder.unsubscribed_at) return { ok: true };
  const { error } = await admin.from("nexgigs_founders")
    .update({ unsubscribed_at: new Date().toISOString() }).eq("id", founder.id);
  if (error) return failed("leave", error);
  return { ok: true };
}
