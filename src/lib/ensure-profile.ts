import "server-only";

import { notifyAdmin } from "@/lib/admin-notify";
import { sendEmail, welcomeEmail } from "@/lib/email";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Self-healing profile creation. If the user is signed in but has no profile
 * row (a Google sign-up never makes one, because the sign-in return page
 * avoids server actions), create one with the admin client.
 *
 * Moved here from the dashboard so the home page, where sign-up now lands,
 * runs it too. Returns the new profile with the columns asked for, or null
 * if it couldn't be created.
 */
export async function ensureProfileExists<Row>(userId: string, email: string, fullName: string | null, columns: string): Promise<Row | null> {
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return null; // service role missing — can't auto-heal
  }

  const nameParts = (fullName ?? "").split(" ").filter(Boolean);
  const firstName = nameParts[0] || email.split("@")[0] || "User";
  const lastInitial = (nameParts[1]?.[0] || "X").toUpperCase();

  const { error: insertErr } = await admin
    .from("nexgigs_profiles")
    .insert({
      id: userId,
      first_name: firstName,
      last_initial: lastInitial,
      city: "",
      state: "",
      zip_code: "",
      is_gigger: true,
      is_poster: true,
    });

  if (insertErr) return null;

  // Best-effort companion rows
  const displayName = `${firstName} ${lastInitial}.`;
  await Promise.all([
    admin.from("nexgigs_user_xp").insert({ user_id: userId }).then(() => null, () => null),
    admin.from("nexgigs_user_ratings").insert({ user_id: userId }).then(() => null, () => null),
  ]);

  // AWAIT admin notification — fire-and-forget doesn't work on Vercel
  // because pending promises are killed when the serverless function returns.
  const notifyResult = await notifyAdmin({
    eventType: "new_signup",
    title: `New User: ${displayName}`,
    description: `${email} just created a NexGigs account.`,
    metadata: {
      email,
      name: displayName,
      accountType: "gigger",
      provider: "google",
      userId,
    },
  });

  if (!notifyResult.discord.sent) {
    console.error("[profile self-heal] Discord failed:", notifyResult.discord.error);
  }
  if (!notifyResult.email.sent) {
    console.error("[profile self-heal] Email failed:", notifyResult.email.error);
  }

  // Welcome email to the new user
  try {
    const welcome = welcomeEmail(firstName);
    await sendEmail(email, welcome.subject, welcome.html);
  } catch (err) {
    console.error("[profile self-heal] Welcome email failed:", err);
  }

  // Re-read the freshly created profile
  const { data } = await admin
    .from("nexgigs_profiles")
    .select(columns)
    .eq("id", userId)
    .maybeSingle();
  return data as Row | null;
}
