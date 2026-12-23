import Link from "next/link";
import { Clock, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DistanceBand } from "@/components/ui/distance-band";
import { Rating } from "@/components/ui/rating";
import { formatDollars } from "@/components/ui/price";
import { tidyPlace } from "@/lib/shop-card";
import { cn, timeAgo } from "@/lib/utils";
import { BusinessBadge } from "@/components/ui/business-badge";
import { FounderBadge } from "@/components/ui/founder-badge";
import { LevelBadge } from "@/components/ui/level-badge";

/** What a gig card shows. Carries no coordinates and no exact distance, only a band. */
export interface GigCardData {
  id: string;
  title: string;
  category: string;
  description?: string | null;
  city?: string | null;
  neighborhood?: string | null;
  price?: number | null;
  priceMin?: number | null;
  priceMax?: number | null;
  hourlyRate?: number | null;
  durationType?: string | null;
  isUrgent?: boolean | null;
  isRemote?: boolean | null;
  posterName?: string | null;
  /** For the Business and Founding member badges next to the name. */
  posterId?: string | null;
  /** From real reviews of the poster; omitted when there are none. */
  posterRating?: { average: number; count: number } | null;
  /** When it was posted; nothing is shown if that isn't on record. */
  createdAt: string | null;
  applicationsCount?: number | null;
  /** A distance band ("1–3 mi") worked out on the server, if the visitor shared a location. */
  distanceBand?: string | null;
}

/** "$25/hr", "$120", "$50–$80", or "Open to offers" when the poster set no price. */
export function gigPayLabel(gig: Pick<GigCardData, "price" | "priceMin" | "priceMax" | "hourlyRate">): string {
  if (gig.hourlyRate) return `${formatDollars(gig.hourlyRate)}/hr`;
  if (gig.price) return formatDollars(gig.price);
  if (gig.priceMin && gig.priceMax) return `${formatDollars(gig.priceMin)}–${formatDollars(gig.priceMax)}`;
  return "Open to offers";
}

interface GigCardProps {
  gig: GigCardData;
  headingLevel?: "h2" | "h3";
  className?: string;
}

/**
 * The card for paid work. Gigs have no photo, so pay leads: it is the first
 * thing someone looking for work wants to know. The whole card is one link.
 */
export function GigCard({ gig, headingLevel: Heading = "h2", className }: GigCardProps) {
  const place = [gig.neighborhood, tidyPlace(gig.city)].filter(Boolean).join(", ") || null;
  // Stored as the words the post form offers: "One-time", "Project", "Recurring", "Ongoing".
  const duration = gig.durationType?.trim() || null;
  const applicants = Number(gig.applicationsCount ?? 0);

  return (
    <article className={cn("group relative flex flex-col gap-3 rounded-card border border-line bg-card p-4 shadow-card transition-colors hover:border-line-strong", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{gig.category}</Badge>
        {gig.isUrgent && <Badge tone="accent"><Zap aria-hidden="true" className="h-3 w-3" /> Needed soon</Badge>}
        {gig.isRemote && <Badge>Remote OK</Badge>}
        {gig.createdAt && <span className="ml-auto text-xs text-fg-subtle">{timeAgo(gig.createdAt)}</span>}
      </div>

      <div>
        <Heading className="text-base font-semibold leading-snug text-foreground">
          <Link
            href={`/jobs/${gig.id}`}
            className="rounded-card after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-card focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-focus"
          >
            {gig.title}
          </Link>
        </Heading>
        {gig.description && <p className="mt-1 line-clamp-2 text-sm leading-6 text-fg-muted">{gig.description}</p>}
      </div>

      <div className="mt-auto flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <p className="text-xl font-bold tabular-nums tracking-tight text-foreground">{gigPayLabel(gig)}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <DistanceBand band={gig.distanceBand} place={place} />
            {duration && (
              <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
                <Clock aria-hidden="true" className="h-3.5 w-3.5" /> {duration}
              </span>
            )}
          </div>
        </div>
        <div className="ml-auto text-right text-xs text-fg-subtle">
          {gig.posterName && (
            <p className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
              <span>Posted by {gig.posterName}</span>
              <BusinessBadge userId={gig.posterId} />
              <FounderBadge userId={gig.posterId} />
              <LevelBadge userId={gig.posterId} />
              <Rating average={gig.posterRating?.average} count={gig.posterRating?.count} />
            </p>
          )}
          <p className="mt-0.5">
            {applicants === 0 ? "No applicants yet" : `${applicants} ${applicants === 1 ? "applicant" : "applicants"}`}
          </p>
        </div>
      </div>
    </article>
  );
}
