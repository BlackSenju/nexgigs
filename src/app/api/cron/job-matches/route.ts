import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, jobMatchesDigestEmail } from "@/lib/email";
import { NO_POSTAL_ADDRESS, marketingRecipients, postalAddress } from "@/lib/marketing-email";
import { calculateDistance } from "@/lib/distance";
import { safeError } from "@/lib/safe-error";
import { apiError } from "@/lib/api-response";

/**
 * GET /api/cron/job-matches
 *
 * Daily digest of new jobs matching each active gigger's skills.
 * Scheduled via vercel.json cron to run at 14:00 UTC (~9am CT).
 *
 * Security: Vercel signs cron requests with the `Authorization` header
 * using the project's CRON_SECRET env var. We reject anything else to
 * prevent someone from spamming the endpoint.
 *
 * Logic:
 * 1. Find all jobs posted in the last 24 hours
 * 2. Find all active giggers with at least one skill
 * 3. For each gigger, filter jobs by matching skill category
 * 4. Rank by distance + recency, take top 5
 * 5. Send digest email only if matches exist (no empty digests)
 *
 * Members who unsubscribed are left out, and nothing is sent until
 * EMAIL_POSTAL_ADDRESS is set (lib/marketing-email.ts).
 */

type JobRow = {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly city: string;
  readonly state: string;
  readonly price: number | null;
  readonly hourly_rate: number | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly created_at: string;
};

type GiggerRow = {
  readonly id: string;
  readonly first_name: string;
  readonly city: string;
  readonly state: string;
  readonly latitude: number | null;
  readonly longitude: number | null;
};

interface CronResult {
  totalGiggers: number;
  emailsSent: number;
  emailsFailed: number;
  skippedOptedOut: number;
  errors: string[];
}

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  // Verify Vercel cron secret
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret) {
    return apiError("server_error", "CRON_SECRET not configured");
  }

  if (authHeader !== `Bearer ${cronSecret}`) {
    return apiError("not_authenticated", "Unauthorized");
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch (err) {
    return apiError("server_error", safeError("cron.job-matches.admin", err, "Server is not configured for this job"));
  }

  const result: CronResult = {
    totalGiggers: 0,
    emailsSent: 0,
    emailsFailed: 0,
    skippedOptedOut: 0,
    errors: [],
  };

  // No address, no marketing email. Said in the log as well, since nobody reads this answer.
  const address = postalAddress();
  if (!address) {
    console.warn(`[cron.job-matches] ${NO_POSTAL_ADDRESS}`);
    return NextResponse.json({ ...result, message: NO_POSTAL_ADDRESS });
  }

  try {
    // 1. Fetch all jobs posted in the last 24 hours
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recentJobs } = await admin
      .from("nexgigs_jobs")
      .select(
        "id, title, category, city, state, price, hourly_rate, latitude, longitude, created_at"
      )
      .eq("status", "open")
      .gte("created_at", yesterday)
      .order("created_at", { ascending: false });

    const jobs: readonly JobRow[] = (recentJobs ?? []) as JobRow[];

    if (jobs.length === 0) {
      return NextResponse.json({
        ...result,
        message: "No new jobs in the last 24 hours. Skipping digest.",
      });
    }

    // 2. Fetch all active giggers with at least one skill
    // We do this in two steps to keep the queries simple
    const { data: skillRows } = await admin
      .from("nexgigs_skills")
      // The column is `category` (it was queried as `skill_category`, which doesn't exist).
      .select("user_id, category");

    const skillsByUser = new Map<string, Set<string>>();
    for (const row of skillRows ?? []) {
      if (!row.user_id) continue;
      const existing = skillsByUser.get(row.user_id) ?? new Set<string>();
      existing.add(row.category);
      skillsByUser.set(row.user_id, existing);
    }

    const activeGiggerIds = Array.from(skillsByUser.keys());
    if (activeGiggerIds.length === 0) {
      return NextResponse.json({
        ...result,
        message: "No giggers with skills yet. Skipping digest.",
      });
    }

    // Fetch profile info for the giggers (in batches of 100)
    const allGiggers: GiggerRow[] = [];
    for (let i = 0; i < activeGiggerIds.length; i += 100) {
      const batch = activeGiggerIds.slice(i, i + 100);
      const { data } = await admin
        .from("nexgigs_profiles")
        .select("id, first_name, city, state, latitude, longitude")
        .in("id", batch)
        .eq("is_gigger", true)
        // Not members who asked to delete their account.
        .is("deletion_requested_at", null);

      if (data) allGiggers.push(...(data as GiggerRow[]));
    }

    result.totalGiggers = allGiggers.length;

    // 3. For each gigger, match jobs and send digest
    const recipients = await marketingRecipients(admin, allGiggers.map((gigger) => gigger.id));
    for (const gigger of allGiggers) {
      const unsubscribe = recipients.get(gigger.id);
      if (!unsubscribe) {
        result.skippedOptedOut += 1;
        continue;
      }
      try {
        const giggerSkills = skillsByUser.get(gigger.id) ?? new Set<string>();

        // Filter jobs by matching skill category
        const matching = jobs
          .filter((job) => giggerSkills.has(job.category))
          .map((job) => {
            let distance: number | undefined;
            if (
              gigger.latitude != null &&
              gigger.longitude != null &&
              job.latitude != null &&
              job.longitude != null
            ) {
              distance = calculateDistance(
                Number(gigger.latitude),
                Number(gigger.longitude),
                Number(job.latitude),
                Number(job.longitude)
              );
            }
            return { job, distance };
          })
          // Sort: closest first, then most recent
          .sort((a, b) => {
            if (a.distance != null && b.distance != null) {
              return a.distance - b.distance;
            }
            if (a.distance != null) return -1;
            if (b.distance != null) return 1;
            return (
              new Date(b.job.created_at).getTime() -
              new Date(a.job.created_at).getTime()
            );
          })
          .slice(0, 5);

        if (matching.length === 0) continue; // No matches — skip silently

        // Fetch gigger's email from auth.users
        const { data: authUser } = await admin.auth.admin.getUserById(gigger.id);
        const giggerEmail = authUser?.user?.email;
        if (!giggerEmail) continue;

        // Build the email
        const email = jobMatchesDigestEmail({
          firstName: gigger.first_name,
          unsubscribeUrl: unsubscribe.page,
          postalAddress: address,
          matches: matching.map(({ job, distance }) => ({
            id: job.id,
            title: job.title,
            category: job.category,
            city: job.city,
            distance,
            price: job.price,
            hourlyRate: job.hourly_rate,
          })),
        });

        const sendResult = await sendEmail(
          giggerEmail,
          email.subject,
          email.html,
          { oneClickUnsubscribeUrl: unsubscribe.oneClick }
        );

        if (sendResult.success) {
          result.emailsSent += 1;
        } else {
          result.emailsFailed += 1;
          result.errors.push(
            `${gigger.id}: ${sendResult.error ?? "unknown"}`
          );
        }
      } catch (err) {
        result.emailsFailed += 1;
        // The response lists who failed; why is in the log.
        const msg = safeError("cron.job-matches.send", err, "send failed");
        result.errors.push(`${gigger.id}: ${msg}`);
      }
    }

    return NextResponse.json({
      success: true,
      ...result,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return apiError("server_error", safeError("cron.job-matches", err, "The job stopped early"), { extra: { partial: result } });
  }
}
