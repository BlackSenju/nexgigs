"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendNotification } from "@/lib/notifications";
import { safeError } from "@/lib/safe-error";
import { notifyAdmin } from "@/lib/admin-notify";
import { withinLimit } from "@/lib/request-limits";
import { isSupportCategory } from "@/lib/support-categories";

export interface TicketMember {
  id: string;
  first_name: string;
  last_initial: string;
  city: string;
  state: string;
}

const TIER_PRIORITY: Record<string, string> = {
  enterprise: "vip",
  business_growth: "vip",
  business_starter: "high",
  elite: "urgent",
  pro: "high",
  free: "normal",
};

const TIER_RESPONSE_TIME: Record<string, string> = {
  vip: "6 hours",
  urgent: "12 hours",
  high: "24 hours",
  normal: "48 hours",
};

export async function createTicket(input: {
  subject: string;
  description: string;
  category: string;
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  // Validate input
  if (!input.subject.trim() || !input.description.trim()) {
    return { error: "All fields are required" };
  }
  // The category goes to Discord, so it can't be free text.
  if (!isSupportCategory(input.category)) return { error: "Choose a category from the list." };
  if (!(await withinLimit("supportTicketPerUser", user.id))) {
    return { error: "You've sent a lot of tickets in the last hour. Wait a little, then try again." };
  }

  // Get user's tier for priority
  const { data: sub } = await supabase
    .from("nexgigs_subscriptions")
    .select("tier")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .single();

  const tier = sub?.tier ?? "free";
  const priority = TIER_PRIORITY[tier] ?? "normal";

  const { data: ticket, error } = await supabase
    .from("nexgigs_support_tickets")
    .insert({
      user_id: user.id,
      subject: input.subject.trim(),
      description: input.description.trim(),
      category: input.category,
      priority,
      status: "open",
    })
    .select()
    .single();

  if (error) return { error: safeError("support.createTicket", error, "We couldn't save that. Please try again.") };

  await alertAdmin(input, priority, user.email);

  return { ticket, responseTime: TIER_RESPONSE_TIME[priority] ?? "48 hours" };
}

/** Tells NexGigs a ticket is waiting. The ticket is already saved, so a failure is only logged. */
async function alertAdmin(
  input: { subject: string; description: string; category: string },
  priority: string,
  email: string | undefined,
) {
  const alert = await notifyAdmin({
    eventType: "support_ticket",
    title: "New support ticket",
    description: "Answer it in admin, under Support.",
    metadata: {
      Priority: priority,
      Category: input.category,
      Subject: input.subject.trim(),
      Message: input.description.trim().slice(0, 2000),
      From: email,
    },
  });
  if (!alert.discord.sent) safeError("support.alert.discord", alert.discord.error);
  if (!alert.email.sent) safeError("support.alert.email", alert.email.error);
}

export async function getMyTickets() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const { data } = await supabase
    .from("nexgigs_support_tickets")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  return data ?? [];
}

export async function getMyPriority() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { priority: "normal", responseTime: "48 hours", tier: "free" };

  const { data: sub } = await supabase
    .from("nexgigs_subscriptions")
    .select("tier")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .single();

  const tier = sub?.tier ?? "free";
  const priority = TIER_PRIORITY[tier] ?? "normal";
  const responseTime = TIER_RESPONSE_TIME[priority] ?? "48 hours";

  return { priority, responseTime, tier };
}

// Check if current user is admin (uses maybeSingle for safety)
async function isCurrentUserAdmin(): Promise<boolean> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase
    .from("nexgigs_profiles")
    .select("is_admin")
    .eq("id", user.id)
    .maybeSingle();
  return data?.is_admin === true;
}

const TICKETS_FAILED = "We couldn't load the support tickets. Refresh the page, and check the server log if it keeps happening.";

export async function getAllTickets() {
  // SECURITY: Admin only
  const admin = await isCurrentUserAdmin();
  if (!admin) return { tickets: [] };

  // Use admin client to bypass RLS so we can see all tickets
  const supabase = createAdminClient();
  const { data: tickets, error } = await supabase
    .from("nexgigs_support_tickets")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) return { tickets: [], error: safeError("support.getAllTickets", error, TICKETS_FAILED) };

  // user_id points at the sign-in, not the profile, so the two can't be joined in one query.
  const memberIds = Array.from(new Set(tickets.map((t) => t.user_id)));
  const { data: members, error: membersError } = memberIds.length > 0
    ? await supabase.from("nexgigs_profiles").select("id, first_name, last_initial, city, state").in("id", memberIds)
    : { data: [], error: null };
  // Without names the tickets are still worth showing.
  if (membersError) safeError("support.getAllTickets.members", membersError);

  const memberById = new Map((members ?? []).map((m): [string, TicketMember] => [m.id, m]));
  return { tickets: tickets.map((t) => ({ ...t, user: memberById.get(t.user_id) ?? null })) };
}

export async function respondToTicket(ticketId: string, response: string) {
  // SECURITY: Admin only
  const admin = await isCurrentUserAdmin();
  if (!admin) return { error: "Not authorized" };

  const supabase = createAdminClient();

  if (!ticketId || !response.trim()) {
    return { error: "Ticket ID and response are required" };
  }

  const { data: ticket, error } = await supabase
    .from("nexgigs_support_tickets")
    .update({
      admin_response: response.trim(),
      status: "resolved",
      responded_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", ticketId)
    .select("user_id, subject")
    .single();

  if (error) return { error: safeError("support.respondToTicket", error) };

  if (ticket) {
    await sendNotification({
      userId: ticket.user_id,
      type: "system",
      title: "Support ticket resolved",
      body: `Your ticket "${ticket.subject}" has been responded to.`,
      link: "/support",
    }).catch((err) => safeError("support.respondToTicket.notify", err));
  }

  return { success: true };
}
