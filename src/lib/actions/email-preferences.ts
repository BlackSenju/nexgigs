"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { optOutByToken } from "@/lib/marketing-email";
import { safeError } from "@/lib/safe-error";

type Fail = { ok: false; error: string };

const BAD_LINK = "That link isn't valid. Sign in and turn these emails off in Settings.";
const TRY_AGAIN = "We couldn't save that. Please try again.";

/** The button on the unsubscribe page. The token in the member's own email is the proof, so no sign-in. */
export async function stopMarketingEmails(token: string): Promise<{ ok: true } | Fail> {
  try {
    const outcome = await optOutByToken(createAdminClient(), token);
    return outcome === "done" ? { ok: true } : { ok: false, error: BAD_LINK };
  } catch (error) {
    return { ok: false, error: safeError("email.stopMarketing", error, TRY_AGAIN) };
  }
}

async function signedInId(): Promise<string | null> {
  const { data: { user } } = await createClient().auth.getUser();
  return user?.id ?? null;
}

/** Whether the signed-in member gets marketing emails. On until they turn it off. */
export async function getMarketingEmails(): Promise<{ ok: true; on: boolean } | Fail> {
  const userId = await signedInId();
  if (!userId) return { ok: false, error: "Sign in to continue." };
  const { data, error } = await createAdminClient().from("nexgigs_email_preferences")
    .select("marketing_opted_out_at").eq("user_id", userId).maybeSingle();
  if (error) return { ok: false, error: safeError("email.getMarketing", error, "We couldn't load your email choice.") };
  return { ok: true, on: !data?.marketing_opted_out_at };
}

export async function setMarketingEmails(on: boolean): Promise<{ ok: true; on: boolean } | Fail> {
  if (typeof on !== "boolean") return { ok: false, error: TRY_AGAIN };
  const userId = await signedInId();
  if (!userId) return { ok: false, error: "Sign in to continue." };
  const { error } = await createAdminClient().from("nexgigs_email_preferences").upsert(
    { user_id: userId, marketing_opted_out_at: on ? null : new Date().toISOString() },
    { onConflict: "user_id" },
  );
  if (error) return { ok: false, error: safeError("email.setMarketing", error, TRY_AGAIN) };
  return { ok: true, on };
}
