"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { moderateMessage } from "@/lib/moderation";
import { sendEmail, newMessageEmail } from "@/lib/email";
import { safeError } from "@/lib/safe-error";
import { withinLimit } from "@/lib/request-limits";
import { sendNotification } from "@/lib/notifications";

/**
 * Get all conversations for the current user.
 */
export async function getConversations() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { conversations: [] };

  const { data } = await supabase
    .from("nexgigs_conversations")
    .select(`
      *,
      participant_1:nexgigs_profiles!participant_1_id(id, first_name, last_initial),
      participant_2:nexgigs_profiles!participant_2_id(id, first_name, last_initial),
      job:nexgigs_jobs!job_id(title)
    `)
    .or(`participant_1_id.eq.${user.id},participant_2_id.eq.${user.id}`)
    .order("last_message_at", { ascending: false });

  return {
    conversations: (data ?? []).map((c) => {
      const isP1 = c.participant_1_id === user.id;
      const other = isP1 ? c.participant_2 : c.participant_1;
      const unread = isP1 ? c.participant_1_unread : c.participant_2_unread;
      return {
        id: c.id,
        otherUser: other,
        jobTitle: String((c.job as Record<string, unknown>)?.title ?? "") || null,
        lastMessage: c.last_message_preview,
        lastMessageAt: c.last_message_at,
        unread,
      };
    }),
    userId: user.id,
  };
}

/**
 * Get messages for a specific conversation.
 */
export async function getMessages(conversationId: string) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { messages: [], userId: "" };

  // Verify user is a participant
  const { data: convo } = await supabase
    .from("nexgigs_conversations")
    .select("participant_1_id, participant_2_id")
    .eq("id", conversationId)
    .single();

  if (
    !convo ||
    (convo.participant_1_id !== user.id && convo.participant_2_id !== user.id)
  ) {
    return { messages: [], userId: user.id };
  }

  // A link from an alert must include the latest message in long threads.
  const { data: messages, error } = await supabase
    .from("nexgigs_messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(100);
  if (error) {
    safeError("messages.load", error);
    return { messages: [], userId: user.id };
  }

  // Clears this person's unread count and marks the other side's messages read.
  const { error: readError } = await supabase.rpc("nexgigs_mark_conversation_read", { p_conversation_id: conversationId });
  if (readError) safeError("messages.markRead", readError);

  return { messages: (messages ?? []).reverse(), userId: user.id };
}

/**
 * Send a message in a conversation.
 */
export async function sendMessage(conversationId: string, content: string) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "Not authenticated" };
  if (!content.trim()) return { error: "Message cannot be empty" };

  // Content moderation — check for off-platform attempts
  const modResult = moderateMessage(content);
  const warnings = modResult.warnings;

  // Verify participant
  const { data: convo } = await supabase
    .from("nexgigs_conversations")
    .select("participant_1_id, participant_2_id")
    .eq("id", conversationId)
    .single();

  if (
    !convo ||
    (convo.participant_1_id !== user.id && convo.participant_2_id !== user.id)
  ) {
    return { error: "Not authorized" };
  }

  // Insert message
  const { data: message, error } = await supabase
    .from("nexgigs_messages")
    .insert({
      conversation_id: conversationId,
      sender_id: user.id,
      content: content.trim(),
    })
    .select()
    .single();

  // A block or a suspension refuses the message with a sentence meant for people.
  if (error) return { error: sqlError("messages.sendMessage", error, "We couldn't save that. Please try again.") };

  // Return message with moderation warnings (message still sends, but user sees warning)
  const messageWithWarnings = { ...message, warnings };

  // The conversation's preview and unread count are updated by a database
  // trigger on new messages (20261208000000_shop_order_messages_reviews.sql).
  const isP1 = convo.participant_1_id === user.id;

  const recipientId = isP1 ? convo.participant_2_id : convo.participant_1_id;
  if (recipientId && recipientId !== user.id && message.conversation_id) {
    // Both are waited for: on Vercel, work still running when the answer is
    // sent can be frozen and lost. Neither can fail the message itself.
    await Promise.all([
      sendNewMessageEmail({
        senderUserId: user.id,
        recipientUserId: recipientId,
        conversationId,
        messagePreview: content.trim(),
      }).catch((err) => safeError("messages.email", err)),
      alertRecipient(recipientId, message.conversation_id).catch((err) => safeError("messages.alert", err)),
    ]);
  }

  return { message: messageWithWarnings };
}

/**
 * The in-app notice and phone alert for a message the database accepted. The
 * Inbox still records every message when a burst is grouped into one alert.
 */
async function alertRecipient(recipientId: string, conversationId: string): Promise<void> {
  if (!(await withinLimit("messageAlertPerThread", `${recipientId}:${conversationId}`))) return;
  await sendNotification({
    userId: recipientId,
    type: "message",
    title: "New message on NexGigs",
    body: "Open the conversation to read your message.",
    link: `/messages?conversation=${encodeURIComponent(conversationId)}`,
  });
}

/**
 * Helper: send the "new message" email if the recipient hasn't sent a
 * message in this conversation in the last 2 hours (proxy for "they're
 * not actively looking at the app"). Uses the admin client to read the
 * recipient's email from auth.users.
 *
 * SECURITY CONTRACT — keep this READ-ONLY.
 * The admin client bypasses Supabase RLS. The only callers of this
 * helper (sendMessage above) have already verified the calling user is
 * a participant in the conversation, so reading the OTHER participant's
 * email is legitimate. Do NOT add any admin-client INSERT/UPDATE/DELETE
 * here — every write must go through the user-scoped supabase client so
 * RLS stays in the loop.
 */
async function sendNewMessageEmail(input: {
  senderUserId: string;
  recipientUserId: string;
  conversationId: string;
  messagePreview: string;
}): Promise<void> {
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return;
  }

  // Check if recipient has sent a message in this convo in the last 2 hours.
  // If they have, they're actively engaged — skip the email.
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const { data: recentFromRecipient } = await admin
    .from("nexgigs_messages")
    .select("id")
    .eq("conversation_id", input.conversationId)
    .eq("sender_id", input.recipientUserId)
    .gte("created_at", twoHoursAgo)
    .limit(1);

  if (recentFromRecipient && recentFromRecipient.length > 0) {
    return; // Recipient is active — no email needed
  }

  // Fetch recipient's email + name + sender's name
  const [recipientAuth, recipientProfile, senderProfile] = await Promise.all([
    admin.auth.admin.getUserById(input.recipientUserId),
    admin
      .from("nexgigs_profiles")
      .select("first_name")
      .eq("id", input.recipientUserId)
      .maybeSingle(),
    admin
      .from("nexgigs_profiles")
      .select("first_name, last_initial")
      .eq("id", input.senderUserId)
      .maybeSingle(),
  ]);

  const recipientEmail = recipientAuth?.data?.user?.email;
  if (!recipientEmail) return;

  const email = newMessageEmail({
    recipientFirstName: recipientProfile.data?.first_name ?? "there",
    senderFirstName: senderProfile.data?.first_name ?? "Someone",
    senderLastInitial: senderProfile.data?.last_initial ?? "X",
    messagePreview: input.messagePreview,
    conversationId: input.conversationId,
  });

  await sendEmail(recipientEmail, email.subject, email.html);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Errors the SQL functions raise on purpose, with sentences meant for people.
const PLAIN_ERRORS = new Set(["22023", "P0002", "42501"]);
const TOO_MANY = "You've started a lot of conversations in the last few minutes. Wait a little, then try again.";

function sqlError(scope: string, error: { code?: string; message?: string } | null, fallback: string): string {
  // 42501 is also Postgres's own "permission denied" and row-security error,
  // which name tables; only our own sentences go through.
  if (error?.code && PLAIN_ERRORS.has(error.code) && error.message
      && !/row-level security|permission denied/i.test(error.message)) return error.message;
  return safeError(scope, error, fallback);
}

/**
 * The conversation you already have with a member, if any, and their name.
 * Changes nothing, so a link can call it on page load.
 */
export async function findConversationWith(otherUserId: string): Promise<{ conversationId?: string; otherName?: string; error?: string }> {
  if (typeof otherUserId !== "string" || !UUID.test(otherUserId)) return { error: "That member wasn't found" };

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to send messages" };
  if (user.id === otherUserId) return { error: "You can't message yourself" };

  const [{ data: existing }, { data: profile }] = await Promise.all([
    supabase.from("nexgigs_conversations").select("id")
      .or(`and(participant_1_id.eq.${user.id},participant_2_id.eq.${otherUserId}),and(participant_1_id.eq.${otherUserId},participant_2_id.eq.${user.id})`)
      .order("created_at").limit(1).maybeSingle(),
    supabase.from("nexgigs_profiles").select("first_name, last_initial").eq("id", otherUserId).maybeSingle(),
  ]);
  if (!profile) return { error: "That member wasn't found" };
  const otherName = profile.first_name
    ? `${profile.first_name}${profile.last_initial ? ` ${profile.last_initial}.` : ""}` : "this member";
  return { conversationId: existing?.id, otherName };
}

/**
 * Start a conversation with another member, or return the one you already
 * have. The database finds it in either direction and makes at most one.
 */
export async function startConversation(otherUserId: string): Promise<{ conversationId?: string; error?: string }> {
  if (typeof otherUserId !== "string" || !UUID.test(otherUserId)) return { error: "That member wasn't found" };

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to send messages" };
  if (user.id === otherUserId) return { error: "You can't message yourself" };
  if (!(await withinLimit("conversationStartPerUser", user.id))) return { error: TOO_MANY };

  const { data, error } = await supabase.rpc("nexgigs_open_conversation", { p_other_user_id: otherUserId });
  if (error || typeof data !== "string") {
    return { error: sqlError("messages.startConversation", error, "We couldn't open that conversation. Please try again.") };
  }
  return { conversationId: data };
}

/**
 * The conversation between the buyer and seller of a paid shop order, with
 * a first line naming the order so the other person knows what it's about.
 */
export async function openOrderConversation(orderId: string): Promise<{ conversationId?: string; draft?: string; error?: string }> {
  if (typeof orderId !== "string" || !UUID.test(orderId)) return { error: "Order not found" };

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Sign in to send messages" };
  if (!(await withinLimit("conversationStartPerUser", user.id))) return { error: TOO_MANY };

  const { data, error } = await supabase.rpc("nexgigs_shop_order_conversation", { p_order_id: orderId });
  const result = (data ?? {}) as { conversation_id?: string; role?: "buyer" | "seller" };
  if (error || !result.conversation_id) {
    return { error: sqlError("messages.orderConversation", error, "We couldn't open that conversation. Please try again.") };
  }

  // RLS lets both people on the order read its lines.
  const { data: line } = await supabase.from("nexgigs_shop_order_lines")
    .select("title").eq("order_id", orderId).order("id").limit(1).maybeSingle();
  const what = line?.title ? `“${line.title}”` : "my order";
  const draft = result.role === "seller" ? `About your order of ${what}: ` : `About my order of ${what}: `;
  return { conversationId: result.conversation_id, draft };
}
