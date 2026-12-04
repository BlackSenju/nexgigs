// Rules for buyer reviews of shop orders. The database enforces them
// (20261208000000_shop_order_messages_reviews.sql); these copies decide what
// the pages show, so they must match it.

export const REVIEW_COMMENT_MAX = 1000;
/** Days after fulfilment the buyer can still review, or change a review. */
export const REVIEW_WINDOW_DAYS = 90;

export interface PublicReview {
  rating: number;
  comment: string | null;
  created_at: string;
  first_name: string | null;
  last_initial: string | null;
}

export interface ReviewSummary {
  count: number;
  /** One decimal place, or null with no reviews. */
  average: number | null;
  reviews: PublicReview[];
}

const EMPTY: ReviewSummary = { count: 0, average: null, reviews: [] };

/** nexgigs_shop_reviews() output, checked, with anything malformed dropped. */
export function toReviewSummary(raw: unknown): ReviewSummary {
  if (!raw || typeof raw !== "object") return EMPTY;
  const value = raw as Record<string, unknown>;
  const count = Number(value.count);
  if (!Number.isInteger(count) || count < 1) return EMPTY;
  const average = Number(value.average);
  const reviews = (Array.isArray(value.reviews) ? value.reviews : [])
    .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object")
    .map((r) => ({
      rating: Number(r.rating),
      comment: typeof r.comment === "string" && r.comment.trim() ? r.comment : null,
      created_at: String(r.created_at ?? ""),
      first_name: typeof r.first_name === "string" ? r.first_name : null,
      last_initial: typeof r.last_initial === "string" ? r.last_initial : null,
    }))
    .filter((r) => Number.isInteger(r.rating) && r.rating >= 1 && r.rating <= 5);
  return { count, average: Number.isFinite(average) && average > 0 ? average : null, reviews };
}

/** "Bea B." or "A buyer", never more than the first name and initial. */
export function reviewerName(review: Pick<PublicReview, "first_name" | "last_initial">): string {
  if (!review.first_name) return "A buyer";
  return review.last_initial ? `${review.first_name} ${review.last_initial}.` : review.first_name;
}

/**
 * Whether the buyer can still write or change a review of this order:
 * fulfilled, still paid for (not fully refunded, no open or lost dispute),
 * and within the window.
 */
export function reviewWindowOpen(
  order: { fulfillment_status: string; fulfilled_at: string | null; payment_status: string; dispute_status: string },
  now: Date = new Date(),
): boolean {
  if (order.fulfillment_status !== "fulfilled" || !order.fulfilled_at) return false;
  if (!["paid", "partially_refunded"].includes(order.payment_status)) return false;
  if (order.dispute_status === "open" || order.dispute_status === "lost") return false;
  const fulfilled = Date.parse(order.fulfilled_at);
  if (Number.isNaN(fulfilled)) return false;
  return now.getTime() - fulfilled <= REVIEW_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}
