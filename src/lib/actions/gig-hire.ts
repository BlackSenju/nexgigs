"use server";

// Hiring and paying for a gig: the hirer pays the price and their service
// fee through Stripe Checkout, the gigger marks the job done, and the gigger
// is paid out when the hirer confirms (or 3 days pass). Each step is checked
// again in the database; see 20261216000000_gig_payment_loop.sql.
import { headers } from "next/headers";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe";
import { stripeReturnOrigin } from "@/lib/stripe-return-origin";
import { sendNotification } from "@/lib/notifications";
import { notifyDiscord } from "@/lib/discord";
import { logAuditEvent } from "@/lib/audit";
import { awardXP } from "@/lib/actions/xp";
import { safeError } from "@/lib/safe-error";
import { clientAddress, withinLimits } from "@/lib/request-limits";
import { GIG_HIRE_TYPE, hiredGigLink } from "@/lib/gig-hire-events";
import { refundGigHire, releaseGigPayout, transferGroupFor } from "@/lib/gig-payout";
import {
  CHECKOUT_MINUTES, agreedPriceCents, formatCents, giggerCommissionRate, posterFeeRate, quoteGigHire,
} from "@/lib/gig-payments";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const TRY_AGAIN = "We couldn't do that. Please try again.";
const uuid = z.uuid();

/** Database refusals (P0001) are written for people; anything else is logged and replaced. */
function refusal(scope: string, error: { code?: string; message: string }): string {
  return error.code === "P0001" ? error.message : safeError(scope, error, TRY_AGAIN);
}

async function signedInUser() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

/** Best effort: the step already happened, so a lost notice mustn't undo it. */
async function tell(userId: string, title: string, body: string, link: string) {
  try {
    await sendNotification({ userId, type: "hired", title, body, link });
  } catch (error) {
    console.error("Gig notification failed", error instanceof Error ? error.message : error);
  }
}

async function gigTitle(jobId: string): Promise<string> {
  const { data } = await createAdminClient().from("nexgigs_jobs").select("title").eq("id", jobId).maybeSingle();
  return data?.title ?? "your gig";
}

async function activeTiers(admin: ReturnType<typeof createAdminClient>, userId: string) {
  const { data, error } = await admin.from("nexgigs_subscriptions")
    .select("tier").eq("user_id", userId).eq("status", "active");
  if (error) throw error;
  return data ?? [];
}

export interface GigHirePreview {
  priceCents: number;
  posterFeeCents: number;
  posterFeeRate: number;
  hirerTotalCents: number;
}

/** What the hirer will pay, shown before they're sent to checkout. */
export async function previewGigHire(applicationId: string): Promise<Result<{ preview: GigHirePreview }>> {
  if (!uuid.safeParse(applicationId).success) return { ok: false, error: "That application is gone" };
  const { user } = await signedInUser();
  if (!user) return { ok: false, error: "Sign in to hire" };
  try {
    const admin = createAdminClient();
    const { data: app, error } = await admin.from("nexgigs_applications")
      .select("bid_amount, job:nexgigs_jobs(price, poster_id)").eq("id", applicationId).maybeSingle();
    if (error) throw error;
    const job = app?.job as { price: number | null; poster_id: string } | null;
    if (!app || !job || job.poster_id !== user.id) return { ok: false, error: "You can only hire on your own gigs" };
    const priceCents = agreedPriceCents(app.bid_amount, job.price);
    if (priceCents === null) {
      return { ok: false, error: "This gig has no set price and the applicant didn't bid. Agree on a price in messages, then ask them to update their bid." };
    }
    const quote = quoteGigHire(priceCents, posterFeeRate(await activeTiers(admin, user.id)), 0);
    return { ok: true, preview: {
      priceCents: quote.priceCents, posterFeeCents: quote.posterFeeCents,
      posterFeeRate: quote.posterFeeRate, hirerTotalCents: quote.hirerTotalCents,
    } };
  } catch (error) {
    return { ok: false, error: safeError("gigHire.preview", error, TRY_AGAIN) };
  }
}

interface StartOutcome {
  outcome: "created" | "existing" | "busy" | "taken";
  hired_job_id: string;
  session_id?: string;
  /** When this hire's checkout closes, fixed when the hire starts. */
  expires_at?: string;
}

/**
 * Starts hiring an applicant. Returns the Stripe Checkout page to send the
 * hirer to, or the hire's page if someone is already hired.
 */
export async function startGigHire(applicationId: string): Promise<Result<{ url: string }>> {
  if (!uuid.safeParse(applicationId).success) return { ok: false, error: "That application is gone" };
  const { user } = await signedInUser();
  if (!user) return { ok: false, error: "Sign in to hire" };

  // Gig payments stay on Stripe test keys until the 2.0 launch is signed off.
  if (!/^(sk|rk)_test_/.test(process.env.STRIPE_SECRET_KEY ?? "")) {
    return { ok: false, error: "Paying for gigs on NexGigs is coming soon." };
  }
  const requestHeaders = headers();
  const allowed = await withinLimits([["checkoutPerUser", user.id], ["checkoutPerIp", clientAddress(requestHeaders)]]);
  if (!allowed) return { ok: false, error: "Too many checkout attempts. Wait a few minutes and try again." };

  const admin = createAdminClient();
  try {
    const { data: app, error: appError } = await admin.from("nexgigs_applications")
      .select("id, gigger_id, bid_amount, job:nexgigs_jobs(id, title, price, poster_id)")
      .eq("id", applicationId).maybeSingle();
    const job = app?.job as { id: string; title: string; price: number | null; poster_id: string } | null;
    if (appError) throw appError;
    if (!app || !job || job.poster_id !== user.id) return { ok: false, error: "You can only hire on your own gigs" };
    const giggerId = app.gigger_id;
    if (!giggerId) return { ok: false, error: "That applicant's account is gone" };

    const priceCents = agreedPriceCents(app.bid_amount, job.price);
    if (priceCents === null) {
      return { ok: false, error: "This gig has no set price and the applicant didn't bid. Agree on a price in messages, then ask them to update their bid." };
    }

    // Paid out to the gigger later, so their payout account must be ready now.
    const { data: gigger } = await admin.from("nexgigs_profiles")
      .select("stripe_connect_account_id").eq("id", giggerId).maybeSingle();
    const connectId = gigger?.stripe_connect_account_id;
    const account = connectId ? await stripe.accounts.retrieve(connectId) : null;
    if (!account || account.metadata?.nexgigs_user_id !== giggerId || account.capabilities?.transfers !== "active") {
      return { ok: false, error: "This gigger hasn't finished setting up payouts yet, so they can't be hired through NexGigs. Ask them to finish it in Settings." };
    }

    const [posterTiers, giggerTiers] = await Promise.all([activeTiers(admin, user.id), activeTiers(admin, giggerId)]);
    const quote = quoteGigHire(priceCents, posterFeeRate(posterTiers), giggerCommissionRate(giggerTiers));
    const expiresAt = new Date(Date.now() + CHECKOUT_MINUTES * 60_000);

    const start = async (supersede: string | null) => {
      const { data, error } = await admin.rpc("nexgigs_gig_start_hire", {
        p_poster_id: user.id, p_application_id: applicationId, p_price_cents: quote.priceCents,
        p_hirer_total_cents: quote.hirerTotalCents, p_gigger_payout_cents: quote.giggerPayoutCents,
        p_platform_fee_cents: quote.platformFeeCents, p_poster_fee_rate: quote.posterFeeRate,
        p_gigger_commission_rate: quote.giggerCommissionRate, p_expires_at: expiresAt.toISOString(),
        p_supersede_session: supersede,
      });
      if (error) return { error };
      return { started: data as unknown as StartOutcome };
    };

    let attempt = await start(null);
    // Another applicant's checkout is still open: close it in Stripe first, so
    // it can't be paid after this one starts.
    if (attempt.started?.outcome === "busy" && attempt.started.session_id) {
      try {
        await stripe.checkout.sessions.expire(attempt.started.session_id);
      } catch {
        return { ok: false, error: "Someone else's checkout for this gig is finishing. Refresh in a minute." };
      }
      attempt = await start(attempt.started.session_id);
    }
    if (attempt.error) {
      return { ok: false, error: refusal("gigHire.startHire", attempt.error) };
    }
    const started = attempt.started as StartOutcome;
    const origin = stripeReturnOrigin(`https://${requestHeaders.get("host") ?? "nexgigs.com"}`);
    const hirePage = new URL(hiredGigLink(started.hired_job_id), origin).href;

    if (started.outcome === "taken") return { ok: true, url: hirePage };
    if (started.outcome === "busy") return { ok: false, error: "Someone else's checkout for this gig is still open. Try again in a minute." };
    if (started.outcome === "existing" && started.session_id) {
      const existing = await stripe.checkout.sessions.retrieve(started.session_id);
      if (existing.status === "open" && existing.url) return { ok: true, url: existing.url };
      if (existing.status === "complete") return { ok: true, url: hirePage };
      return { ok: false, error: "That checkout ended. Try again to start a new one." };
    }

    const metadata = { nexgigs_type: GIG_HIRE_TYPE, nexgigs_hired_job_id: started.hired_job_id };
    let session;
    try {
      session = await stripe.checkout.sessions.create({
        mode: "payment",
        client_reference_id: started.hired_job_id,
        line_items: [
          { price_data: { currency: "usd", product_data: { name: `Gig: ${job.title}`.slice(0, 250) }, unit_amount: quote.priceCents }, quantity: 1 },
          ...(quote.posterFeeCents > 0 ? [{
            price_data: { currency: "usd", product_data: { name: "NexGigs service fee" }, unit_amount: quote.posterFeeCents }, quantity: 1,
          }] : []),
        ],
        metadata,
        payment_intent_data: {
          metadata,
          transfer_group: transferGroupFor(started.hired_job_id),
          description: `NexGigs gig: ${job.title}`.slice(0, 500),
        },
        // The stored time, not a new one: a retry then sends Stripe the same
        // request, and the database and Stripe agree on when it closes.
        expires_at: Math.floor(new Date(started.expires_at ?? expiresAt).getTime() / 1000),
        success_url: `${hirePage}?paid=1`,
        cancel_url: new URL(`/gigs/applicants?jobId=${job.id}`, origin).href,
      }, { idempotencyKey: `nexgigs-gig-hire-${started.hired_job_id}` });
    } catch (stripeError) {
      await admin.rpc("nexgigs_gig_cancel_unstarted", { p_hired_job_id: started.hired_job_id, p_reason: "stripe_refused" });
      return { ok: false, error: safeError("gigHire.checkout", stripeError, TRY_AGAIN) };
    }

    const { data: saved } = await admin.rpc("nexgigs_gig_set_checkout_session", {
      p_hired_job_id: started.hired_job_id, p_session_id: session.id,
    });
    if (!saved || !session.url) {
      await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
      return { ok: false, error: TRY_AGAIN };
    }
    return { ok: true, url: session.url };
  } catch (error) {
    return { ok: false, error: safeError("gigHire.start", error, TRY_AGAIN) };
  }
}

/** The gigger says the job is finished. The hirer then has 3 days. */
export async function markGigDone(hiredJobId: string): Promise<Result> {
  if (!uuid.safeParse(hiredJobId).success) return { ok: false, error: "That job is gone" };
  const { supabase, user } = await signedInUser();
  if (!user) return { ok: false, error: "Sign in first" };
  const { data, error } = await supabase.rpc("nexgigs_gig_mark_done", { p_hired_job_id: hiredJobId });
  if (error) return { ok: false, error: refusal("gigHire.markDone", error) };
  const done = data as { poster_id: string; job_id: string };
  const title = await gigTitle(done.job_id);
  await tell(done.poster_id, "Job marked done",
    `Your gigger marked ${title} done. Confirm it to pay them, or report a problem within 3 days. With no answer, it's confirmed and paid out.`,
    hiredGigLink(hiredJobId));
  return { ok: true };
}

/** The hirer confirms the job is done; the gigger is paid out now. */
export async function confirmGigDone(hiredJobId: string): Promise<Result> {
  if (!uuid.safeParse(hiredJobId).success) return { ok: false, error: "That job is gone" };
  const { user } = await signedInUser();
  if (!user) return { ok: false, error: "Sign in first" };
  const paid = await releaseGigPayout(hiredJobId, "hirer", user.id);
  if (!paid.ok) return paid;
  const title = await gigTitle(paid.jobId);
  await tell(paid.giggerId, "You've been paid",
    `${formatCents(paid.cents)} for ${title} is on its way to your payout account. Leave a review while it's fresh.`,
    hiredGigLink(hiredJobId));
  void logAuditEvent(user.id, "payment.released", "hired_job", hiredJobId, { cents: paid.cents, by: "hirer" });
  return { ok: true };
}

const problemNote = z.string().trim().min(1).max(1000);

/** The hirer says something went wrong. The payout waits for NexGigs support. */
export async function reportGigProblem(hiredJobId: string, note: string): Promise<Result> {
  if (!uuid.safeParse(hiredJobId).success) return { ok: false, error: "That job is gone" };
  const parsed = problemNote.safeParse(note);
  if (!parsed.success) return { ok: false, error: "Say what went wrong, in up to 1,000 characters" };
  const { supabase, user } = await signedInUser();
  if (!user) return { ok: false, error: "Sign in first" };
  const { data, error } = await supabase.rpc("nexgigs_gig_report_problem", { p_hired_job_id: hiredJobId, p_note: parsed.data });
  if (error) return { ok: false, error: refusal("gigHire.problem", error) };
  const reported = data as { gigger_id: string; job_id: string };
  const title = await gigTitle(reported.job_id);
  await tell(reported.gigger_id, "Your hirer reported a problem",
    `The payout for ${title} is on hold while NexGigs support looks at it. Reply in messages if you can help sort it out.`,
    hiredGigLink(hiredJobId));
  await notifyDiscord("security_alert", { message: `Gig problem reported on hire ${hiredJobId}. Settle it in the admin Gig problems tab.`, user: user.id })
    .catch(() => undefined);
  return { ok: true };
}

/** Either side cancels before Mark done; the hirer gets everything back. */
export async function cancelGig(hiredJobId: string): Promise<Result> {
  if (!uuid.safeParse(hiredJobId).success) return { ok: false, error: "That job is gone" };
  const { user } = await signedInUser();
  if (!user) return { ok: false, error: "Sign in first" };
  const refunded = await refundGigHire(hiredJobId, "member", user.id, "cancelled_by_member");
  if (!refunded.ok) return refunded;
  const title = await gigTitle(refunded.jobId);
  const link = hiredGigLink(hiredJobId);
  const other = user.id === refunded.posterId ? refunded.giggerId : refunded.posterId;
  await tell(other, "Gig cancelled", `${title} was cancelled. The hirer gets a full refund.`, link);
  await tell(refunded.posterId, "Refund on its way",
    `${formatCents(refunded.cents)} for ${title} is being refunded to your card. It usually shows in 5 to 10 days.`, link);
  void logAuditEvent(user.id, "job.cancelled", "hired_job", hiredJobId, { refunded_cents: refunded.cents });
  return { ok: true };
}

const ratingInput = z.object({
  hiredJobId: z.uuid(),
  quality: z.number().int().min(1).max(5),
  punctuality: z.number().int().min(1).max(5),
  communication: z.number().int().min(1).max(5),
  wouldHireAgain: z.boolean(),
  review: z.string().trim().max(1000).optional(),
});

/** Reviews show once both sides have written one, or 14 days after the job. */
export async function submitGigRating(input: z.input<typeof ratingInput>): Promise<Result<{ visible: boolean }>> {
  const parsed = ratingInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Give each part 1 to 5 stars, and keep the review to 1,000 characters" };
  const { supabase, user } = await signedInUser();
  if (!user) return { ok: false, error: "Sign in first" };
  const r = parsed.data;
  const { data, error } = await supabase.rpc("nexgigs_gig_submit_rating", {
    p_hired_job_id: r.hiredJobId, p_quality: r.quality, p_punctuality: r.punctuality,
    p_communication: r.communication, p_would_hire_again: r.wouldHireAgain, p_review: r.review ?? "",
  });
  if (error) return { ok: false, error: refusal("gigHire.rating", error) };
  const result = data as { visible: boolean; ratee_id: string };

  if ((r.review ?? "").length > 20) void awardXP(user.id, "detailed_review_left").catch(() => undefined);
  await tell(result.ratee_id, "You got a review",
    result.visible ? "Both reviews for your gig are in and now show on your profiles."
      : "Leave yours too: both reviews show once you have, or in 14 days.",
    hiredGigLink(r.hiredJobId));
  void logAuditEvent(user.id, "rating.submitted", "hired_job", r.hiredJobId, {});
  return { ok: true, visible: result.visible };
}
