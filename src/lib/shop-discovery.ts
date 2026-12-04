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
 *
 * With a location set, the same rules run in SQL (nexgigs_search_shop_nearby
 * in supabase/migrations/20261201000000_shop_city_search.sql) so the radius
 * filter applies before the result limit; tests check the two agree on the
 * same inputs. SQL compares unrounded miles against the radius. Without a
 * location the rules run here.
 */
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

export function isRadius(value: unknown): value is RadiusMiles {
  return typeof value === "number" && (RADIUS_OPTIONS as readonly number[]).includes(value);
}
