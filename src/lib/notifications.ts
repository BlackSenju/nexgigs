import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { sendPush } from "@/lib/push";

/** Called after a server action authorizes and records a marketplace event. */
export async function sendNotification(input: {
  userId: string;
  type: string;
  title: string;
  body: string;
  link?: string;
}) {
  const admin = createAdminClient();
  const { error } = await admin.from("nexgigs_notifications").insert({
    user_id: input.userId,
    type: input.type,
    title: input.title,
    body: input.body,
    link: input.link,
    is_read: false,
  });
  if (error) throw error;
  if (!["application", "hired", "message", "order", "system", "demand"].includes(input.type)) return;

  const { data: subscriptions } = await admin.from("nexgigs_push_subscriptions")
    .select("endpoint, p256dh_key, auth_key")
    .eq("user_id", input.userId);

  const expired = (await Promise.all((subscriptions ?? []).map(async (subscription) => {
    const result = await sendPush(subscription, {
      title: input.title,
      body: "Open NexGigs to see the update.",
      link: input.link ?? "/notifications",
      tag: input.type === "message" ? `message:${input.link}` : input.type,
    });
    return result.expired ? subscription.endpoint : null;
  }))).filter((endpoint): endpoint is string => endpoint !== null);

  if (expired.length) {
    await admin.from("nexgigs_push_subscriptions").delete().eq("user_id", input.userId).in("endpoint", expired);
  }
}
