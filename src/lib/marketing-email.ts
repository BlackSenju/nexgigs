import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/site-url";

/**
 * Rules for emails that promote NexGigs (the daily gig matches and the weekly
 * "what you missed"). US law (CAN-SPAM) asks for a working unsubscribe and a
 * postal address in each one, so neither goes out without both. Emails about
 * a member's own gigs, orders, messages and account don't use this file.
 */

type Admin = ReturnType<typeof createAdminClient>;

/** How many members to look up at once, so the request address stays short enough. */
const BATCH = 100;
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Said when the job is skipped because no address is set. */
export const NO_POSTAL_ADDRESS =
  "EMAIL_POSTAL_ADDRESS isn't set, so no marketing emails were sent. Use a PO box or business mailbox, never a home address.";

/** The business mailing address shown in marketing emails, or null until the owner sets one. */
export function postalAddress(env: Record<string, string | undefined> = process.env): string | null {
  return env.EMAIL_POSTAL_ADDRESS?.trim() || null;
}

export interface UnsubscribeLinks {
  /** The link in the email. Opens a page with a button, because mail scanners open every link. */
  page: string;
  /** Where the mail app's own Unsubscribe button posts to (RFC 8058). */
  oneClick: string;
}

export function unsubscribeLinks(token: string): UnsubscribeLinks {
  const query = `?t=${encodeURIComponent(token)}`;
  return { page: `${siteUrl()}/unsubscribe${query}`, oneClick: `${siteUrl()}/api/email/unsubscribe${query}` };
}

/**
 * The members among `userIds` who still want marketing emails, each with
 * their unsubscribe links. Throws when it can't tell, so nobody who opted
 * out is emailed by mistake.
 */
export async function marketingRecipients(admin: Admin, userIds: readonly string[]): Promise<Map<string, UnsubscribeLinks>> {
  const recipients = new Map<string, UnsubscribeLinks>();
  for (let start = 0; start < userIds.length; start += BATCH) {
    const ids = userIds.slice(start, start + BATCH);
    // Gives anyone new a token, and leaves existing choices alone.
    const { error: saveError } = await admin.from("nexgigs_email_preferences")
      .upsert(ids.map((user_id) => ({ user_id })), { onConflict: "user_id", ignoreDuplicates: true });
    if (saveError) throw saveError;
    const { data, error } = await admin.from("nexgigs_email_preferences")
      .select("user_id, unsubscribe_token").in("user_id", ids).is("marketing_opted_out_at", null);
    if (error) throw error;
    for (const row of data) recipients.set(row.user_id, unsubscribeLinks(row.unsubscribe_token));
  }
  return recipients;
}

export type OptOutResult = "done" | "bad_link";

/** Stops marketing emails for whoever this token belongs to. Pressing it twice is fine. */
export async function optOutByToken(admin: Admin, token: unknown): Promise<OptOutResult> {
  if (typeof token !== "string" || !TOKEN.test(token)) return "bad_link";
  const { data, error } = await admin.from("nexgigs_email_preferences")
    .update({ marketing_opted_out_at: new Date().toISOString() })
    .eq("unsubscribe_token", token).select("user_id").maybeSingle();
  if (error) throw error;
  return data ? "done" : "bad_link";
}
