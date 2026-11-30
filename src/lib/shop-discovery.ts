/**
 * Pure rules for local shop discovery (NexGigs 2.0 Phase 1B). No I/O here so
 * the rules are easy to test; the server action does the fetching.
 *
 * Three different questions, never conflated:
 *   - local:  needs the buyer and seller near each other (pickup, meetup,
 *             in-person services). Decided by distance within the radius.
 *   - ships:  the seller offers shipping. Shown at any distance. We don't
 *             claim it ships to a specific address: sellers can't set
 *             shipping regions yet.
 *   - online: digital products and video sessions. Shown at any distance.
 * Seller-managed local delivery isn't offered until sellers can configure
 * delivery zones (Phase 1C), so there is no delivery filter.
 *
 * Privacy: distance is measured to the centre of the seller's public city,
 * never to coordinates on their profile.
 */
import { calculateDistance } from "@/lib/distance";

export const RADIUS_OPTIONS = [5, 10, 25, 50, 100] as const;
export type RadiusMiles = (typeof RADIUS_OPTIONS)[number];
export const DEFAULT_RADIUS: RadiusMiles = 25;

export const FULFILLMENT_FILTERS = ["any", "local", "ships", "online"] as const;
export type FulfillmentFilter = (typeof FULFILLMENT_FILTERS)[number];

export type Reach = "local" | "ships" | "online";

/** The listing fields that decide how a buyer can get the item. */
export interface FulfillmentFields {
  listing_type: string | null;
  shipping_type?: string | null;
  meetup_enabled?: boolean | null;
  session_format?: string | null;
}

export interface Point {
  latitude: number;
  longitude: number;
}

/**
 * Every way a buyer can receive this listing. Values come from the listing
 * wizard: shipping_type is none (local pickup) | meetup | shipping | both
 * (ship or meetup); session_format is in_person | video | both.
 */
export function reachOf(item: FulfillmentFields): Set<Reach> {
  const reach = new Set<Reach>();
  const type = item.listing_type ?? "";

  if (type === "digital") {
    reach.add("online");
    return reach;
  }

  if (type === "product") {
    const shipping = item.shipping_type ?? "none";
    if (shipping === "shipping" || shipping === "both") reach.add("ships");
    if (shipping === "none" || shipping === "meetup" || shipping === "both" || item.meetup_enabled) {
      reach.add("local");
    }
    return reach;
  }

  // service, experience, subscription
  const format = item.session_format;
  if (format === "in_person" || format === "both") reach.add("local");
  if (format === "video" || format === "both") reach.add("online");
  return reach;
}

/**
 * Decide whether a listing belongs in the results and how to label it.
 * `distanceMiles` is null when either side has no known location.
 * Returns null when the listing should be hidden.
 */
export function placeListing(input: {
  reach: Set<Reach>;
  filter: FulfillmentFilter;
  hasOrigin: boolean;
  distanceMiles: number | null;
  radius: RadiusMiles;
}): { reach: Reach | null; nearby: boolean } | null {
  const { reach, filter, hasOrigin, distanceMiles, radius } = input;
  const nearby = hasOrigin && distanceMiles !== null && distanceMiles <= radius;

  const localOk = reach.has("local") && (!hasOrigin || nearby);
  const allowed: Reach[] = [];
  if (localOk) allowed.push("local");
  if (reach.has("ships")) allowed.push("ships");
  if (reach.has("online")) allowed.push("online");

  if (filter !== "any") {
    if (!allowed.includes(filter)) return null;
    return { reach: filter, nearby };
  }

  // No location chosen: show everything, labelled by its main way of buying.
  if (!hasOrigin) return { reach: allowed[0] ?? null, nearby: false };

  if (allowed.length > 0) return { reach: allowed[0], nearby };
  // Local-only listings outside the radius are hidden. Listings with no known
  // fulfillment (older data) only show when the seller is nearby.
  return reach.size === 0 && nearby ? { reach: null, nearby } : null;
}

/** Ordering when a location is set: nearby first (closest first), then shipping, then online. */
export function compareForLocation(
  a: { nearby: boolean; reach: Reach | null; distanceMiles: number | null; createdAt: string },
  b: { nearby: boolean; reach: Reach | null; distanceMiles: number | null; createdAt: string },
): number {
  const rank = (x: typeof a) => (x.nearby && x.reach === "local" ? 0 : x.reach === "ships" ? 1 : x.reach === "online" ? 2 : 3);
  const byRank = rank(a) - rank(b);
  if (byRank !== 0) return byRank;
  if (rank(a) === 0 && a.distanceMiles !== null && b.distanceMiles !== null && a.distanceMiles !== b.distanceMiles) {
    return a.distanceMiles - b.distanceMiles;
  }
  return b.createdAt.localeCompare(a.createdAt);
}

/** City-to-city distance in whole miles (at least 1), or null if unknown. */
export function cityDistanceMiles(origin: Point | null, sellerCity: Point | null): number | null {
  if (!origin || !sellerCity) return null;
  const miles = calculateDistance(origin.latitude, origin.longitude, sellerCity.latitude, sellerCity.longitude);
  return Math.max(1, Math.round(miles));
}

/**
 * Normalised key for a seller's public city. Both city and state are
 * required: a bare "Springfield" could be any of dozens of places, and a
 * wrong match would show a confident but false distance.
 */
export function cityKey(city: string | null | undefined, state: string | null | undefined): string | null {
  const c = city?.trim().replace(/\s+/g, " ").toLowerCase();
  const s = state?.trim().toLowerCase();
  return c && s ? `${c}, ${s}` : null;
}

export function isRadius(value: unknown): value is RadiusMiles {
  return typeof value === "number" && (RADIUS_OPTIONS as readonly number[]).includes(value);
}
