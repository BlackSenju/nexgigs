"use client";

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bookmark, BriefcaseBusiness, List, Loader2, LocateFixed, Map as MapIcon, Plus, Search, SearchX } from "lucide-react";
import { GigCard, gigPayLabel } from "@/components/jobs/gig-card";
import { JobFilters } from "@/components/jobs/job-filters";
import type { MapGig } from "@/components/jobs/job-map";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { GigListSkeleton, Skeleton } from "@/components/ui/skeleton";
import { searchGigs, type GigFeedItem } from "@/lib/actions/gig-feed";
import { HOME_CITY, SERVICE_CATEGORIES } from "@/lib/constants";
import { tidyPlace } from "@/lib/shop-card";
import { cn } from "@/lib/utils";

const JobMap = lazy(() => import("@/components/jobs/job-map").then((mod) => ({ default: mod.JobMap })));

type Coords = { latitude: number; longitude: number };
const isCategory = (value: string) => SERVICE_CATEGORIES.some(({ name }) => name === value);

export default function GigFeedPage() {
  return (
    <Suspense fallback={<PageContainer><GigListSkeleton /></PageContainer>}>
      <GigFeed />
    </Suspense>
  );
}

function GigFeed() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // The URL holds the filters, so Back/Forward and shared links work. The
  // visitor's coordinates never go in the URL: `sort=near` only marks that
  // this tab is sorting by the location it holds in memory.
  const q = params.get("q") ?? "";
  const categoryParam = params.get("category") ?? "";
  const category = isCategory(categoryParam) ? categoryParam : "All";
  const wantsNear = params.get("sort") === "near";
  const view: "list" | "map" = params.get("view") === "map" ? "map" : "list";

  const [coords, setCoords] = useState<Coords | null>(null);
  const [searchText, setSearchText] = useState(q);
  const [gigs, setGigs] = useState<GigFeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const requestId = useRef(0);
  // Bumped by "Try again" so the search below runs again with the same filters.
  const [attempt, setAttempt] = useState(0);

  const nearest = wantsNear && coords !== null;
  useEffect(() => setSearchText(q), [q]);

  const updateParams = useCallback((changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [params, pathname, router]);

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    searchGigs({
      search: q || undefined,
      category: category === "All" ? undefined : category,
      coords: nearest && coords ? coords : undefined,
      nearest,
    }).then((result) => {
      if (id !== requestId.current) return; // a newer search started
      setGigs(result.items);
      setError(result.error ?? null);
      setLoading(false);
    }, () => {
      if (id !== requestId.current) return;
      setGigs([]);
      setError("We couldn't load gigs. Try again.");
      setLoading(false);
    });
  }, [q, category, nearest, coords, attempt]);

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    updateParams({ q: searchText.trim() || null });
  }

  function toggleNear() {
    setLocationNote(null);
    if (wantsNear) {
      updateParams({ sort: null });
      return;
    }
    if (coords) {
      updateParams({ sort: "near" });
      return;
    }
    if (!("geolocation" in navigator)) {
      setLocationNote("Location isn't available on this device. You can still browse every gig.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        updateParams({ sort: "near" });
        setLocating(false);
      },
      () => {
        setLocationNote("We couldn't get your location. You can still browse every gig.");
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 },
    );
  }

  const mapGigs = useMemo<MapGig[]>(() => gigs.flatMap((gig) => (gig.area ? [{
    id: gig.id,
    title: gig.title,
    category: gig.category,
    place: [gig.neighborhood, tidyPlace(gig.city)].filter(Boolean).join(", ") || null,
    pay: gigPayLabel(gig),
    urgent: gig.isUrgent,
    area: gig.area,
  }] : [])), [gigs]);
  const openGig = useCallback((id: string) => router.push(`/jobs/${id}`), [router]);

  const filtered = Boolean(q || category !== "All");
  const lostLocation = wantsNear && !coords && !locating;

  return (
    <PageContainer>
      <PageHeader
        title="Browse gigs"
        description="Paid work posted by people and businesses near you."
        actions={(
          <>
            <ButtonLink href="/saved" variant="outline"><Bookmark aria-hidden="true" className="h-4 w-4" /> Saved</ButtonLink>
            <ButtonLink href="/jobs/post" variant="outline"><Plus aria-hidden="true" className="h-4 w-4" /> Post a gig</ButtonLink>
          </>
        )}
      />

      <form
        role="search"
        onSubmit={submitSearch}
        className="mb-4 flex flex-col gap-2 rounded-card border border-line bg-card p-2 shadow-card sm:flex-row sm:items-center"
      >
        <label className="relative flex-1">
          <span className="sr-only">What kind of work?</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-subtle" />
          <input
            type="search"
            placeholder="Lawn care, moving help, photography…"
            value={searchText}
            maxLength={100}
            onChange={(e) => setSearchText(e.target.value)}
            className="min-h-12 w-full rounded-control bg-transparent pl-11 pr-3 text-base text-foreground placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-hover"
          />
        </label>
        <Button type="submit" size="lg" className="sm:px-7">Search</Button>
      </form>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" size="sm" aria-pressed={nearest} onClick={toggleNear} disabled={locating}
          className={cn(nearest && "border-foreground bg-surface-raised")}>
          {locating
            ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            : <LocateFixed aria-hidden="true" className="h-4 w-4" />}
          {nearest ? "Nearest first" : "Near me"}
        </Button>
        <div role="group" aria-label="View" className="inline-flex rounded-full border border-line bg-card p-1">
          {([["list", "List", List], ["map", "Map", MapIcon]] as const).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => updateParams({ view: key === "map" ? "map" : null })}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors focus-visible:outline-offset-0",
                view === key ? "bg-foreground text-background" : "text-fg-muted hover:text-foreground",
              )}
            >
              <Icon aria-hidden="true" className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-6 border-b border-line pb-5">
        <JobFilters selected={category} onSelect={(name) => updateParams({ category: name === "All" ? null : name })} />
      </div>

      {/* Always mounted so screen readers announce changes to it. */}
      <div role="status" aria-live="polite" className="mb-4 space-y-1 text-sm">
        {locationNote && <p className="text-fg-muted">{locationNote}</p>}
        {lostLocation && <p className="text-fg-muted">Tap “Near me” to sort by distance again.</p>}
        {!loading && !error && gigs.length > 0 && (
          <p className="text-fg-subtle">
            {gigs.length} {gigs.length === 1 ? "gig" : "gigs"}{nearest ? ", nearest first" : ""}
          </p>
        )}
      </div>

      {view === "map" && !loading && !error && gigs.length > 0 && (
        <div className="mb-6">
          <div className="h-80 sm:h-96">
            <Suspense fallback={<Skeleton className="h-full w-full rounded-card" />}>
              <JobMap gigs={mapGigs} onGigClick={openGig} />
            </Suspense>
          </div>
          <p className="mt-2 text-xs text-fg-subtle">
            Pins show the general area of each gig, not an address.
            {mapGigs.length < gigs.length && ` ${gigs.length - mapGigs.length} without a location are in the list only.`}
          </p>
        </div>
      )}

      {loading ? <GigListSkeleton /> : error ? (
        <Notice tone="danger" action={<Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>Try again</Button>}>
          {error}
        </Notice>
      ) : gigs.length > 0 ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {gigs.map((gig) => <GigCard key={gig.id} gig={gig} />)}
        </div>
      ) : filtered ? (
        <EmptyState
          icon={SearchX}
          title="No matching gigs"
          description="Try another search or category."
          action={<Button variant="outline" onClick={() => router.replace(pathname, { scroll: false })}>Clear search and filters</Button>}
        />
      ) : (
        <EmptyState
          icon={BriefcaseBusiness}
          title={`Post the first gig in ${HOME_CITY}`}
          description="No open gigs right now. Say what you need done and what you'll pay, and people nearby can apply."
          action={<ButtonLink href="/jobs/post"><Plus aria-hidden="true" className="h-4 w-4" /> Post a gig</ButtonLink>}
        />
      )}
    </PageContainer>
  );
}
