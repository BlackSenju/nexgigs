"use server";

// The admin side of gig payments: hires with a problem reported, a payment
// dispute, or a payout or refund that didn't finish. The owner decides who
// gets the money; the database and Stripe steps are the same as members use.
import { z } from "zod";
import { isAdmin } from "@/lib/actions/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { refundGigHire, releaseGigPayout } from "@/lib/gig-payout";
import { sendNotification } from "@/lib/notifications";
import { logAuditEvent } from "@/lib/audit";
import { safeError } from "@/lib/safe-error";
import { formatCents } from "@/lib/gig-payments";
import { hiredGigLink } from "@/lib/gig-hire-events";

export interface GigProblem {
  id: string;
  status: string;
  jobTitle: string | null;
  posterName: string;
  giggerName: string;
  hirerTotalCents: number | null;
  giggerPayoutCents: number | null;
  problemNote: string | null;
  problemReportedAt: string | null;
  doneAt: string | null;
  statusBefore: string | null;
}

const NEEDS_ADMIN = ["problem", "releasing", "cancelling"];

type Person = { first_name: string | null; last_initial: string | null } | null;
const nameOf = (p: Person) => p?.first_name ? `${p.first_name}${p.last_initial ? ` ${p.last_initial}.` : ""}` : "Unknown";

export async function listGigProblems(): Promise<{ ok: true; problems: GigProblem[] } | { ok: false; error: string }> {
  if (!(await isAdmin())) return { ok: false, error: "Admins only" };
  const { data, error } = await createAdminClient().from("nexgigs_hired_jobs")
    .select(`id, status, status_before, hirer_total_cents, gigger_payout_cents, problem_note, problem_reported_at, done_at,
      job:nexgigs_jobs(title),
      poster:nexgigs_profiles!poster_id(first_name, last_initial),
      gigger:nexgigs_profiles!gigger_id(first_name, last_initial)`)
    .in("status", NEEDS_ADMIN)
    .order("problem_reported_at", { ascending: true, nullsFirst: false })
    .limit(100);
  if (error) return { ok: false, error: safeError("gigAdmin.list", error, "Couldn't load gig problems") };
  return {
    ok: true,
    problems: (data ?? []).map((row) => ({
      id: row.id,
      status: row.status ?? "",
      jobTitle: (row.job as { title: string } | null)?.title ?? null,
      posterName: nameOf(row.poster as Person),
      giggerName: nameOf(row.gigger as Person),
      hirerTotalCents: row.hirer_total_cents,
      giggerPayoutCents: row.gigger_payout_cents,
      problemNote: row.problem_note,
      problemReportedAt: row.problem_reported_at,
      doneAt: row.done_at,
      statusBefore: row.status_before,
    })),
  };
}

const settleInput = z.object({ hiredJobId: z.uuid(), outcome: z.enum(["pay_gigger", "refund_hirer"]) });

async function tell(userId: string, title: string, body: string, link: string) {
  await sendNotification({ userId, type: "hired", title, body, link }).catch((error) =>
    console.error("Gig notification failed", error instanceof Error ? error.message : error));
}

/** Settles a gig: pay the gigger, or refund the hirer in full. Also retries a stuck one. */
export async function settleGigProblem(input: z.input<typeof settleInput>): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = settleInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick an outcome" };
  if (!(await isAdmin())) return { ok: false, error: "Admins only" };
  const { data: { user } } = await createClient().auth.getUser();
  if (!user) return { ok: false, error: "Sign in first" };
  const { hiredJobId, outcome } = parsed.data;
  const link = hiredGigLink(hiredJobId);

  if (outcome === "pay_gigger") {
    const paid = await releaseGigPayout(hiredJobId, "admin", user.id);
    if (!paid.ok) return paid;
    await tell(paid.giggerId, "You've been paid", `NexGigs support settled your gig: ${formatCents(paid.cents)} is on its way to you.`, link);
    await tell(paid.posterId, "Gig settled", "NexGigs support looked at the problem you reported and paid the gigger.", link);
    void logAuditEvent(user.id, "payment.released", "hired_job", hiredJobId, { cents: paid.cents, by: "admin" });
    return { ok: true };
  }

  const refunded = await refundGigHire(hiredJobId, "admin", user.id, "settled_by_admin");
  if (!refunded.ok) return refunded;
  await tell(refunded.posterId, "Refund on its way",
    `NexGigs support settled your gig: ${formatCents(refunded.cents)} is being refunded to your card.`, link);
  await tell(refunded.giggerId, "Gig settled", "NexGigs support looked at the problem and refunded the hirer.", link);
  void logAuditEvent(user.id, "payment.refunded", "hired_job", hiredJobId, { cents: refunded.cents, by: "admin" });
  return { ok: true };
}
