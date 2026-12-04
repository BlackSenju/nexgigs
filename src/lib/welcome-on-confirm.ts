import "server-only";

import { sendEmail, welcomeEmail } from "@/lib/email";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The welcome email for an email sign-up waits until the email is confirmed.
 *
 * Its buttons (dashboard, AI profile) need a signed-in member. Sent at
 * sign-up, it arrived next to the confirmation email, and clicking it first
 * sent people to the sign-in page, where they couldn't get in yet.
 *
 * Sign-up puts a mark in the user's app_metadata (only the server can write
 * it), and the first signed-in page load (home or dashboard) clears the mark
 * and sends the email. Members from before this change have no mark, so they
 * never get a late welcome. Google sign-ups are confirmed already and get
 * theirs from ensure-profile, as before.
 */
export const WELCOME_PENDING_KEY = "welcome_email_pending";

type AdminClient = ReturnType<typeof createAdminClient>;

export type WelcomeUser = {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  app_metadata?: Record<string, unknown> | null;
};

/** Called by sign-up when the email still has to be confirmed. */
export async function markWelcomePending(admin: AdminClient, userId: string): Promise<void> {
  const { error } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: { [WELCOME_PENDING_KEY]: true },
  });
  if (error) console.error("[welcome] couldn't mark the welcome email as pending:", error.message);
}

export function welcomeIsPending(user: WelcomeUser): boolean {
  return user.app_metadata?.[WELCOME_PENDING_KEY] === true
    && Boolean(user.email_confirmed_at)
    && Boolean(user.email);
}

/**
 * Sends the welcome email if this member is owed one. The mark is cleared
 * first, so a second page load can't send it again; if clearing fails,
 * nothing is sent and the next page load tries again. Returns true when the
 * mark was cleared.
 */
export async function sendPendingWelcome(user: WelcomeUser, firstName: string | null | undefined): Promise<boolean> {
  if (!welcomeIsPending(user)) return false;

  let admin: AdminClient;
  try {
    admin = createAdminClient();
  } catch {
    return false;
  }

  const { error } = await admin.auth.admin.updateUserById(user.id, {
    app_metadata: { [WELCOME_PENDING_KEY]: false },
  });
  if (error) {
    console.error("[welcome] couldn't clear the pending mark:", error.message);
    return false;
  }

  try {
    const welcome = welcomeEmail(firstName?.trim() || "there");
    await sendEmail(user.email as string, welcome.subject, welcome.html);
  } catch (err) {
    console.error("[welcome] welcome email failed:", err);
  }
  return true;
}
