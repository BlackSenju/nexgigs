import { type HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/**
 * A placeholder block in the shape of the content that is loading. Purely
 * visual: wrap a group of them in `<SkeletonGroup>` so screen readers hear
 * one "Loading" instead of nothing.
 */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative overflow-hidden rounded-control bg-surface-raised",
        "before:absolute before:inset-0 before:-translate-x-full before:animate-shimmer before:bg-gradient-to-r before:from-transparent before:via-foreground/[0.06] before:to-transparent",
        className,
      )}
      {...props}
    />
  );
}

export function SkeletonGroup({
  label = "Loading",
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { label?: string }) {
  return (
    <div role="status" aria-busy="true" className={className} {...props}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** Same footprint as a listing card, so the grid doesn't jump when it loads. */
export function ListingCardSkeleton() {
  return (
    <div aria-hidden="true" className="overflow-hidden rounded-card border border-line bg-card">
      <Skeleton className="aspect-[4/3] rounded-none" />
      <div className="space-y-2.5 p-4">
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    </div>
  );
}

export function ListingGridSkeleton({ count = 6, className }: { count?: number; className?: string }) {
  return (
    <SkeletonGroup
      label="Loading listings"
      className={cn("grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4", className)}
    >
      {Array.from({ length: count }, (_, i) => <ListingCardSkeleton key={i} />)}
    </SkeletonGroup>
  );
}

/** Same footprint as a gig card row. */
export function GigCardSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-3 rounded-card border border-line bg-card p-4">
      <div className="flex items-center justify-between">
        <Skeleton className="h-5 w-28 rounded-full" />
        <Skeleton className="h-3 w-12" />
      </div>
      <Skeleton className="h-5 w-3/4" />
      <Skeleton className="h-4 w-full" />
      <div className="flex items-center justify-between pt-1">
        <Skeleton className="h-6 w-20" />
        <Skeleton className="h-4 w-32" />
      </div>
    </div>
  );
}

export function GigListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <SkeletonGroup label="Loading gigs" className="space-y-3">
      {Array.from({ length: count }, (_, i) => <GigCardSkeleton key={i} />)}
    </SkeletonGroup>
  );
}
