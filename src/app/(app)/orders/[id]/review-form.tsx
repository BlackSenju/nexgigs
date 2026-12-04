"use client";

// The buyer's review of a fulfilled order: 1 to 5 stars and an optional
// comment. Shows the saved review with an Edit button once there is one.
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { submitOrderReview } from "@/lib/actions/shop-orders";
import { REVIEW_COMMENT_MAX } from "@/lib/shop-reviews";
import { cn } from "@/lib/utils";

interface Props {
  orderId: string;
  sellerName: string;
  existing: { rating: number; comment: string | null } | null;
  /** False once the 90-day window has closed: the saved review stays, read-only. */
  canEdit: boolean;
}

const WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

export function Stars({ rating, className }: { rating: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} aria-hidden="true"
          className={cn("h-4 w-4", n <= rating ? "fill-current text-foreground" : "text-line-strong")} />
      ))}
    </span>
  );
}

export function ReviewForm({ orderId, sellerName, existing, canEdit }: Props) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [editing, setEditing] = useState(!existing && canEdit);
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [comment, setComment] = useState(existing?.comment ?? "");
  const [feedback, setFeedback] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  if (!existing && !canEdit) return null;

  function save() {
    if (rating < 1) { setFeedback({ tone: "danger", text: "Pick from 1 to 5 stars." }); return; }
    setFeedback(null);
    startTransition(async () => {
      const result = await submitOrderReview({ orderId, rating, comment });
      if (result.ok) {
        setEditing(false);
        setFeedback({ tone: "success", text: result.message ?? "Saved." });
        router.refresh();
      } else {
        setFeedback({ tone: "danger", text: result.error });
      }
    });
  }

  return (
    <section aria-labelledby="order-review" className="space-y-3 rounded-card border border-line bg-card p-4 shadow-card sm:p-5">
      <h2 id="order-review" className="scroll-mt-24 text-sm font-semibold">
        {existing ? "Your review" : `How was your order from ${sellerName}?`}
      </h2>

      {!editing && existing ? (
        <div className="space-y-2">
          <Stars rating={existing.rating} />
          {existing.comment && <p className="break-words text-sm leading-6 text-fg-muted">{existing.comment}</p>}
          {canEdit && (
            <Button variant="outline" size="sm" onClick={() => { setEditing(true); setFeedback(null); }}>Edit review</Button>
          )}
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); save(); }}>
          <fieldset>
            <legend className="mb-1.5 text-sm text-fg-muted">Your rating</legend>
            <div className="flex items-center gap-1" role="radiogroup">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} ${n === 1 ? "star" : "stars"}: ${WORDS[n]}`}
                  onClick={() => setRating(n)}
                  className="rounded-full p-1.5 hover:bg-surface-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-foreground"
                >
                  <Star aria-hidden="true"
                    className={cn("h-6 w-6", n <= rating ? "fill-current text-foreground" : "text-line-strong")} />
                </button>
              ))}
              {rating > 0 && <span className="ml-2 text-sm text-fg-muted">{WORDS[rating]}</span>}
            </div>
          </fieldset>
          <Textarea
            label="Tell other buyers about it (optional)"
            rows={3}
            maxLength={REVIEW_COMMENT_MAX}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            hint="Shown on the listing and the seller's shop with your first name."
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy} disabled={busy}>{existing ? "Save changes" : "Post review"}</Button>
            {existing && (
              <Button type="button" variant="ghost" disabled={busy}
                onClick={() => { setEditing(false); setRating(existing.rating); setComment(existing.comment ?? ""); }}>
                Keep it as it is
              </Button>
            )}
          </div>
        </form>
      )}

      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
    </section>
  );
}
