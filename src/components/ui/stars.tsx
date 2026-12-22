"use client";

import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

const WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

/** A 1 to 5 star score, read-only. */
export function Stars({ rating, className }: { rating: number; className?: string }) {
  return (
    <span role="img" className={cn("inline-flex items-center gap-0.5", className)} aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} aria-hidden="true"
          className={cn("h-4 w-4", n <= rating ? "fill-current text-foreground" : "text-line-strong")} />
      ))}
    </span>
  );
}

/** Five star buttons. `value` is 0 until one is picked. */
export function StarPicker({ value, onChange, legend = "Your rating" }: {
  value: number;
  onChange: (rating: number) => void;
  legend?: string;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm text-fg-muted">{legend}</legend>
      <div className="flex items-center gap-1" role="radiogroup" aria-label={legend}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} ${n === 1 ? "star" : "stars"}: ${WORDS[n]}`}
            onClick={() => onChange(n)}
            className="rounded-full p-1.5 hover:bg-surface-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-foreground"
          >
            <Star aria-hidden="true"
              className={cn("h-6 w-6", n <= value ? "fill-current text-foreground" : "text-line-strong")} />
          </button>
        ))}
        {value > 0 && <span className="ml-2 text-sm text-fg-muted">{WORDS[value]}</span>}
      </div>
    </fieldset>
  );
}
