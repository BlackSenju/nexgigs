"use server";

import { z } from "zod";
import { SERVICE_CATEGORIES } from "@/lib/constants";
import { distanceBand } from "@/lib/distance-band";
import { coarsen, milesBetween, sortGigs, type Point } from "@/lib/gig-feed";
import { sanitizeOrSearch } from "@/lib/postgrest";
import { gigAreas } from "@/lib/private-location";
import { createClient } from "@/lib/supabase/server";

const CATEGORY_NAMES = SERVICE_CATEGORIES.map((category) => category.name) as [string, ...string[]];
const PAGE_SIZE = 50;

const feedInput = z.object({
  search: z.string().max(100).optional(),
  category: z.enum(CATEGORY_NAMES).optional(),
  /** Browser location, only when the visitor chose "Near me". */
  coords: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  }).optional(),
  /** Sort by distance band instead of newest. Needs `coords`. */
  nearest: z.boolean().optional(),
});
export type GigFeedInput = z.input<typeof feedInput>;

/** One gig as the feed shows it. Carries no exact location. */
export interface GigFeedItem {
  id: string;
  title: string;
  description: string | null;
  category: string;
  city: string | null;
  neighborhood: string | null;
  price: number | null;
  priceMin: number | null;
  priceMax: number | null;
  hourlyRate: number | null;
  durationType: string | null;
  isUrgent: boolean;
  isRemote: boolean;
  posterName: string | null;
  posterId: string | null;
  posterRating: { average: number; count: number } | null;
  createdAt: string;
  applicationsCount: number;
  /** "1–3 mi" and the like; null unless the visitor shared a location. */
  distanceBand: string | null;
  /** The general area for a map pin, snapped to a grid of about a kilometre. */
  area: Point | null;
}

export interface GigFeedResult {
  items: GigFeedItem[];
  error?: string;
}

type Row = {
  id: string; title: string; description: string | null; category: string;
  city: string | null; neighborhood: string | null;
  price: number | string | null; price_min: number | string | null; price_max: number | string | null;
  hourly_rate: number | string | null; duration_type: string | null;
  is_urgent: boolean | null; is_remote: boolean | null; applications_count: number | null;
  created_at: string;
  poster_id: string | null;
  poster: { first_name: string; last_initial: string } | { first_name: string; last_initial: string }[] | null;
};

const LOAD_ERROR = "We couldn't load gigs. Try again.";
const amount = (value: number | string | null) => {
  const n = Number(value);
  return value !== null && Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Open gigs for the feed. The visitor's session cannot select a gig's exact
 * coordinates at all; gigAreas reads them with the service role and hands
 * back only the approximate area. The visitor gets that area and a distance
 * band to it.
 * The visitor's own location is coarsened, used for this request and dropped.
 */
export async function searchGigs(raw: GigFeedInput = {}): Promise<GigFeedResult> {
  const parsed = feedInput.safeParse(raw);
  if (!parsed.success) return { items: [], error: "Check your search and try again." };
  const input = parsed.data;
  const origin = input.coords ? coarsen(input.coords) : null;

  const supabase = createClient();
  let query = supabase
    .from("nexgigs_jobs")
    .select(`
      id, title, description, category, city, neighborhood,
      price, price_min, price_max, hourly_rate, duration_type,
      is_urgent, is_remote, applications_count, created_at, poster_id,
      poster:nexgigs_profiles!poster_id(first_name, last_initial)
    `)
    .eq("status", "open")
    .order("created_at", { ascending: false })
    .limit(PAGE_SIZE);

  if (input.category) query = query.eq("category", input.category);
  const safeSearch = input.search ? sanitizeOrSearch(input.search) : "";
  if (safeSearch) query = query.or(`title.ilike.%${safeSearch}%,description.ilike.%${safeSearch}%`);

  const { data, error } = await query;
  if (error) {
    console.error("Gig feed failed to load", error.code);
    return { items: [], error: LOAD_ERROR };
  }
  const rows = (data ?? []) as Row[];
  // Started now, awaited after the poster lookups, so they run side by side.
  const areasLoading = gigAreas(rows.map((row) => row.id));
  const posterIds = Array.from(new Set(rows.map((row) => row.poster_id).filter((id): id is string => Boolean(id))));

  // Plans decide placement and ratings show on the card. Either lookup
  // failing costs only that extra, never the feed.
  const plans = new Map<string, string>();
  const ratings = new Map<string, { average: number; count: number }>();
  if (posterIds.length > 0) {
    const [subs, rated] = await Promise.all([
      supabase.from("nexgigs_subscriptions").select("user_id, tier").in("user_id", posterIds).eq("status", "active"),
      supabase.from("nexgigs_user_ratings").select("user_id, average_rating, total_ratings").in("user_id", posterIds),
    ]);
    if (subs.error) console.error("Gig feed plans failed to load", subs.error.code);
    if (rated.error) console.error("Gig feed ratings failed to load", rated.error.code);
    for (const sub of subs.data ?? []) plans.set(String(sub.user_id), String(sub.tier));
    for (const row of rated.data ?? []) {
      const count = Number(row.total_ratings ?? 0);
      // Only real reviews: a poster with none carries no rating at all.
      if (count > 0) ratings.set(String(row.user_id), { average: Number(row.average_rating ?? 0), count });
    }
  }

  const areas = await areasLoading;
  const placed = rows.map((row) => {
    // Distance is measured to the snapped area, the same point the map shows.
    // Measuring to the exact coordinates would let someone search from many
    // places and work out the address from where the band changes.
    const area = areas.get(row.id) ?? null;
    const miles = origin && area ? milesBetween(origin, area) : null;
    return { row, area, miles, plan: plans.get(row.poster_id ?? "") ?? null, createdAt: row.created_at };
  });

  const items = sortGigs(placed, Boolean(input.nearest && origin)).map(({ row, area, miles }): GigFeedItem => {
    const poster = Array.isArray(row.poster) ? row.poster[0] ?? null : row.poster;
    return {
      id: String(row.id),
      title: String(row.title),
      description: row.description,
      category: String(row.category),
      city: row.city,
      neighborhood: row.neighborhood,
      price: amount(row.price),
      priceMin: amount(row.price_min),
      priceMax: amount(row.price_max),
      hourlyRate: amount(row.hourly_rate),
      durationType: row.duration_type,
      isUrgent: Boolean(row.is_urgent),
      isRemote: Boolean(row.is_remote),
      posterName: poster?.first_name
        ? (poster.last_initial ? `${poster.first_name} ${poster.last_initial}.` : poster.first_name)
        : null,
      posterId: row.poster_id ?? null,
      posterRating: ratings.get(row.poster_id ?? "") ?? null,
      createdAt: row.created_at,
      applicationsCount: Number(row.applications_count ?? 0),
      distanceBand: distanceBand(miles),
      area,
    };
  });

  return { items };
}
