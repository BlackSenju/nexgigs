// Pure rules for paying for a gig: the fees, what each side sees, and which
// buttons each side gets. The database enforces the same rules
// (supabase/migrations/20261216000000_gig_payment_loop.sql); this module
// only computes amounts and words for the screens.
import { SUBSCRIPTION_TIERS } from "@/lib/subscription-config";

/** Days the hirer has to confirm or report a problem after Mark done. */
export const CONFIRM_DAYS = 3;
/** Days after a job is confirmed before one-sided reviews show. */
export const REVEAL_DAYS = 14;
/** Days after a job is confirmed that reviews can still be written. */
export const REVIEW_CLOSE_DAYS = 14;
/** Minutes a hire checkout stays open before Stripe closes it. */
export const CHECKOUT_MINUTES = 60;

/** Stripe's smallest US card charge is $0.50; the database also caps gigs at $50,000. */
export const MIN_GIG_CENTS = 50;
export const MAX_GIG_CENTS = 5_000_000;

/**
 * Giggers keep 100% of the agreed price; only the hirer pays a fee
 * (docs/plans/fees.md, owner Dec 2; in 2.0 on the owner's yes, Dec 3).
 * Hirers pay 10% with a $3 minimum, or their business plan's lower rate;
 * the minimum holds on every plan so a small gig still covers Stripe's fee.
 */
export const GIGGER_COMMISSION = 0;
export const DEFAULT_POSTER_FEE = 0.10;
export const MIN_POSTER_FEE_CENTS = 300;

export type GigStatus =
  | "awaiting_payment" | "active" | "done" | "problem" | "releasing" | "cancelling"
  | "completed" | "cancelled" | "payment_released";

export type GigRole = "hirer" | "gigger";

/** A hire still under way: money is coming in, held, or on its way out. */
export const LIVE_HIRE_STATUSES = [
  "awaiting_payment", "active", "done", "problem", "releasing", "cancelling",
] as const satisfies readonly GigStatus[];

export interface GigQuote {
  priceCents: number;
  posterFeeRate: number;
  posterFeeCents: number;
  hirerTotalCents: number;
  giggerCommissionRate: number;
  commissionCents: number;
  giggerPayoutCents: number;
  /** What NexGigs keeps: the hirer's fee plus the gigger's commission. */
  platformFeeCents: number;
}

type TierRow = { tier?: string | null };

function lowestRate(tiers: readonly TierRow[], key: "posterFee", fallback: number): number {
  let best = fallback;
  for (const row of tiers) {
    const plan = row.tier ? (SUBSCRIPTION_TIERS as Record<string, Record<string, unknown>>)[row.tier] : undefined;
    const rate = plan?.[key];
    if (typeof rate === "number" && rate >= 0 && rate < best) best = rate;
  }
  return best;
}

/** The gigger's commission: none, whatever plan they're on. */
export function giggerCommissionRate(): number {
  return GIGGER_COMMISSION;
}

/** The hirer's service fee from their active plans. */
export function posterFeeRate(activeTiers: readonly TierRow[]): number {
  return lowestRate(activeTiers, "posterFee", DEFAULT_POSTER_FEE);
}

/** Dollars (as stored on gigs and bids) to whole cents, or null when it isn't a usable price. */
export function toCents(dollars: unknown): number | null {
  if (dollars === null || dollars === undefined || dollars === "") return null;
  const value = Number(dollars);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}

/** Fees round to the nearest cent, each on the gig price; the hirer's is at least $3. */
export function quoteGigHire(priceCents: number, posterRate: number, giggerRate: number): GigQuote {
  if (!Number.isInteger(priceCents) || priceCents < MIN_GIG_CENTS || priceCents > MAX_GIG_CENTS) {
    throw new RangeError(`Gig price must be between ${MIN_GIG_CENTS} and ${MAX_GIG_CENTS} cents`);
  }
  if (!(posterRate >= 0 && posterRate < 1) || !(giggerRate >= 0 && giggerRate < 1)) {
    throw new RangeError("Fee rates must be between 0 and 1");
  }
  const posterFeeCents = Math.max(Math.round(priceCents * posterRate), MIN_POSTER_FEE_CENTS);
  const commissionCents = Math.round(priceCents * giggerRate);
  return {
    priceCents,
    posterFeeRate: posterRate,
    posterFeeCents,
    hirerTotalCents: priceCents + posterFeeCents,
    giggerCommissionRate: giggerRate,
    commissionCents,
    giggerPayoutCents: priceCents - commissionCents,
    platformFeeCents: posterFeeCents + commissionCents,
  };
}

/**
 * The gig price agreed when hiring: the applicant's bid if they made one,
 * otherwise the gig's fixed price. Ranges and hourly gigs need a bid.
 */
export function agreedPriceCents(bidAmount: unknown, jobPrice: unknown): number | null {
  return toCents(bidAmount) ?? toCents(jobPrice);
}

export interface EarnedHire {
  agreed_price: number | string | null;
  gigger_commission_rate: number | string | null;
  gigger_payout_cents: number | null;
}

/**
 * What a gigger earned on one finished hire, in dollars: the payout Stripe
 * actually sent, else the commission saved on the hire when they were hired,
 * else nothing (hires from before gig payments took no fee).
 */
export function giggerEarnings(hire: EarnedHire): { gross: number; fee: number; net: number } {
  const grossCents = toCents(hire.agreed_price) ?? 0;
  const savedRate = hire.gigger_commission_rate === null ? NaN : Number(hire.gigger_commission_rate);
  const rate = Number.isFinite(savedRate) ? savedRate : GIGGER_COMMISSION;
  const netCents = hire.gigger_payout_cents ?? grossCents - Math.round(grossCents * rate);
  return { gross: grossCents / 100, fee: (grossCents - netCents) / 100, net: netCents / 100 };
}

/** What a gigger was paid across these finished hires, in dollars. */
export function totalEarned(hires: readonly EarnedHire[]): number {
  return hires.reduce((cents, hire) => cents + Math.round(giggerEarnings(hire).net * 100), 0) / 100;
}

const STATUS_LABELS: Record<GigStatus, string> = {
  awaiting_payment: "Waiting for payment",
  active: "In progress",
  done: "Marked done",
  problem: "Problem reported",
  releasing: "Paying out",
  cancelling: "Refunding",
  completed: "Completed",
  cancelled: "Cancelled",
  payment_released: "Completed",
};

export function gigStatusLabel(status: string): string {
  return STATUS_LABELS[status as GigStatus] ?? "Unknown";
}

export interface GigView {
  status: string;
  confirm_by?: string | null;
  confirmed_at?: string | null;
  completed_at?: string | null;
}

export interface GigActions {
  markDone: boolean;
  confirm: boolean;
  reportProblem: boolean;
  cancel: boolean;
  review: boolean;
}

function msUntil(iso: string | null | undefined, now: Date): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : at - now.getTime();
}

/** Which buttons a side sees. The database checks each step again. */
export function gigActionsFor(role: GigRole, gig: GigView, now: Date = new Date()): GigActions {
  const confirmLeft = msUntil(gig.confirm_by, now);
  const finishedAt = gig.confirmed_at ?? gig.completed_at ?? null;
  const sinceFinished = msUntil(finishedAt, now);
  const reviewOpen = (gig.status === "completed" || gig.status === "payment_released")
    && sinceFinished !== null && -sinceFinished < REVIEW_CLOSE_DAYS * 86_400_000;
  return {
    markDone: role === "gigger" && gig.status === "active",
    confirm: role === "hirer" && (gig.status === "active" || gig.status === "done"),
    reportProblem: role === "hirer" && gig.status === "done" && confirmLeft !== null && confirmLeft > 0,
    cancel: gig.status === "active",
    review: reviewOpen,
  };
}

/** "$12.35" from cents. */
export function formatCents(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

/** A rate as people read it: 0.07 is "7%", 0.035 is "3.5%". */
export function formatRate(rate: number): string {
  return `${Math.round(rate * 1000) / 10}%`;
}

/** "Service fee (10%)", or "Service fee ($3 minimum)" when the minimum was charged. */
export function serviceFeeLabel(priceCents: number, rate: number, feeCents: number): string {
  const byRate = Math.round(priceCents * rate);
  return feeCents > byRate
    ? `Service fee (${formatCents(feeCents)} minimum)`
    : `Service fee (${formatRate(rate)})`;
}

export interface GigStatusCopy {
  label: string;
  detail: string;
  tone: "pending" | "success" | "neutral" | "warning";
  /** Still waiting on Stripe, so the page checks again. */
  waiting: boolean;
}

const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** What the top of the hired gig page says, for each side. */
export function gigStatusCopy(gig: GigView, role: GigRole, otherName: string): GigStatusCopy {
  const by = gig.confirm_by ? shortDate.format(new Date(gig.confirm_by)) : "3 days after it's marked done";
  switch (gig.status as GigStatus) {
    case "awaiting_payment":
      return { label: "Waiting for payment", tone: "pending", waiting: true, detail: role === "hirer"
        ? "Once Stripe confirms your payment, the job starts. This page updates by itself."
        : "The hirer is paying. You'll be told as soon as it goes through." };
    case "active":
      return { label: "In progress", tone: "pending", waiting: false, detail: role === "hirer"
        ? `The payment is in. ${otherName} is paid out when the job is done. Either of you can cancel before then for a full refund.`
        : "The payment is in. Do the job, then tap Mark done. You're paid when the hirer confirms, or 3 days after you mark it." };
    case "done":
      return { label: "Marked done", tone: "pending", waiting: false, detail: role === "hirer"
        ? `${otherName} marked the job done. Confirm to pay them, or report a problem by ${by}. With no answer it's confirmed then.`
        : `The hirer has until ${by} to confirm or report a problem. With no answer, it's confirmed and you're paid.` };
    case "problem":
      return { label: "Problem reported", tone: "warning", waiting: false,
        detail: "The payout is on hold while NexGigs support looks at it. We'll message you both with the outcome." };
    case "releasing":
      return { label: "Paying out", tone: "pending", waiting: true, detail: "The payout is being sent." };
    case "cancelling":
      return { label: "Refunding", tone: "pending", waiting: true, detail: "The refund is being sent." };
    case "completed":
    case "payment_released":
      return { label: "Completed", tone: "success", waiting: false, detail: role === "hirer"
        ? `The job is done and ${otherName} has been paid. Reviews show once you've both left one, or 14 days after the job.`
        : "The job is done and your payout is on its way. Payouts reach your bank on your Stripe payout schedule." };
    case "cancelled":
      return { label: "Cancelled", tone: "neutral", waiting: false, detail: role === "hirer"
        ? "This hire was cancelled. Anything you paid is refunded in full, and usually shows in 5 to 10 days."
        : "This hire was cancelled, and the hirer was refunded." };
    default:
      return { label: "Unknown", tone: "neutral", waiting: false, detail: "Contact support if this looks wrong." };
  }
}

/**
 * The first hire, pay and review actions (hold the card, capture on
 * complete). Superseded by the gig payment loop; they stay in the code for
 * reference but refuse to run, since a server action can be called directly.
 */
export function legacyGigStepClosed(): { error: string } | null {
  return { error: "Hiring and paying for gigs now happens with the Hire button on your gig's applicants page." };
}

/**
 * True only when Stripe answered and said no, so nothing was created. A
 * timeout, a dropped connection or a Stripe outage might have moved the
 * money, so callers keep the payout or refund claimed and wait for an admin.
 */
export function stripeRefusedOutright(error: unknown): boolean {
  const type = (error as { type?: unknown } | null)?.type;
  return type === "StripeInvalidRequestError" || type === "StripeCardError" || type === "StripePermissionError";
}
