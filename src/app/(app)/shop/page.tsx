"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Bookmark, Loader2, LocateFixed, MapPin, Plus, Search, ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { searchShop, type ShopResult, type ShopSearchInput } from "@/lib/actions/shop-discovery";
import {
  DEFAULT_RADIUS,
  FULFILLMENT_FILTERS,
  RADIUS_OPTIONS,
  isRadius,
  type FulfillmentFilter,
} from "@/lib/shop-discovery";
import { cn } from "@/lib/utils";

const TYPE_FILTERS = [
  { key: "", label: "All" },
  { key: "product", label: "Products" },
  { key: "service", label: "Services" },
  { key: "digital", label: "Digital" },
  { key: "experience", label: "Experiences" },
  { key: "subscription", label: "Subscriptions" },
] as const;

const TYPE_LABELS: Record<string, string> = {
  product: "Product", service: "Service", digital: "Digital", experience: "Experience", subscription: "Subscription",
};

const FULFILLMENT_LABELS: Record<FulfillmentFilter, string> = {
  any: "Any way",
  local: "Pickup & in person",
  ships: "Shipping",
  online: "Online & digital",
};

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

type Coords = { latitude: number; longitude: number };

export default function ShopPage() {
  return (
    <Suspense fallback={<Spinner />}>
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
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-10">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="page-title">Shop local</h1>
          <p className="mt-2 text-sm leading-6 text-zinc-400">
            Products, services, and experiences from NexGigs sellers near you, plus items that ship.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/saved" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-card">
            <Bookmark aria-hidden="true" className="h-4 w-4" /> Saved
          </Link>
          <Link href="/shop/sell" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand-orange px-3 text-sm font-semibold text-brand-black hover:bg-brand-accent">
            <Plus aria-hidden="true" className="h-4 w-4" /> Create listing
          </Link>
        </div>
      </header>

      <form role="search" onSubmit={submitSearch} className="mb-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)_auto]">
        <div className="relative">
          <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            aria-label="What are you looking for?"
            placeholder="Cookies, candles, lessons…"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            className="min-h-11 w-full rounded-lg border border-line bg-card py-2 pl-10 pr-3 text-sm text-foreground placeholder:text-zinc-400"
          />
        </div>
        <div className="relative">
          <MapPin aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            aria-label="Near city or ZIP code"
            placeholder={activeCoords ? "Using your location" : "City or ZIP"}
            value={nearText}
            maxLength={80}
            onChange={(e) => setNearText(e.target.value)}
            className="min-h-11 w-full rounded-lg border border-line bg-card py-2 pl-10 pr-3 text-sm text-foreground placeholder:text-zinc-400"
          />
        </div>
        <Button type="submit" variant="outline">Search</Button>
      </form>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <button
          type="button"
          onClick={useMyLocation}
          disabled={locating}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line px-3 font-semibold text-zinc-200 hover:border-zinc-500 disabled:opacity-60"
        >
          {locating ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <LocateFixed aria-hidden="true" className="h-4 w-4" />}
          Use my location
        </button>
        <label className="inline-flex items-center gap-2 text-zinc-300">
          Within
          <select
            value={radius}
            disabled={!hasLocation}
            onChange={(e) => updateParams({ radius: String(e.target.value) === String(DEFAULT_RADIUS) ? null : e.target.value })}
            className="min-h-9 rounded-md border border-line bg-card px-2 text-sm text-foreground disabled:opacity-50"
          >
            {RADIUS_OPTIONS.map((miles) => <option key={miles} value={miles}>{miles} miles</option>)}
          </select>
        </label>
        {hasLocation && (
          <button type="button" onClick={clearLocation} className="text-zinc-400 underline-offset-2 hover:text-white hover:underline">
            Clear location
          </button>
        )}
      </div>

      <ChipRow
        label="How you get it"
        options={FULFILLMENT_FILTERS.map((key) => ({ key, label: FULFILLMENT_LABELS[key] }))}
        active={fulfillment}
        onSelect={(key) => updateParams({ get: key === "any" ? null : key })}
      />
      <ChipRow
        label="Listing type"
        options={TYPE_FILTERS.map(({ key, label }) => ({ key, label }))}
        active={type}
        onSelect={(key) => updateParams({ type: key || null })}
        className="mb-5 border-b border-line pb-4"
      />

      {/* Always mounted so screen readers announce changes to it. */}
      <div role="status" aria-live="polite" className="mb-3 space-y-1 text-sm">
        {message && <p className="text-zinc-300">{message}</p>}
        {!loading && items.length > 0 && (
          <p className="text-zinc-400">{resultsHeading(items.length, fulfillment, originLabel, radius)}</p>
        )}
      </div>

      {loading ? <Spinner /> : items.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => <ListingCard key={item.id} item={item} />)}
        </div>
      ) : (
        <div className="py-16 text-center">
          <ShoppingBag aria-hidden="true" className="mx-auto h-10 w-10 text-zinc-700" />
          <h2 className="mt-3 text-base font-semibold text-white">{filtered ? "No matching listings" : "No listings yet"}</h2>
          <p className="mt-1 text-sm text-zinc-400">{emptyHint(fulfillment, hasLocation, filtered)}</p>
        </div>
      )}
    </div>
  );
}

function ChipRow<K extends string>({ label, options, active, onSelect, className }: {
  label: string;
  options: { key: K; label: string }[];
  active: K;
  onSelect: (key: K) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("mb-3 flex flex-wrap gap-2", className)}>
      {options.map((option) => (
        <button
          key={option.key || "all"}
          type="button"
          aria-pressed={active === option.key}
          onClick={() => onSelect(option.key)}
          className={cn(
            "rounded-md border px-3 py-2 text-xs font-semibold transition-colors",
            active === option.key
              ? "border-brand-accent/50 bg-brand-orange/10 text-brand-accent"
              : "border-line text-zinc-300 hover:border-zinc-500",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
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

function emptyHint(fulfillment: FulfillmentFilter, hasLocation: boolean, filtered: boolean): string {
  if (hasLocation && (fulfillment === "any" || fulfillment === "local")) {
    return fulfillment === "local"
      ? "Try a larger distance, another place, or include shipping."
      : "Try a larger distance or another place.";
  }
  if (filtered) return "Try another search or filter.";
  return "New listings will appear here as sellers add them.";
}

/** One honest line on how a buyer gets this listing. */
function reachLabel(item: ShopResult): string | null {
  const city = item.seller?.city;
  const distance = item.distanceMiles !== null ? ` · about ${item.distanceMiles} mi` : "";
  switch (item.reach) {
    case "local":
      return `${item.listing_type === "product" ? "Pickup, delivery or meetup" : "In person"}${city ? ` · ${city}` : ""}${distance}`;
    case "ships":
      return item.shippingPrice ? `Ships · +${money.format(item.shippingPrice)} shipping` : "Ships";
    case "online":
      return item.listing_type === "digital" ? "Digital delivery" : "Online session";
    default:
      // Older listings with no fulfillment details: say only where the seller is.
      return city ? `Seller in ${city}${distance}` : null;
  }
}

function ListingCard({ item }: { item: ShopResult }) {
  const reach = reachLabel(item);
  return (
    <article className="overflow-hidden rounded-xl border border-line bg-card">
      <Link href={`/shop/${item.id}`} className="group block rounded-xl focus-visible:outline-offset-[-3px]">
        <div className="relative grid aspect-[4/3] place-items-center bg-zinc-900">
          <ShoppingBag aria-hidden="true" className="h-8 w-8 text-zinc-600" />
          {item.image_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.image_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
          )}
        </div>
        <div className="p-4 pb-1">
          <p className="mb-1 text-xs font-medium text-zinc-400">{TYPE_LABELS[item.listing_type] ?? item.listing_type}</p>
          <h2 className="line-clamp-2 text-base font-semibold leading-tight text-foreground group-hover:underline">
            {item.title}
          </h2>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-base font-black text-white">{money.format(item.price)}</span>
            {item.total_sold > 0 && <span className="text-xs text-zinc-500">{item.total_sold} sold</span>}
          </div>
          {reach && <p className="mt-1 text-xs font-medium text-zinc-300">{reach}</p>}
        </div>
      </Link>
      {item.seller && (
        <p className="px-4 pb-4 pt-1 text-sm text-zinc-400">
          <Link href={`/shop/seller/${item.seller.id}`} className="rounded text-zinc-300 underline-offset-2 hover:text-brand-accent hover:underline">
            {item.seller.first_name} {item.seller.last_initial}.
          </Link>
        </p>
      )}
    </article>
  );
}

function Spinner() {
  return (
    <div className="flex justify-center py-12">
      <Loader2 aria-label="Loading listings" className="h-6 w-6 animate-spin text-zinc-500" />
    </div>
  );
}
