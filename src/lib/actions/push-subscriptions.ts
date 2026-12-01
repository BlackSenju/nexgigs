"use server";

import { createClient } from "@/lib/supabase/server";
import { isTrustedPushEndpoint } from "@/lib/push";
import { safeError } from "@/lib/safe-error";

export async function savePushSubscription(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string;
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "Not authenticated" };
  if (!input || !isTrustedPushEndpoint(input.endpoint) ||
      typeof input.p256dh !== "string" || !/^[A-Za-z0-9_-]{87}$/.test(input.p256dh) ||
      typeof input.auth !== "string" || !/^[A-Za-z0-9_-]{22}$/.test(input.auth)) {
    return { error: "Invalid browser subscription" };
  }

  const { error } = await supabase
    .from("nexgigs_push_subscriptions")
    .upsert(
      {
        user_id: user.id,
        endpoint: input.endpoint,
        p256dh_key: input.p256dh,
        auth_key: input.auth,
        user_agent: typeof input.userAgent === "string" ? input.userAgent.slice(0, 400) : null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,endpoint" }
    );

  if (error) return { error: safeError("push-subscriptions.savePushSubscription", error, "We couldn't save that. Please try again.") };
  return { success: true };
}

export async function removePushSubscription(endpoint: string) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "Not authenticated" };

  const { error } = await supabase
    .from("nexgigs_push_subscriptions")
    .delete()
    .eq("user_id", user.id)
    .eq("endpoint", endpoint);

  if (error) return { error: safeError("push-subscriptions.removePushSubscription", error, "We couldn't complete that. Please try again.") };
  return { success: true };
}

export async function hasPushSubscription(endpoint: string): Promise<boolean> {
  if (!isTrustedPushEndpoint(endpoint)) return false;
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;

  const { data } = await supabase.from("nexgigs_push_subscriptions")
    .select("id").eq("user_id", user.id).eq("endpoint", endpoint).maybeSingle();
  return Boolean(data);
}
