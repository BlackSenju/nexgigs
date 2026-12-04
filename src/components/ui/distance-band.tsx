import { MapPin } from "lucide-react";
import { distanceBand } from "@/lib/distance-band";
import { cn } from "@/lib/utils";

interface DistanceBandProps {
  /** Miles between the visitor and the listing's public city, if known. */
  miles?: number | null;
  /** A band already worked out on the server, used instead of `miles`. */
  band?: string | null;
  /** A public place name to show alongside, e.g. the seller's city. */
  place?: string | null;
  className?: string;
}

/**
 * Where something is, as a city and a distance band ("Bay View · 1–3 mi").
 * Shows only what is known; with neither a place nor a distance it renders
 * nothing.
 */
export function DistanceBand({ miles, band, place, className }: DistanceBandProps) {
  const parts = [place?.trim() || null, band ?? distanceBand(miles)].filter(Boolean);
  if (parts.length === 0) return null;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1 text-xs text-fg-muted", className)}>
      <MapPin aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{parts.join(" · ")}</span>
    </span>
  );
}
