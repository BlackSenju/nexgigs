"use client";

// Buyer reviews of shop orders for one listing or one seller. Reads them
// through nexgigs_shop_reviews(), which returns first names and ratings
// only, so it works for signed-out visitors too. Shows nothing until
// there is at least one review.
import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { Rating } from "@/components/ui/rating";
import { createClient } from "@/lib/supabase/client";
import { reviewerName, toReviewSummary, type ReviewSummary } from "@/lib/shop-reviews";
import { cn } from "@/lib/utils";

type Props = ({ itemId: string; sellerId?: never } | { sellerId: string; itemId?: never }) & {
  /** Newest reviews to list under the average. */
  limit?: number;
  className?: string;
};

const dateFormatter = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });

export function ShopReviews({ itemId, sellerId, limit = 5, className }: Props) {
  const [summary, setSummary] = useState<ReviewSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    supabase.rpc("nexgigs_shop_reviews", {
      p_item_id: itemId ?? null, p_seller_id: sellerId ?? null, p_limit: limit,
    }).then(({ data, error }) => {
      if (cancelled) return;
      // Reviews are extra on these pages: without them the page still works.
      if (error) console.error("Shop reviews could not be loaded", error.code);
      setSummary(toReviewSummary(error ? null : data));
    });
    return () => { cancelled = true; };
  }, [itemId, sellerId, limit]);

  if (!summary || summary.count === 0) return null;

  return (
    <section aria-labelledby={`reviews-${itemId ?? sellerId}`} className={className}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id={`reviews-${itemId ?? sellerId}`} className="section-title">Reviews</h2>
        <Rating average={summary.average} count={summary.count} className="text-sm" />
      </div>
      <ul className="mt-3 divide-y divide-line rounded-card border border-line bg-card">
        {summary.reviews.map((review, index) => (
          <li key={`${review.created_at}-${index}`} className="space-y-1.5 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-0.5" aria-label={`${review.rating} out of 5 stars`}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} aria-hidden="true"
                    className={cn("h-3.5 w-3.5", n <= review.rating ? "fill-current text-foreground" : "text-line-strong")} />
                ))}
              </span>
              <span className="text-xs text-fg-muted">
                {reviewerName(review)}
                {review.created_at && !Number.isNaN(Date.parse(review.created_at))
                  && <> · {dateFormatter.format(new Date(review.created_at))}</>}
              </span>
            </div>
            {review.comment && <p className="break-words leading-6 text-fg-muted">{review.comment}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
