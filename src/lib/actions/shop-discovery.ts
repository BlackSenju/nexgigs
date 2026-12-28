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
  placeListing,
  reachOf,
  type FulfillmentFilter,
  type Point,
  type RadiusMiles,
  type Reach,
} from "@/lib/shop-discovery";
import { rpcArgs } from "@/lib/supabase/types";

const LISTING_TYPES = ["product", "digital", "service", "experience", "subscription"] as const;
const PAGE_SIZE = 50;

/**
 * Places are resolved from our Census-based table first. Only names it can't
 * resolve fall back to Mapbox, which costs money per call, so that fallback
 * gets a per-IP budget.
 */
const allowGeocoderFallback = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 20 });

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
type Input = z.infer<typeof searchInput>;

type Seller = { id: string; first_name: string; last_initial: string; city: string | null; state: string | null };

export interface ShopResult {
  id: string;
  title: string;
  price: number;
  image_url: string | null;
  listing_type: string;
  category: string | null;
  total_sold: number;
  created_at: string;
  seller: Seller | null;
  /** How this buyer can get it, given their filters and location. */
  reach: Reach | null;
  /** Seller's city is within the chosen radius. */
  nearby: boolean;
  /** Miles between city centres, only when nearby. */
  distanceMiles: number | null;
  /** Shipping charge the seller set, when the listing ships and has one. */
  shippingPrice: number | null;
  /** "weekly", "monthly"... or null for a one-time price. Left out when it couldn't be looked up. */
  recurringInterval?: string | null;
}

export interface ShopSearchResult {
  items: ShopResult[];
  /** Where distances were measured from, for the results heading. */
  origin: { label: string } | null;
  /** Something the buyer should know, e.g. a place we couldn't find. */
  notice?: string;
  error?: string;
}

type Origin = Point & { label: string };
type Supabase = ReturnType<typeof createClient>;

const LOAD_ERROR = "We couldn't load listings. Try again.";

/**
 * Public shop search with optional location. Buyer coordinates are rounded to
 * about a kilometre, used for this request only, and never stored or returned.
 * Distance is measured to the centre of the seller's public city, in SQL, so
 * the radius filter applies before the result limit.
 */
export async function searchShop(raw: ShopSearchInput = {}): Promise<ShopSearchResult> {
  const parsed = searchInput.safeParse(raw);
  if (!parsed.success) return { items: [], origin: null, error: "Check your search and try again." };
  const input = parsed.data;
  const radius = (input.radius ?? DEFAULT_RADIUS) as RadiusMiles;
  const filter = input.fulfillment ?? "any";

  const supabase = createClient();
  const notices: string[] = [];
  const origin = await resolveOrigin(supabase, input, notices);

  const nearby = origin ? await searchNearby(supabase, input, origin, radius, filter, notices) : null;
  if (nearby === "unavailable") {
    // City centres not loaded yet: every seller would look unplaced, so show
    // the plain listing rather than hiding all local sellers.
    console.error("Shop city centres are not loaded; run scripts/load-city-centres.mjs");
    notices.push("Distance search isn't available yet. Showing all listings.");
  }
  const located = nearby !== null && nearby !== "unavailable";
  const result = located ? nearby : await searchEverywhere(supabase, input, filter);

  return {
    ...result,
    origin: located && origin ? { label: origin.label } : null,
    notice: notices.length ? notices.join(" ") : undefined,
  };
}

async function resolveOrigin(supabase: Supabase, input: Input, notices: string[]): Promise<Origin | null> {
  if (input.coords) {
    return {
      latitude: Math.round(input.coords.latitude * 100) / 100,
      longitude: Math.round(input.coords.longitude * 100) / 100,
      label: "your location",
    };
  }
  const near = input.near?.trim().replace(/\s+/g, " ");
  if (!near) return null;

  const { data, error } = await supabase.rpc("nexgigs_find_place", rpcArgs<"nexgigs_find_place">({
    p_query: near,
    p_prefer_state: await preferredState(supabase, near),
  }));
  if (error) console.error("Place lookup failed", error.code);
  const match = Array.isArray(data) ? data[0] : null;
  if (match && Number.isFinite(match.latitude) && Number.isFinite(match.longitude)) {
    return { latitude: match.latitude, longitude: match.longitude, label: String(match.label) };
  }

  if (!allowGeocoderFallback(await clientKey())) {
    notices.push("Too many place searches. Wait a few minutes and try again. Showing all listings for now.");
    return null;
  }
  const place = await lookupPlace(near);
  if (!place) notices.push(`We couldn't find "${near}". Try a ZIP code or "City, ST". Showing all listings for now.`);
  return place;
}

type NearbyRow = {
  id: string; title: string; price: number | string; image_url: string | null;
  listing_type: string; category: string | null; total_sold: number | null; created_at: string;
  seller: Seller | null; reach: Reach | null; nearby: boolean;
  distance_miles: number | null; shipping_price: number | string | null;
};

async function searchNearby(
  supabase: Supabase, input: Input, origin: Origin, radius: RadiusMiles, filter: FulfillmentFilter, notices: string[],
): Promise<Pick<ShopSearchResult, "items" | "error"> | "unavailable"> {
  const { data, error } = await supabase.rpc("nexgigs_search_shop_nearby", rpcArgs<"nexgigs_search_shop_nearby">({
    p_latitude: origin.latitude,
    p_longitude: origin.longitude,
    p_radius_miles: radius,
    p_fulfillment: filter,
    p_listing_type: input.listingType ?? null,
    p_search: input.search?.trim() || null,
    p_limit: PAGE_SIZE,
  }));
  if (error) {
    console.error("Nearby shop search failed", error.code);
    return { items: [], error: LOAD_ERROR };
  }
  const payload = (data ?? {}) as { items?: NearbyRow[]; unplaced_local?: number; centres_loaded?: boolean };
  if (payload.centres_loaded === false) return "unavailable";
  if (Number(payload.unplaced_local) > 0) {
    notices.push("Some sellers haven't set a city and state we can place, so their pickup and in-person listings aren't shown.");
  }
  const intervals = await recurringIntervals(supabase, payload.items ?? []);
  const items = (payload.items ?? []).map((row): ShopResult => ({
    id: String(row.id),
    title: String(row.title),
    price: Number(row.price),
    image_url: row.image_url ?? null,
    listing_type: row.listing_type,
    category: row.category ?? null,
    total_sold: Number(row.total_sold ?? 0),
    created_at: row.created_at,
    seller: row.seller ?? null,
    reach: row.reach ?? null,
    nearby: Boolean(row.nearby),
    distanceMiles: row.nearby && row.distance_miles != null ? Number(row.distance_miles) : null,
    shippingPrice: row.shipping_price != null ? Number(row.shipping_price) : null,
    recurringInterval: BILLED_ONCE.has(row.listing_type) ? null : intervals?.get(String(row.id)),
  }));
  return { items };
}

const BILLED_ONCE = new Set(["product", "digital"]);

/**
 * How often each listing bills. The nearby search function doesn't return it,
 * so listings that could repeat are looked up here. Null if that fails: the
 * cards then show the price without saying how often, never a wrong schedule.
 */
async function recurringIntervals(supabase: Supabase, rows: NearbyRow[]): Promise<Map<string, string | null> | null> {
  const ids = rows.filter((row) => !BILLED_ONCE.has(row.listing_type)).map((row) => String(row.id));
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase.from("nexgigs_shop_items").select("id, recurring_interval").in("id", ids);
  if (error) {
    console.error("Listing billing schedules failed to load", error.code);
    return null;
  }
  return new Map((data ?? []).map((row) => [String(row.id), row.recurring_interval]));
}

type ListingRow = {
  id: string; title: string; price: number | string; image_url: string | null;
  listing_type: string; category: string | null; total_sold: number | null; created_at: string;
  shipping_type: string | null; shipping_price: number | string | null;
  meetup_enabled: boolean | null; session_format: string | null; recurring_interval: string | null;
  seller: Seller | Seller[] | null;
};

/** No location: newest listings, labelled by their main way of buying. */
async function searchEverywhere(
  supabase: Supabase, input: Input, filter: FulfillmentFilter,
): Promise<Pick<ShopSearchResult, "items" | "error">> {
  let query = supabase
    .from("nexgigs_shop_items")
    .select(`
      id, title, price, image_url, listing_type, category, total_sold, created_at,
      shipping_type, shipping_price, meetup_enabled, session_format, recurring_interval,
      seller:nexgigs_profiles!seller_id(id, first_name, last_initial, city, state)
    `)
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(filter === "any" ? PAGE_SIZE : 100);

  if (input.listingType) query = query.eq("listing_type", input.listingType);
  if (input.search) {
    const safe = sanitizeOrSearch(input.search);
    if (safe) query = query.or(`title.ilike.%${safe}%,description.ilike.%${safe}%`);
  }

  const { data, error } = await query;
  if (error) {
    console.error("Shop search failed", error.code);
    return { items: [], error: LOAD_ERROR };
  }

  const items: ShopResult[] = [];
  for (const row of (data ?? []) as ListingRow[]) {
    const reach = reachOf(row);
    const placement = placeListing({ reach, filter, hasOrigin: false, distanceMiles: null, radius: DEFAULT_RADIUS });
    if (!placement) continue;
    const seller = Array.isArray(row.seller) ? row.seller[0] ?? null : row.seller;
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
      nearby: false,
      distanceMiles: null,
      shippingPrice: reach.has("ships") && Number.isFinite(shipping) && shipping > 0 ? shipping : null,
      recurringInterval: row.recurring_interval,
    });
  }
  return { items: items.slice(0, PAGE_SIZE) };
}

const STATE_CODE = /^[A-Z]{2}$/;

/**
 * Tie-breaker for bare names like "Franklin" (a place in 28 states): the
 * signed-in buyer's own profile state, else the marketplace's home state
 * (SHOP_HOME_STATE, e.g. "WI"). Only looked up when the text has no state.
 */
async function preferredState(supabase: Supabase, near: string): Promise<string | null> {
  if (/^\d{5}(-\d{4})?$/.test(near) || near.includes(",") || / [A-Za-z]{2}$/.test(near)) return null;
  const { data: { user } } = await supabase.auth.getUser();
  if (user) {
    const { data } = await supabase.from("nexgigs_profiles").select("state").eq("id", user.id).maybeSingle();
    const own = String(data?.state ?? "").trim().toUpperCase();
    if (STATE_CODE.test(own)) return own;
  }
  const home = String(process.env.SHOP_HOME_STATE ?? "").trim().toUpperCase();
  return STATE_CODE.test(home) ? home : null;
}

async function clientKey(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || h.get("x-real-ip") || "unknown";
}
