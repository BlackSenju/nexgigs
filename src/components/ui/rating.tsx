import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

interface RatingProps {
  /** Average out of 5, from real reviews. */
  average: number | null | undefined;
  /** How many reviews the average comes from. */
  count: number | null | undefined;
  className?: string;
}

/**
 * A star average with its review count. Renders nothing until there is at
 * least one real review: no placeholder stars, no "5.0" for new sellers.
 */
export function Rating({ average, count, className }: RatingProps) {
  const total = Number(count ?? 0);
  const value = Number(average ?? 0);
  if (!Number.isFinite(total) || total < 1 || !Number.isFinite(value) || value <= 0) return null;

  const shown = Math.min(5, value).toFixed(1);
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium text-fg-muted", className)}>
      <Star aria-hidden="true" className="h-3.5 w-3.5 fill-current text-foreground" />
      <span className="text-foreground">{shown}</span>
      <span aria-hidden="true">({total})</span>
      <span className="sr-only">
        out of 5, from {total} {total === 1 ? "review" : "reviews"}
      </span>
    </span>
  );
}
