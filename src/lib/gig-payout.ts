import "server-only";

// Moves gig money in Stripe: pays the gigger out, or refunds the hirer in full.
// Each step is claimed in the database first ("releasing", "cancelling"), so
// two taps, the daily job and an admin can't move the same money twice.
// Before creating anything, Stripe is asked whether an earlier attempt already
// went through, so a retry after a crash finds that transfer or refund
// instead of making a second one. A payout is never made once a refund
// exists, and a refund is never made once a payout exists.
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { notifyDiscord } from "@/lib/discord";
import { stripeRefusedOutright } from "@/lib/gig-payments";

type Admin = ReturnType<typeof createAdminClient>;

export type MoneyResult =
  | { ok: true; hiredJobId: string; jobId: string; posterId: string; giggerId: string; cents: number }
  | { ok: false; error: string };

export type ReleaseBy = "hirer" | "auto" | "admin";
export type CancelBy = "member" | "admin";

const TRY_AGAIN = "We couldn't finish that. Please try again in a few minutes.";
const IN_PROGRESS = "It's going through. If it doesn't show as finished within the hour, NexGigs support will finish it.";
const BLOCKED = "This gig needs NexGigs support to finish it. They've been told.";

interface ReleaseClaim {
  hired_job_id: string; job_id: string; poster_id: string; gigger_id: string;
  payout_cents: number; charge_id: string; payment_intent_id: string | null; attempt: number;
}

interface CancelClaim {
  hired_job_id: string; job_id: string; poster_id: string; gigger_id: string;
  payment_intent_id: string; refund_cents: number; attempt: number;
}

export const transferGroupFor = (hiredJobId: string) => `gig_${hiredJobId}`;

/** Database refusals (P0001) are written for people; anything else isn't shown. */
function claimError(error: { code?: string; message: string }): string {
  return error.code === "P0001" ? error.message : TRY_AGAIN;
}

async function alert(message: string) {
  await notifyDiscord("security_alert", { message, user: "system" }).catch(() => undefined);
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function unclaim(admin: Admin, hiredJobId: string) {
  const { error } = await admin.rpc("nexgigs_gig_unclaim", { p_hired_job_id: hiredJobId });
  if (error) await alert(`Gig hire ${hiredJobId} is stuck mid payout or refund and couldn't be released: ${error.message}`);
}

/** Puts the hire back and tells the owner, when the other kind of money move already happened. */
async function blocked(admin: Admin, hiredJobId: string, message: string): Promise<MoneyResult> {
  await unclaim(admin, hiredJobId);
  await alert(`Gig hire ${hiredJobId}: ${message} Settle it in the admin Gig problems tab.`);
  return { ok: false, error: BLOCKED };
}

/** Frees the claim when nothing moved; otherwise leaves it for the admin Gig problems tab. */
async function stripeFailed(admin: Admin, hiredJobId: string, what: string, error: unknown): Promise<MoneyResult> {
  if (stripeRefusedOutright(error)) {
    await unclaim(admin, hiredJobId);
    await alert(`Gig ${what} refused by Stripe for hire ${hiredJobId}: ${reasonOf(error)}`);
    return { ok: false, error: TRY_AGAIN };
  }
  await alert(`Gig ${what} for hire ${hiredJobId} may or may not have gone through (${reasonOf(error)}). `
    + "It's held; retry it in the admin Gig problems tab after 5 minutes.");
  return { ok: false, error: IN_PROGRESS };
}

async function existingTransfer(hiredJobId: string): Promise<Stripe.Transfer | null> {
  const list = await stripe.transfers.list({ transfer_group: transferGroupFor(hiredJobId), limit: 10 });
  return list.data.find((t) => !t.reversed) ?? null;
}

async function existingRefund(paymentIntentId: string): Promise<Stripe.Refund | null> {
  const list = await stripe.refunds.list({ payment_intent: paymentIntentId, limit: 10 });
  return list.data.find((r) => r.status === "succeeded" || r.status === "pending") ?? null;
}

/** The gigger's own payout account, checked again at payout time. */
async function payoutAccount(admin: Admin, giggerId: string): Promise<string | null> {
  const { data, error } = await admin.from("nexgigs_profiles")
    .select("stripe_connect_account_id").eq("id", giggerId).maybeSingle();
  const accountId = data?.stripe_connect_account_id;
  if (error || !accountId) return null;
  const account = await stripe.accounts.retrieve(accountId);
  const ok = account.metadata?.nexgigs_user_id === giggerId && account.capabilities?.transfers === "active";
  return ok ? accountId : null;
}

/** Pays the gigger their share of a hire. */
export async function releaseGigPayout(hiredJobId: string, by: ReleaseBy, actorId: string | null): Promise<MoneyResult> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("nexgigs_gig_claim_release", {
    p_hired_job_id: hiredJobId, p_by: by, p_actor: actorId,
  });
  if (error || !data) return { ok: false, error: error ? claimError(error) : TRY_AGAIN };
  const claim = data as unknown as ReleaseClaim;

  // Look first. Nothing has been created yet, so a failure here frees the claim.
  let found: Stripe.Transfer | null;
  let refunded = false;
  let destination: string | null = null;
  try {
    found = await existingTransfer(hiredJobId);
    if (!found && claim.payment_intent_id) refunded = (await existingRefund(claim.payment_intent_id)) !== null;
    if (!found && !refunded) destination = await payoutAccount(admin, claim.gigger_id);
  } catch (lookupError) {
    await unclaim(admin, hiredJobId);
    await alert(`Gig payout check failed for hire ${hiredJobId}: ${reasonOf(lookupError)}`);
    return { ok: false, error: TRY_AGAIN };
  }
  if (refunded) return blocked(admin, hiredJobId, "the hirer was already refunded, so the gigger wasn't paid out.");
  if (!found && !destination) {
    await unclaim(admin, hiredJobId);
    await alert(`Gig hire ${hiredJobId}: the gigger's payout account isn't ready or isn't theirs, so the payout waits.`);
    return { ok: false, error: "The gigger's payout account isn't set up, so the payment can't be sent yet. NexGigs support has been told." };
  }

  let transfer: Stripe.Transfer;
  try {
    transfer = found ?? await stripe.transfers.create({
      amount: claim.payout_cents,
      currency: "usd",
      destination: destination as string,
      // Paid out of this hire's own charge, so it waits for that money to settle
      // rather than drawing on the platform balance.
      source_transaction: claim.charge_id,
      transfer_group: transferGroupFor(hiredJobId),
      metadata: { nexgigs_type: "gig_payout", nexgigs_hired_job_id: hiredJobId },
    }, { idempotencyKey: `nexgigs-gig-payout-${hiredJobId}-${claim.attempt}` });
  } catch (stripeError) {
    return stripeFailed(admin, hiredJobId, "payout", stripeError);
  }

  const { error: finishError } = await admin.rpc("nexgigs_gig_finish_release", {
    p_hired_job_id: hiredJobId, p_transfer_id: transfer.id, p_by: by,
  });
  if (finishError) {
    // The money moved; only the record lags. An admin retry finds the transfer.
    await alert(`Gig hire ${hiredJobId} was paid out (${transfer.id}) but not recorded: ${finishError.message}. Retry it in the admin Gig problems tab.`);
    return { ok: false, error: IN_PROGRESS };
  }
  return {
    ok: true, hiredJobId, jobId: claim.job_id, posterId: claim.poster_id, giggerId: claim.gigger_id,
    cents: claim.payout_cents,
  };
}

/** Refunds everything the hirer paid, fees included, and reopens the gig. */
export async function refundGigHire(
  hiredJobId: string, by: CancelBy, actorId: string, reason: string,
): Promise<MoneyResult> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("nexgigs_gig_claim_cancel", {
    p_hired_job_id: hiredJobId, p_by: by, p_actor: actorId,
  });
  if (error || !data) return { ok: false, error: error ? claimError(error) : TRY_AGAIN };
  const claim = data as unknown as CancelClaim;

  let paidOut: boolean;
  let found: Stripe.Refund | null = null;
  try {
    paidOut = (await existingTransfer(hiredJobId)) !== null;
    if (!paidOut) found = await existingRefund(claim.payment_intent_id);
  } catch (lookupError) {
    await unclaim(admin, hiredJobId);
    await alert(`Gig refund check failed for hire ${hiredJobId}: ${reasonOf(lookupError)}`);
    return { ok: false, error: TRY_AGAIN };
  }
  if (paidOut) return blocked(admin, hiredJobId, "the gigger was already paid out, so the hirer wasn't refunded.");

  let refund: Stripe.Refund;
  try {
    refund = found ?? await stripe.refunds.create({
      payment_intent: claim.payment_intent_id,
      reason: "requested_by_customer",
      metadata: { nexgigs_type: "gig_refund", nexgigs_hired_job_id: hiredJobId },
    }, { idempotencyKey: `nexgigs-gig-refund-${hiredJobId}-${claim.attempt}` });
  } catch (stripeError) {
    return stripeFailed(admin, hiredJobId, "refund", stripeError);
  }

  const { error: finishError } = await admin.rpc("nexgigs_gig_finish_cancel", {
    p_hired_job_id: hiredJobId, p_refund_id: refund.id, p_actor: actorId, p_reason: reason,
  });
  if (finishError) {
    await alert(`Gig hire ${hiredJobId} was refunded (${refund.id}) but not recorded: ${finishError.message}. Retry it in the admin Gig problems tab.`);
    return { ok: false, error: IN_PROGRESS };
  }
  return {
    ok: true, hiredJobId, jobId: claim.job_id, posterId: claim.poster_id, giggerId: claim.gigger_id,
    cents: claim.refund_cents,
  };
}
