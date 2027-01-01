// Rate limits for the actions that cost money or can be abused: sign-up,
// sign-in, checkout, subscribing and payout setup.
//
// Counts live in Postgres (nexgigs_rate_limit_hit) so the limit holds across
// serverless instances. If the database can't be reached the check falls back
// to this instance's memory: weaker, but a database blip never locks people
// out and never removes the limit entirely.
//
// Keys are hashed before they leave the process, so the table never holds an
// email address, IP address or user ID.

import { createHash } from "node:crypto";
import { createRateLimiter } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

export interface LimitRule {
  /** Hits allowed per window. */
  max: number;
  windowSeconds: number;
}

/**
 * The allowances. Generous enough that a person never meets them by accident:
 * retrying a failed card a few times is normal, forty checkouts in ten
 * minutes is not.
 */
export const LIMITS = {
  /** A burst of messages in one thread should only ring once. */
  messageAlertPerThread: { max: 1, windowSeconds: 30 },
  pushTestPerUser: { max: 3, windowSeconds: 60 },
  /** New accounts from one network address. */
  signupPerIp: { max: 10, windowSeconds: 60 * 60 },
  /** Sign-up attempts for one email address. */
  signupPerEmail: { max: 5, windowSeconds: 15 * 60 },
  /**
   * Sign-in attempts for one email from one network address. This is the
   * tight limit; tying it to the address means someone else guessing at an
   * account can't use up its owner's attempts.
   */
  loginPerEmailAndIp: { max: 5, windowSeconds: 15 * 60 },
  /** Backstop for guessing at one email from many addresses. Deliberately loose. */
  loginPerEmail: { max: 30, windowSeconds: 15 * 60 },
  /** Sign-in attempts from one network address, across all emails. */
  loginPerIp: { max: 30, windowSeconds: 15 * 60 },
  /** Password reset emails for one address. Low, so nobody can flood someone's inbox. */
  passwordResetPerEmail: { max: 3, windowSeconds: 15 * 60 },
  /** Password reset requests from one network address, across all emails. */
  passwordResetPerIp: { max: 10, windowSeconds: 60 * 60 },
  /** Confirmation links sent again to one address. Low, so nobody can flood someone's inbox. */
  confirmEmailPerEmail: { max: 3, windowSeconds: 15 * 60 },
  /** Confirmation links asked for from one network address, across all emails. */
  confirmEmailPerIp: { max: 10, windowSeconds: 60 * 60 },
  /**
   * Founding 100 sign-ups from one network address. Higher than sign-in on
   * purpose: at a market or a meetup, many people share one Wi-Fi.
   */
  founderSignupPerIp: { max: 20, windowSeconds: 15 * 60 },
  /**
   * "Get featured" requests from one network address (/feature). Same idea as
   * founder sign-ups: a market or a shared shop Wi-Fi can send a few.
   */
  featureRequestPerIp: { max: 10, windowSeconds: 15 * 60 },
  /** Founder plan picks and switches by one account. Only two can ever change anything. */
  founderPlanPerUser: { max: 10, windowSeconds: 10 * 60 },
  /** Shop checkouts started by one account. */
  checkoutPerUser: { max: 20, windowSeconds: 10 * 60 },
  /** Shop checkouts started from one network address. */
  checkoutPerIp: { max: 40, windowSeconds: 10 * 60 },
  /** Plan checkouts started by one account. */
  subscribePerUser: { max: 6, windowSeconds: 10 * 60 },
  /** Billing pages opened, and plan checks with Stripe on the way back, by one account. */
  billingPortalPerUser: { max: 20, windowSeconds: 10 * 60 },
  /** Payout onboarding links requested by one account. */
  connectPerUser: { max: 10, windowSeconds: 10 * 60 },
  /** Refunds and cancellations asked for by one seller. Each one moves money. */
  refundPerUser: { max: 10, windowSeconds: 10 * 60 },
  /** Orders one seller marks fulfilled. Generous: a busy day is fine. */
  fulfillPerUser: { max: 120, windowSeconds: 10 * 60 },
  /** Edits to posted gigs by one account. Each one can notify everyone who applied. */
  gigEditPerUser: { max: 10, windowSeconds: 10 * 60 },
  /** New conversations opened by one account. Opening one you already have counts too. */
  conversationStartPerUser: { max: 30, windowSeconds: 10 * 60 },
  /** Reports filed by one account. Each one emails NexGigs. */
  reportPerUser: { max: 10, windowSeconds: 60 * 60 },
  /** Blocks and unblocks by one account. */
  blockPerUser: { max: 30, windowSeconds: 10 * 60 },
  /** Reviews written or changed by one account. */
  reviewPerUser: { max: 20, windowSeconds: 10 * 60 },
  /** Testimonials written or changed by one account. Each one emails NexGigs. */
  testimonialPerUser: { max: 5, windowSeconds: 60 * 60 },
  /** Support tickets from one account. Each one emails NexGigs. */
  supportTicketPerUser: { max: 5, windowSeconds: 60 * 60 },
  /** Instant-match lookups by one account. Each one compares member locations. */
  instantMatchPerUser: { max: 12, windowSeconds: 10 * 60 },
  /** AI requests by one account. Each one costs money, and a failed one doesn't use up the daily allowance. */
  aiPerUser: { max: 30, windowSeconds: 10 * 60 },
  /** Closing or reopening a shop, and asking to delete or keep an account. Each one can email the member. */
  accountPerUser: { max: 10, windowSeconds: 10 * 60 },
  /** Deletion changes an admin makes for members: start, cancel, retry. Each one can email a member. */
  adminDeletionPerUser: { max: 30, windowSeconds: 10 * 60 },
} as const satisfies Record<string, LimitRule>;

export type LimitName = keyof typeof LIMITS;

/** A stable, opaque key for one limit and one identifier. */
export function limitKey(name: string, identifier: string): string {
  return createHash("sha256").update(`${name}:${identifier.trim().toLowerCase()}`).digest("hex");
}

/**
 * The caller's network address as the platform reports it. On Vercel the
 * first x-forwarded-for entry is set by the edge, not by the client.
 */
export function clientAddress(headers: { get(name: string): string | null }): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}

const memory = new Map<LimitName, (key: string) => boolean>();
function allowInMemory(name: LimitName, key: string): boolean {
  let limiter = memory.get(name);
  if (!limiter) {
    const rule = LIMITS[name];
    limiter = createRateLimiter({ windowMs: rule.windowSeconds * 1000, max: rule.max });
    memory.set(name, limiter);
  }
  return limiter(key);
}

/**
 * Counts one hit and reports whether it is within the allowance.
 * An empty or unknown identifier is not limited: one shared bucket for
 * everyone we can't identify would lock out strangers together.
 */
export async function withinLimit(name: LimitName, identifier: string | null | undefined): Promise<boolean> {
  const id = identifier?.trim();
  if (!id || id === "unknown") return true;

  const rule = LIMITS[name];
  const key = limitKey(name, id);
  try {
    const { data, error } = await createAdminClient().rpc("nexgigs_rate_limit_hit", {
      p_key: key,
      p_window_seconds: rule.windowSeconds,
      p_max: rule.max,
    });
    if (!error && typeof data === "boolean") return data;
    if (error) console.error(`[rate-limit.${name}] database check failed code=${error.code ?? "unknown"}`);
  } catch (error) {
    console.error(`[rate-limit.${name}] database unavailable`, error instanceof Error ? error.name : "Unknown error");
  }
  return allowInMemory(name, key);
}

/** True only when every listed check is within its allowance. All are counted. */
export async function withinLimits(checks: [LimitName, string | null | undefined][]): Promise<boolean> {
  const results = await Promise.all(checks.map(([name, identifier]) => withinLimit(name, identifier)));
  return results.every(Boolean);
}
