"use server";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientAddress, withinLimit } from "@/lib/request-limits";
import { notifyAdmin } from "@/lib/admin-notify";
import { LAUNCH_AREA_NAME } from "@/lib/founders";
import {
  CONTACT_PREF_LABELS, featureRequestRow, featureRequestSchema, formatPhone, foundersPrefillFrom,
  type FeatureRequestInput, type FoundersPrefill,
} from "@/lib/feature-requests";

type Fail = { ok: false; error: string };

export interface FeatureRequested {
  ok: true;
  inLaunchArea: boolean;
  /** For the optional Founding 100 form on the next page. */
  prefill: FoundersPrefill;
}

const TRY_AGAIN = "Something went wrong on our side. Please try again in a minute.";
const TOO_MANY = "That's a lot of requests from one place. Wait a few minutes, then try again.";
/** A second request from the same email or phone inside this window is taken as a double tap. */
const REPEAT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Logs the detail on the server and hands back a plain sentence. */
function failed(scope: string, error: unknown): Fail {
  console.error(`[feature-requests.${scope}]`, error instanceof Error ? error.message : error);
  return { ok: false, error: TRY_AGAIN };
}

/**
 * Ask to be featured in "Behind the Business". No account needed. `website`
 * is a field people can't see; anything typed there is a bot.
 */
export async function requestFeature(input: FeatureRequestInput & { website?: string }): Promise<FeatureRequested | Fail> {
  const parsed = featureRequestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const data = parsed.data;
  const row = featureRequestRow(data, new Date().toISOString());
  const done: FeatureRequested = { ok: true, inLaunchArea: row.in_launch_area, prefill: foundersPrefillFrom(data) };

  // Looks fine to a bot, stores nothing.
  if (input.website) return done;
  if (!(await withinLimit("featureRequestPerIp", clientAddress(await headers())))) return { ok: false, error: TOO_MANY };

  const admin = createAdminClient();
  const since = new Date(Date.now() - REPEAT_WINDOW_MS).toISOString();
  // Quoted, so an email's dots and symbols are read as part of the value. The schema has
  // already refused quotes, commas and spaces in both fields.
  const sameContact = [row.email ? `email.eq."${row.email}"` : null, row.phone ? `phone.eq.${row.phone}` : null]
    .filter(Boolean).join(",");
  const { data: repeat, error: repeatError } = await admin
    .from("nexgigs_feature_requests").select("id").or(sameContact).gte("created_at", since).limit(1).maybeSingle();
  if (repeatError) return failed("lookup", repeatError);
  // Pressed twice, or came back to check: one request and one alert is enough.
  if (repeat) return done;

  const { data: created, error } = await admin.from("nexgigs_feature_requests").insert(row).select("id").single();
  if (error || !created) return failed("insert", error);

  const alert = await notifyAdmin({
    eventType: "feature_request",
    title: `Get featured: ${row.business_name}`,
    description: "Asked to be featured in Behind the Business. Reply the way they picked. The full list is in the Features tab on the admin page.",
    metadata: {
      Business: row.business_name,
      "What they do": row.what_they_do,
      Name: row.contact_name,
      Email: row.email,
      Phone: row.phone ? formatPhone(row.phone) : null,
      "Best way": row.contact_pref ? CONTACT_PREF_LABELS[row.contact_pref] : null,
      "Instagram or website": row.link,
      Note: row.note,
      Zip: row.zip_code,
      Area: row.in_launch_area ? LAUNCH_AREA_NAME : "outside",
      From: row.signup_source,
    },
  });
  // The request is saved either way; the admin tab still lists it.
  if (!alert.email.sent) console.error("[feature-requests.alert] email not sent:", alert.email.error);
  if (!alert.discord.sent) console.error("[feature-requests.alert] discord not sent:", alert.discord.error);

  return done;
}
