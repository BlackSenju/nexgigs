"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeError } from "@/lib/safe-error";
import { logAuditEvent } from "@/lib/audit";
import { LIVE_HIRE_STATUSES } from "@/lib/gig-payments";
import { stillBills } from "@/lib/plan-billing";

/**
 * Check if current user is admin.
 * Uses maybeSingle so missing profile rows don't throw.
 */
export async function isAdmin(): Promise<boolean> {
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

async function currentUserId(): Promise<string | null> {
  const { data: { user } } = await createClient().auth.getUser();
  return user?.id ?? null;
}

/**
 * Get platform stats for admin dashboard.
 * Uses admin client to bypass RLS so we can see all platform data.
 */
export async function getAdminStats() {
  const admin = await isAdmin();
  if (!admin) return { totalUsers: 0, totalJobs: 0, activeJobs: 0, completedJobs: 0, totalRevenue: 0, ghostReports: 0 };
  const supabase = createAdminClient();

  const [users, jobs, , revenue, ghostReports] = await Promise.all([
    supabase.from("nexgigs_profiles").select("id", { count: "exact", head: true }),
    supabase.from("nexgigs_jobs").select("id", { count: "exact", head: true }),
    supabase.from("nexgigs_hired_jobs").select("id, agreed_price, status"),
    supabase.from("nexgigs_hired_jobs").select("agreed_price").eq("status", "completed"),
    supabase.from("nexgigs_ghost_reports").select("id", { count: "exact", head: true }),
  ]);

  const totalRevenue = (revenue.data ?? []).reduce(
    (sum, h) => sum + Number(h.agreed_price ?? 0), 0
  );

  const activeJobs = await supabase
    .from("nexgigs_jobs")
    .select("id", { count: "exact", head: true })
    .eq("status", "open");

  const completedJobs = await supabase
    .from("nexgigs_hired_jobs")
    .select("id", { count: "exact", head: true })
    .eq("status", "completed");

  return {
    totalUsers: users.count ?? 0,
    totalJobs: jobs.count ?? 0,
    activeJobs: activeJobs.count ?? 0,
    completedJobs: completedJobs.count ?? 0,
    totalRevenue,
    ghostReports: ghostReports.count ?? 0,
  };
}

/**
 * Get recent users for admin.
 * Uses admin client to bypass RLS so admins can see all users.
 */
export async function getAdminUsers(limit = 50) {
  const admin = await isAdmin();
  if (!admin) return [];
  const supabase = createAdminClient();

  const { data } = await supabase
    .from("nexgigs_profiles")
    .select(`
      id, first_name, last_initial, city, state, verification_tier,
      identity_verified, background_checked, is_admin, is_gigger, is_poster,
      avatar_url, created_at, suspended_at, suspension_reason
    `)
    .order("created_at", { ascending: false })
    .limit(limit);

  return data ?? [];
}

/**
 * Get recent jobs for admin moderation.
 */
export async function getAdminJobs(limit = 50) {
  const admin = await isAdmin();
  if (!admin) return [];
  const supabase = createAdminClient();

  const { data } = await supabase
    .from("nexgigs_jobs")
    .select(`
      id, title, category, city, state, status, price, hourly_rate,
      applications_count, views_count, is_urgent, created_at,
      poster:nexgigs_profiles!poster_id(first_name, last_initial)
    `)
    .order("created_at", { ascending: false })
    .limit(limit);

  return data ?? [];
}

/**
 * Get ghost reports for admin review.
 */
export async function getAdminGhostReports(limit = 20) {
  const admin = await isAdmin();
  if (!admin) return [];
  const supabase = createAdminClient();

  const { data } = await supabase
    .from("nexgigs_ghost_reports")
    .select(`
      id, ghost_type, description, created_at,
      reporter:nexgigs_profiles!reporter_id(first_name, last_initial),
      reported:nexgigs_profiles!reported_id(first_name, last_initial, id)
    `)
    .order("created_at", { ascending: false })
    .limit(limit);

  return data ?? [];
}

/**
 * Get recent audit log entries.
 */
export async function getAdminAuditLog(limit = 50) {
  const admin = await isAdmin();
  if (!admin) return [];
  const supabase = createAdminClient();

  const { data } = await supabase
    .from("nexgigs_audit_log")
    .select(`
      id, action, resource_type, resource_id, metadata, created_at,
      user:nexgigs_profiles!user_id(first_name, last_initial)
    `)
    .order("created_at", { ascending: false })
    .limit(limit);

  return data ?? [];
}

const HIRED = "Someone is hired for this gig, so it can't be removed yet. The hire has to finish or be cancelled first.";

/**
 * Admin: take a gig off the site. The row stays, marked cancelled, because
 * deleting it would also delete its hires, payment records and reviews.
 * Same rule as the poster's own delete: not while someone is hired.
 */
export async function adminRemoveJob(jobId: string): Promise<{ success?: true; error?: string }> {
  const admin = await isAdmin();
  if (!admin) return { error: "Not authorized" };

  const supabase = createAdminClient();
  const findLiveHire = () => supabase
    .from("nexgigs_hired_jobs").select("id").eq("job_id", jobId)
    .in("status", [...LIVE_HIRE_STATUSES]).limit(1).maybeSingle();

  const { data: job, error: jobError } = await supabase
    .from("nexgigs_jobs").select("id, title, status").eq("id", jobId).maybeSingle();
  if (jobError) return { error: safeError("admin.adminRemoveJob", jobError) };
  if (!job) return { error: "That gig is already gone." };
  if (job.status === "cancelled") return { success: true };

  const before = await findLiveHire();
  // If we can't tell, leave the gig alone.
  if (before.error) return { error: safeError("admin.adminRemoveJob", before.error) };
  if (before.data) return { error: HIRED };

  const { error } = await supabase.from("nexgigs_jobs").update({ status: "cancelled" }).eq("id", jobId);
  if (error) return { error: safeError("admin.adminRemoveJob", error) };

  const rejected = await supabase.from("nexgigs_applications").update({ status: "rejected" })
    .eq("job_id", jobId).eq("status", "pending").select("id");
  if (rejected.error) console.error("[admin] gig removed, but its applications weren't rejected:", rejected.error.code);

  // Hiring needs a waiting application, so none can start from here on. One
  // may have started while we worked: its payment would bring the gig back,
  // so put everything as it was and say why.
  const after = await findLiveHire();
  if (after.error) console.error("[admin] gig removed, but the second hire check failed:", after.error.code);
  if (after.data) {
    const restored = await Promise.all([
      supabase.from("nexgigs_jobs").update({ status: job.status }).eq("id", jobId),
      supabase.from("nexgigs_applications").update({ status: "pending" }).in("id", (rejected.data ?? []).map((row) => row.id)),
    ]);
    const failed = restored.find((result) => result.error);
    return { error: failed?.error ? safeError("admin.adminRemoveJob.restore", failed.error) : HIRED };
  }

  await logAuditEvent(await currentUserId(), "admin.action", "job", jobId, {
    action: "gig_removed", title: job.title, previous_status: job.status,
  });
  return { success: true };
}

/**
 * Admin: suspend a member. They can still sign in and see their orders and
 * messages, but can't message, list, publish, buy, post gigs or apply, and
 * their listings, shop and gigs are hidden (20261209000000). Their
 * verification level is kept for when they're restored.
 */
export async function adminSuspendUser(userId: string, reason?: string) {
  const admin = await isAdmin();
  if (!admin) return { error: "Not authorized" };
  const actor = await currentUserId();
  if (actor === userId) return { error: "You can't suspend yourself" };

  const supabase = createAdminClient();
  const note = reason?.trim().slice(0, 500) || null;
  const { error } = await supabase
    .from("nexgigs_profiles")
    .update({ suspended_at: new Date().toISOString(), suspension_reason: note })
    .eq("id", userId);
  if (error) return { error: safeError("admin.adminSuspendUser", error) };

  await logAuditEvent(actor, "admin.action", "profile", userId, { action: "suspended", reason: note });
  return { success: true };
}

/**
 * Admin: restore a suspended member, with the verification level they had.
 * Members suspended the old way (verification_tier = 'suspended') go back to
 * basic, since their earlier level wasn't kept.
 */
export async function adminUnsuspendUser(userId: string) {
  const admin = await isAdmin();
  if (!admin) return { error: "Not authorized" };

  const supabase = createAdminClient();
  const { error } = await supabase
    .from("nexgigs_profiles")
    .update({ suspended_at: null, suspension_reason: null })
    .eq("id", userId);
  if (error) return { error: safeError("admin.adminUnsuspendUser", error) };
  const { error: legacyError } = await supabase
    .from("nexgigs_profiles")
    .update({ verification_tier: "basic" })
    .eq("id", userId)
    .eq("verification_tier", "suspended");
  if (legacyError) return { error: safeError("admin.adminUnsuspendUser.legacy", legacyError) };

  await logAuditEvent(await currentUserId(), "admin.action", "profile", userId, { action: "restored" });
  return { success: true };
}

/**
 * Admin: toggle admin status for a user.
 */
export async function adminToggleAdmin(userId: string, makeAdmin: boolean) {
  const admin = await isAdmin();
  if (!admin) return { error: "Not authorized" };

  const supabase = createAdminClient();
  const { error } = await supabase
    .from("nexgigs_profiles")
    .update({ is_admin: makeAdmin })
    .eq("id", userId);

  return error ? { error: safeError("admin.adminToggleAdmin", error) } : { success: true };
}

/**
 * Admin: set a user's subscription tier (bypasses Stripe).
 * Used for testing, family, and admin accounts.
 */
export async function adminSetTier(userId: string, tier: string) {
  const admin = await isAdmin();
  if (!admin) return { error: "Not authorized" };

  const supabase = createAdminClient();

  // First check if the subscriptions table exists by trying a select
  const { error: tableCheck } = await supabase
    .from("nexgigs_subscriptions")
    .select("id")
    .limit(1);

  if (tableCheck) {
    // Table might not exist — create it inline
    return { error: safeError("admin.setTier.table", tableCheck, "Plans can't be read right now. Check the server log for the database error.") };
  }

  // A plan the member pays for has to end in Stripe first, or they'd be
  // charged for a plan NexGigs no longer shows.
  const { data: current, error: currentError } = await supabase
    .from("nexgigs_subscriptions")
    .select("stripe_subscription_id, status")
    .eq("user_id", userId)
    .maybeSingle();
  if (currentError) {
    return { error: safeError("admin.setTier.current", currentError, "We couldn't check that member's plan. Please try again.") };
  }
  if (stillBills(current)) {
    return { error: "This member pays for their plan through Stripe. Cancel it in Stripe first, then set a plan here." };
  }

  // Deactivate any existing active subscription
  await supabase
    .from("nexgigs_subscriptions")
    .update({ status: "cancelled" })
    .eq("user_id", userId)
    .eq("status", "active");

  if (tier === "free") {
    return { success: true, tier: "free" };
  }

  // Upsert admin-granted subscription (matches webhook pattern)
  const { data, error } = await supabase
    .from("nexgigs_subscriptions")
    .upsert({
      user_id: userId,
      tier,
      status: "active",
      stripe_subscription_id: `admin_granted_${Date.now()}`,
      // Not a Founding free plan, so the daily founder job leaves it alone.
      founder_perk: false,
      price_monthly: 0,
      current_period_end: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
    }, { onConflict: "user_id" })
    .select()
    .maybeSingle();

  if (error) {
    return { error: safeError("admin.setTier", error, "We couldn't change that plan. Check the server log for the database error.") };
  }

  return { success: true, tier: data?.tier ?? tier };
}

/**
 * Admin: get subscription info for a user.
 */
export async function adminGetUserTier(userId: string) {
  const admin = await isAdmin();
  if (!admin) return { tier: "free" };

  const supabase = createAdminClient();
  const { data } = await supabase
    .from("nexgigs_subscriptions")
    .select("tier, status, current_period_end")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return { tier: data?.tier ?? "free", expiresAt: data?.current_period_end };
}
