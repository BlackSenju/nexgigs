import Link from "next/link";
import { ImageOff } from "lucide-react";
import { DistanceBand } from "@/components/ui/distance-band";
import { Price } from "@/components/ui/price";
import { Rating } from "@/components/ui/rating";
import { cn } from "@/lib/utils";
import { BusinessBadge } from "@/components/ui/business-badge";
import { FounderBadge } from "@/components/ui/founder-badge";
import { LevelBadge } from "@/components/ui/level-badge";

/** Everything a listing card can show. Only `id`, `title` and `price` are required. */
export interface ListingCardData {
  id: string;
  title: string;
  /** Dollars. */
  price: number;
  /** "/mo" and the like, for recurring listings. */
  priceSuffix?: string;
  imageUrl?: string | null;
  /** "Product", "Service"... shown on the photo. */
  typeLabel?: string | null;
  /** One honest line on how a buyer gets it, e.g. "Pickup or delivery". */
  fulfillment?: string | null;
  /** The seller's public city. */
  place?: string | null;
  /** Miles to that city's centre, if the visitor chose a location. */
  distanceMiles?: number | null;
  sellerName?: string | null;
  /** For the Founding member badge next to the name. */
  sellerId?: string | null;
  /** The seller's other listings. */
  sellerHref?: string | null;
  /** Completed sales of this listing; nothing is shown for 0. */
  soldCount?: number | null;
  /** From real reviews of the seller; omitted when there are none. */
  rating?: { average: number; count: number } | null;
}

interface ListingCardProps {
  listing: ListingCardData;
  /** Opens the listing in the top window; used inside the storefront preview frame. */
  target?: "_top";
  /** The heading level that fits where the grid sits on the page. */
  headingLevel?: "h2" | "h3";
  className?: string;
}

/**
 * The one card for anything sold on NexGigs: shop feed, storefront catalog,
 * saved items, home rows. Photo first, then title, price, and where it is.
 * The whole card is a single link.
 */
export function ListingCard({ listing, target, headingLevel: Heading = "h2", className }: ListingCardProps) {
  const {
    id, title, price, priceSuffix, imageUrl, typeLabel, fulfillment, place, distanceMiles,
    sellerName, sellerId, sellerHref, soldCount, rating,
  } = listing;
  const hasRating = Boolean(rating && rating.count > 0);
  const sold = Number(soldCount ?? 0);

  return (
    <article className={cn("group relative flex flex-col overflow-hidden rounded-card border border-line bg-card shadow-card transition-colors hover:border-line-strong", className)}>
      <div className="relative aspect-[4/3] overflow-hidden bg-surface-raised">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="grid h-full w-full place-items-center text-fg-subtle">
            <div className="flex flex-col items-center gap-1.5">
              <ImageOff aria-hidden="true" className="h-6 w-6" />
              <span className="text-xs">No photo yet</span>
            </div>
          </div>
        )}
        {typeLabel && (
          <span className="absolute left-2 top-2 rounded-full bg-background/80 px-2.5 py-0.5 text-xs font-medium text-foreground backdrop-blur">
            {typeLabel}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-3 sm:p-4">
        <Heading className="line-clamp-2 text-sm font-medium leading-snug text-foreground sm:text-base">
          {/* The link's hit area is stretched over the whole card. */}
          <Link
            href={`/shop/${id}`}
            target={target}
            className="rounded-card after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-card focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-focus"
          >
            {title}
          </Link>
        </Heading>

        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <Price amount={price} suffix={priceSuffix} />
          {hasRating
            ? <Rating average={rating?.average} count={rating?.count} />
            : sold > 0 && <span className="text-xs text-fg-subtle">{sold} sold</span>}
        </div>

        <div className="mt-auto space-y-1 pt-1">
          {fulfillment && <p className="truncate text-xs text-fg-muted">{fulfillment}</p>}
          <DistanceBand miles={distanceMiles} place={place} />
          {sellerName && (
            <p className="text-xs text-fg-subtle">
              by{" "}
              {sellerHref ? (
                // Sits above the card's stretched link so it can be clicked on its own.
                <Link href={sellerHref} target={target} className="relative z-10 rounded underline-offset-2 hover:text-foreground hover:underline">
                  {sellerName}
                </Link>
              ) : sellerName}
              <BusinessBadge userId={sellerId} className="ml-1" />
              <FounderBadge userId={sellerId} className="ml-1" />
              <LevelBadge userId={sellerId} className="ml-1" />
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

/** The grid every listing card sits in: two across on phones, up to four on desktop. */
export function ListingGrid({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4", className)}>
      {children}
    </div>
  );
}
