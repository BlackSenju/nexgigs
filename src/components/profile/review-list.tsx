import { Star } from "lucide-react";

export type ProfileReview = { id: string; reviewer: string; score: number; text: string };

/** One row from `nexgigs_ratings`, with its rater, as the list shows it. */
export function toProfileReview(row: Record<string, unknown>): ProfileReview {
  const rater = row.rater as { first_name?: string | null; last_initial?: string | null } | null;
  const score = Number(row.overall_score);
  return {
    id: String(row.id),
    reviewer: rater?.first_name ? `${rater.first_name} ${rater.last_initial ?? ""}.` : "Anonymous",
    score: Number.isFinite(score) ? Math.max(0, Math.min(5, Math.round(score))) : 0,
    text: typeof row.review_text === "string" ? row.review_text : "",
  };
}

/** The stars one reviewer gave, with the score in words for screen readers. */
function ReviewStars({ score }: { score: number }) {
  if (score === 0) return null;
  return (
    <span role="img" aria-label={`${score} out of 5`} className="inline-flex items-center gap-0.5 text-foreground">
      {Array.from({ length: score }, (_, i) => (
        <Star key={i} aria-hidden="true" className="h-3.5 w-3.5 fill-current" />
      ))}
    </span>
  );
}

/** What people a member worked with wrote about them. */
export function ReviewList({ reviews }: { reviews: readonly ProfileReview[] }) {
  return (
    <ul className="space-y-3">
      {reviews.map((review) => (
        <li key={review.id} className="rounded-card border border-line bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-foreground">{review.reviewer}</span>
            <ReviewStars score={review.score} />
          </div>
          {review.text && <p className="mt-2 text-sm leading-6 text-fg-muted">{review.text}</p>}
        </li>
      ))}
    </ul>
  );
}
