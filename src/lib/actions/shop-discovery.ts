"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { sanitizeOrSearch } from "@/lib/postgrest";
import { lookupPlace } from "@/lib/place-lookup";
import { createRateLimiter } from "@/lib/rate-limit";
import {
  DEFAULT_RADIUS,
  FULFILLMENT_FILTERS,
  RADIUS_OPTIONS,
  cityDistanceMiles,
  cityKey,
  compareForLocation,
  placeListing,
  reachOf,
  type Point,
  type Reach,
} from "@/lib/shop-discovery";

const LISTING_TYPES = ["product", "digital", "service", "experience", "subscription"] as const;

/** Bounds per request so one search can't fan out into many geocoding calls. */
const MAX_CANDIDATES = 100;
const DEFAULT_PAGE = 50;
const MAX_CITY_LOOKUPS = 30;

/**
 * Typed places are the only geocoding a visitor controls, so they get a
 * per-IP budget. Seller cities come from our own data and are cached.
 */
const allowPlaceLookup = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 20 });

const searchInput = z.object({
  search: z.string().max(100).optional(),
  listingType: z.enum(LISTING_TYPES).optional(),
  /** City or ZIP code the buyer typed: letters (incl. accented), digits, spaces, , . ' - */
  near: z.string().max(80).regex(/^[A-Za-z0-9À-ɏ\s,.'-]*$/).optional(),
  /** Browser location, only when the buyer chose "Use my location". */
  coords: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  }).optional(),
  radius: z.number().refine((n) => (RADIUS_OPTIONS as readonly number[]).includes(n)).optional(),
  fulfillment: z.enum(FULFILLMENT_FILTERS).optional(),
});

export type ShopSearchInput = z.input<typeof searchInput>;

export interface ShopResult {
  id: string;
  title: string;
  price: number;
  image_url: string | null;
  listing_type: string;
  category: string | null;
  total_sold: number;
  created_at: string;
  seller: { id: string; first_name: string; last_initial: string; city: string | null; state: string | null } | null;
  /** How this buyer can get it, given their filters and location. */
  reach: Reach | null;
  /** Seller's city is within the chosen radius. */
  nearby: boolean;
  /** Miles between city centres; null when either location is unknown. */
  distanceMiles: number | null;
  /** Shipping charge the seller set, when the listing ships and has one. */
  shippingPrice: number | null;
}

export interface ShopSearchResult {
  items: ShopResult[];
  /** Where distances were measured from, for the results heading. */
  origin: { label: string } | null;
  /** Something the buyer should know, e.g. a place we couldn't find. */
  notice?: string;
  error?: string;
}

type Row = {
  id: string; title: string; price: number | string; image_url: string | null;
  listing_type: string; category: string | null; total_sold: number | null; created_at: string;
  shipping_type: string | null; shipping_price: number | string | null;
  meetup_enabled: boolean | null; session_format: string | null;
  seller: ShopResult["seller"] | ShopResult["seller"][];
};

type Origin = Point & { label: string };

/**
 * Public shop search with optional location. Buyer coordinates are rounded to
 * about a kilometre, used for this request only, and never stored or returned.
 * Seller coordinates are never read; distance uses their public city.
 */
export async function searchShop(raw: ShopSearchInput = {}): Promise<ShopSearchResult> {
  const parsed = searchInput.safeParse(raw);
  if (!parsed.success) return { items: [], origin: null, error: "Check your search and try again." };
  const input = parsed.data;
  const radius = (input.radius ?? DEFAULT_RADIUS) as (typeof RADIUS_OPTIONS)[number];
  const filter = input.fulfillment ?? "any";

  const notices: string[] = [];
  const origin = await resolveOrigin(input, notices);

  const supabase = createClient();
  let query = supabase
    .from("nexgigs_shop_items")
    .select(`
      id, title, price, image_url, listing_type, category, total_sold, created_at,
      shipping_type, shipping_price, meetup_enabled, session_format,
      seller:nexgigs_profiles!seller_id(id, first_name, last_initial, city, state)
    `)
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(origin ? MAX_CANDIDATES : DEFAULT_PAGE);

  if (input.listingType) query = query.eq("listing_type", input.listingType);
  if (input.search) {
    const safe = sanitizeOrSearch(input.search);
    if (safe) query = query.or(`title.ilike.%${safe}%,description.ilike.%${safe}%`);
  }

  const { data, error } = await query;
  if (error) {
    console.error("Shop search failed", error.code);
    return { items: [], origin: origin && { label: origin.label }, error: "We couldn't load listings. Try again." };
  }
  const rows = (data ?? []) as Row[];

  const cityCentres = origin ? await lookupSellerCities(rows) : new Map<string, Point | null>();

  const items: ShopResult[] = [];
  let unplacedLocal = 0;
  for (const row of rows) {
    const seller = sellerOf(row);
    const key = cityKey(seller?.city, seller?.state);
    const centre = key ? cityCentres.get(key) ?? null : null;
    const distanceMiles = cityDistanceMiles(origin, centre);
    const reach = reachOf(row);
    if (origin && !centre && reach.has("local")) unplacedLocal += 1;

    const placement = placeListing({ reach, filter, hasOrigin: Boolean(origin), distanceMiles, radius });
    if (!placement) continue;
    const shipping = Number(row.shipping_price);
    items.push({
      id: String(row.id),
      title: String(row.title),
      price: Number(row.price),
      image_url: row.image_url,
      listing_type: row.listing_type,
      category: row.category,
      total_sold: Number(row.total_sold ?? 0),
      created_at: row.created_at,
      seller: seller
        ? { id: seller.id, first_name: seller.first_name, last_initial: seller.last_initial, city: seller.city, state: seller.state }
        : null,
      reach: placement.reach,
      nearby: placement.nearby,
      distanceMiles: placement.nearby ? distanceMiles : null,
      shippingPrice: reach.has("ships") && Number.isFinite(shipping) && shipping > 0 ? shipping : null,
    });
  }

  if (unplacedLocal > 0 && filter !== "ships" && filter !== "online") {
    notices.push("Some sellers haven't set a city and state we can place, so their pickup and in-person listings aren't shown.");
  }

  if (origin) {
    items.sort((a, b) => compareForLocation(
      { ...a, createdAt: a.created_at }, { ...b, createdAt: b.created_at },
    ));
  }

  return {
    items: items.slice(0, DEFAULT_PAGE),
    origin: origin && { label: origin.label },
    notice: notices.length ? notices.join(" ") : undefined,
  };
}

async function resolveOrigin(input: z.infer<typeof searchInput>, notices: string[]): Promise<Origin | null> {
  if (input.coords) {
    return {
      latitude: Math.round(input.coords.latitude * 100) / 100,
      longitude: Math.round(input.coords.longitude * 100) / 100,
      label: "your location",
    };
  }
  const near = input.near?.trim().replace(/\s+/g, " ");
  if (!near) return null;

  if (!allowPlaceLookup(clientKey())) {
    notices.push("Too many place searches. Wait a few minutes and try again. Showing all listings for now.");
    return null;
  }
  // Lower-cased so "Oak Creek" and "oak creek" share one cached lookup.
  const place = await lookupPlace(near.toLowerCase());
  if (!place) notices.push(`We couldn't find "${near}". Showing all listings instead.`);
  return place;
}

function clientKey(): string {
  const h = headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || h.get("x-real-ip") || "unknown";
}

function sellerOf(row: Row): ShopResult["seller"] {
  return Array.isArray(row.seller) ? row.seller[0] ?? null : row.seller;
}

/**
 * Centres of the sellers' public cities, looked up once per city (cached).
 * A match in a different state than the seller listed is discarded rather
 * than trusted.
 */
async function lookupSellerCities(rows: Row[]): Promise<Map<string, Point | null>> {
  const queries = new Map<string, { text: string; state: string }>();
  for (const row of rows) {
    const seller = sellerOf(row);
    const key = cityKey(seller?.city, seller?.state);
    if (key && seller && !queries.has(key) && queries.size < MAX_CITY_LOOKUPS) {
      const state = String(seller.state).trim();
      queries.set(key, { text: `${String(seller.city).trim()}, ${state}`, state });
    }
  }
  const entries = await Promise.all(
    Array.from(queries, async ([key, { text, state }]) => {
      const place = await lookupPlace(text);
      const stateMismatch = place?.state && state.length === 2 && place.state.toUpperCase() !== state.toUpperCase();
      return [key, place && !stateMismatch ? place : null] as const;
    }),
  );
  return new Map(entries);
}
