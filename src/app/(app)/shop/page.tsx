"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Bookmark, Loader2, LocateFixed, MapPin, Plus, Search, SearchX, ShoppingBag } from "lucide-react";
import { ListingCard, ListingGrid } from "@/components/shop/listing-card";
import { Button, ButtonLink } from "@/components/ui/button";
import { ChipGroup } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { ListingGridSkeleton } from "@/components/ui/skeleton";
import { searchShop, type ShopResult, type ShopSearchInput } from "@/lib/actions/shop-discovery";
import {
  DEFAULT_RADIUS,
  FULFILLMENT_FILTERS,
  RADIUS_OPTIONS,
  isRadius,
  type FulfillmentFilter,
} from "@/lib/shop-discovery";
import { HOME_CITY } from "@/lib/constants";
import { toListingCard } from "@/lib/shop-card";

const TYPE_FILTERS = [
  { key: "", label: "All" },
  { key: "product", label: "Products" },
  { key: "service", label: "Services" },
  { key: "digital", label: "Digital" },
  { key: "experience", label: "Experiences" },
  { key: "subscription", label: "Subscriptions" },
] as const;
type TypeKey = (typeof TYPE_FILTERS)[number]["key"];

const FULFILLMENT_LABELS: Record<FulfillmentFilter, string> = {
  any: "Any way",
  local: "Pickup & in person",
  ships: "Shipping",
  online: "Online & digital",
};

type Coords = { latitude: number; longitude: number };

export default function ShopPage() {
  return (
    <Suspense fallback={<PageContainer><ListingGridSkeleton /></PageContainer>}>
      <ShopBrowser />
    </Suspense>
  );
}

function ShopBrowser() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // URL is the source of truth for filters, so Back/Forward and shared links
  // work. Browser coordinates never go in the URL: `loc=here` only marks that
  // this tab is searching near the coordinates it holds in memory.
  const q = params.get("q") ?? "";
  const type = params.get("type") ?? "";
  const near = params.get("near") ?? "";
  const nearHere = params.get("loc") === "here";
  const radiusParam = Number(params.get("radius"));
  const radius = isRadius(radiusParam) ? radiusParam : DEFAULT_RADIUS;
  const getParam = params.get("get") as FulfillmentFilter | null;
  const fulfillment: FulfillmentFilter = getParam && FULFILLMENT_FILTERS.includes(getParam) ? getParam : "any";

  const [coords, setCoords] = useState<Coords | null>(null);
  const [searchText, setSearchText] = useState(q);
  const [nearText, setNearText] = useState(near);
  const [items, setItems] = useState<ShopResult[]>([]);
  const [originLabel, setOriginLabel] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const requestId = useRef(0);

  const activeCoords = nearHere ? coords : null;
  const hasLocation = Boolean(activeCoords || near);

  // Keep the text boxes in step with the URL (Back/Forward, pasted links).
  useEffect(() => setSearchText(q), [q]);
  useEffect(() => setNearText(near), [near]);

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
    const input: ShopSearchInput = {
      search: q || undefined,
      listingType: (type || undefined) as ShopSearchInput["listingType"],
      near: activeCoords ? undefined : near || undefined,
      coords: activeCoords ?? undefined,
      radius,
      fulfillment,
    };
    setLoading(true);
    searchShop(input).then((result) => {
      if (id !== requestId.current) return; // a newer search started
      setItems(result.items);
      setOriginLabel(result.origin?.label ?? null);
      const lostLocation = nearHere && !activeCoords
        ? "Tap “Use my location” to search near you again."
        : null;
      setMessage(result.error ?? ([lostLocation, result.notice].filter(Boolean).join(" ") || null));
      setLoading(false);
    }, () => {
      if (id !== requestId.current) return;
      setItems([]);
      setMessage("We couldn't load listings. Try again.");
      setLoading(false);
    });
  }, [q, type, near, radius, fulfillment, activeCoords, nearHere]);

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    const nextNear = nearText.trim();
    updateParams({
      q: searchText.trim() || null,
      ...(nextNear ? { near: nextNear, loc: null } : nearHere ? {} : { near: null }),
    });
  }

  function useMyLocation() {
    if (!("geolocation" in navigator)) {
      setMessage("Location isn't available on this device. Enter a city or ZIP instead.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        // The search runs once, when the URL gains loc=here; setting coords
        // alone doesn't change activeCoords until then.
        setCoords({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        updateParams({ near: null, loc: "here" });
        setLocating(false);
      },
      () => {
        setMessage("We couldn't get your location. Enter a city or ZIP instead.");
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 10 * 60 * 1000 },
    );
  }

  function clearLocation() {
    setCoords(null);
    updateParams({ near: null, radius: null, loc: null });
  }

  const filtered = Boolean(q || type || hasLocation || fulfillment !== "any");

  return (
    <PageContainer>
      <PageHeader
        title="Shop local"
        description="Products, services, and experiences from NexGigs sellers near you, plus items that ship."
        actions={(
          <>
            <ButtonLink href="/saved" variant="outline"><Bookmark aria-hidden="true" className="h-4 w-4" /> Saved</ButtonLink>
            <ButtonLink href="/shop/sell" variant="outline"><Plus aria-hidden="true" className="h-4 w-4" /> Create listing</ButtonLink>
          </>
        )}
      />

      <form
        role="search"
        onSubmit={submitSearch}
        className="mb-4 flex flex-col gap-2 rounded-card border border-line bg-card p-2 shadow-card sm:flex-row sm:items-center"
      >
        <label className="relative flex-1">
          <span className="sr-only">What are you looking for?</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-subtle" />
          <input
            type="search"
            placeholder="Cookies, candles, lessons…"
            value={searchText}
            maxLength={100}
            onChange={(e) => setSearchText(e.target.value)}
            className="min-h-12 w-full rounded-control bg-transparent pl-11 pr-3 text-base text-foreground placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-hover"
          />
        </label>
        <label className="relative border-t border-line sm:w-56 sm:border-l sm:border-t-0">
          <span className="sr-only">Near city or ZIP code</span>
          <MapPin aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-fg-subtle" />
          <input
            type="text"
            placeholder={activeCoords ? "Using your location" : "City or ZIP"}
            value={nearText}
            maxLength={80}
            onChange={(e) => setNearText(e.target.value)}
            className="min-h-12 w-full rounded-control bg-transparent pl-11 pr-3 text-base text-foreground placeholder:text-fg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-hover"
          />
        </label>
        <Button type="submit" size="lg" className="sm:px-7">Search</Button>
      </form>

      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <Button type="button" variant="outline" size="sm" onClick={useMyLocation} disabled={locating}>
          {locating
            ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            : <LocateFixed aria-hidden="true" className="h-4 w-4" />}
          Use my location
        </Button>
        <label className="inline-flex items-center gap-2 text-fg-muted">
          Within
          <select
            value={radius}
            disabled={!hasLocation}
            onChange={(e) => updateParams({ radius: String(e.target.value) === String(DEFAULT_RADIUS) ? null : e.target.value })}
            className="min-h-9 rounded-control border border-line-strong bg-card px-2 text-sm text-foreground disabled:opacity-50"
          >
            {RADIUS_OPTIONS.map((miles) => <option key={miles} value={miles}>{miles} miles</option>)}
          </select>
        </label>
        {hasLocation && (
          <button type="button" onClick={clearLocation} className="rounded text-fg-muted underline-offset-2 hover:text-foreground hover:underline">
            Clear location
          </button>
        )}
      </div>

      <div className="mb-6 space-y-3 border-b border-line pb-5">
        <ChipGroup
          label="Listing type"
          options={TYPE_FILTERS}
          active={type as TypeKey}
          onSelect={(key) => updateParams({ type: key || null })}
        />
        <ChipGroup
          label="How you get it"
          options={FULFILLMENT_FILTERS.map((key) => ({ key, label: FULFILLMENT_LABELS[key] }))}
          active={fulfillment}
          onSelect={(key) => updateParams({ get: key === "any" ? null : key })}
        />
      </div>

      {/* Always mounted so screen readers announce changes to it. */}
      <div role="status" aria-live="polite" className="mb-4 space-y-1 text-sm">
        {message && <p className="text-fg-muted">{message}</p>}
        {!loading && items.length > 0 && (
          <p className="text-fg-subtle">{resultsHeading(items.length, fulfillment, originLabel, radius)}</p>
        )}
      </div>

      {loading ? <ListingGridSkeleton /> : items.length > 0 ? (
        <ListingGrid>
          {items.map((item) => <ListingCard key={item.id} listing={toListingCard(item)} />)}
        </ListingGrid>
      ) : filtered ? (
        <EmptyState
          icon={SearchX}
          title="No matching listings"
          description={emptyHint(fulfillment, hasLocation)}
          action={<Button variant="outline" onClick={() => { setCoords(null); router.replace(pathname, { scroll: false }); }}>Clear search and filters</Button>}
        />
      ) : (
        <EmptyState
          icon={ShoppingBag}
          title={`Be the first to sell in ${HOME_CITY}`}
          description="Nobody has listed anything yet. Add a product or service and it shows up here for shoppers nearby."
          action={<ButtonLink href="/shop/sell"><Plus aria-hidden="true" className="h-4 w-4" /> Create a listing</ButtonLink>}
        />
      )}
    </PageContainer>
  );
}

/**
 * Results count, worded to match what is actually shown: only the local
 * filter is bounded by distance; shipping and online results are not.
 */
function resultsHeading(count: number, fulfillment: FulfillmentFilter, originLabel: string | null, radius: number): string {
  const n = `${count} ${count === 1 ? "listing" : "listings"}`;
  const within = originLabel ? ` within ${radius} mi of ${originLabel}` : "";
  switch (fulfillment) {
    case "local": return `${n} for pickup, delivery or in person${within}`;
    case "ships": return `${n} that ship`;
    case "online": return `${n} online or digital`;
    default: return originLabel ? `${n}: pickup and in person${within}, plus items that ship or are online` : n;
  }
}

function emptyHint(fulfillment: FulfillmentFilter, hasLocation: boolean): string {
  if (hasLocation && (fulfillment === "any" || fulfillment === "local")) {
    return fulfillment === "local"
      ? "Try a larger distance, another place, or include shipping."
      : "Try a larger distance or another place.";
  }
  return "Try another search or filter.";
}
