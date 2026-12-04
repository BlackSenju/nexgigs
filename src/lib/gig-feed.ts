// Pure rules for the gig feed. The server action does the fetching; these
// decide what may leave the server and in what order gigs are shown.
//
// Privacy: a gig's stored coordinates can be the poster's home. They never
// leave the server. The feed gets a distance band and, for the map, a point
// snapped to a grid of roughly a kilometre.

import { distanceBandIndex } from "@/lib/distance-band";

/**
 * The gig columns a browser may receive. Leaves out latitude, longitude,
 * address and zip_code: pages select these by name instead of `*`, so a new
 * private column is never sent by accident.
 */
export const GIG_PUBLIC_COLUMNS = [
  "id", "poster_id", "title", "description", "category", "subcategory", "job_type", "duration_type",
  "price", "price_min", "price_max", "hourly_rate", "estimated_hours",
  "city", "state", "neighborhood", "is_remote",
  "requires_license", "requires_background_check", "verification_required",
  "status", "is_urgent", "team_size_needed", "is_team_job", "milestone_count",
  "start_date", "end_date", "views_count", "applications_count", "created_at", "updated_at",
].join(", ");

export interface Point {
  latitude: number;
  longitude: number;
}

const GRID_DEGREES = 0.01; // about 1.1 km north-south, 0.8 km east-west at Milwaukee

/**
 * The general area of a point, for a map pin: the centre of its grid cell.
 * Every address inside a cell maps to the same pin, so a pin can't be traced
 * back to a house.
 */
export function approximateArea(latitude: unknown, longitude: unknown): Point | null {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (latitude === null || longitude === null || latitude === undefined || longitude === undefined) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null; // an unset location, not the Gulf of Guinea
  const snap = (value: number) => Number((Math.floor(value / GRID_DEGREES) * GRID_DEGREES + GRID_DEGREES / 2).toFixed(3));
  return { latitude: snap(lat), longitude: snap(lng) };
}

/** A visitor's location, coarsened before it is used at all. */
export function coarsen(point: Point): Point {
  return {
    latitude: Math.round(point.latitude * 100) / 100,
    longitude: Math.round(point.longitude * 100) / 100,
  };
}

const EARTH_RADIUS_MILES = 3959;
const toRadians = (degrees: number) => degrees * (Math.PI / 180);

export function milesBetween(a: Point, b: Point): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(toRadians(a.latitude)) * Math.cos(toRadians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_MILES * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Paid plans are listed first; that is a stated benefit of those plans. */
const PLAN_ORDER: Record<string, number> = {
  elite: 0, enterprise: 0, business_growth: 0,
  pro: 1, business_starter: 1,
};
export const planRank = (plan: string | null | undefined) => PLAN_ORDER[plan ?? ""] ?? 2;

export interface Sortable {
  plan: string | null;
  createdAt: string;
  /** Miles from the visitor; null when either side has no location. */
  miles: number | null;
}

/**
 * Feed order. Default: paid plans first, then newest. "Near me": by distance
 * band (nearest first), then the default order inside a band, with gigs that
 * have no location last. Sorting by band, not exact miles, keeps the order
 * from revealing more than the band shown on the card.
 */
export function sortGigs<T extends Sortable>(gigs: readonly T[], nearest: boolean): T[] {
  return [...gigs].sort((a, b) => {
    if (nearest) {
      const byBand = distanceBandIndex(a.miles) - distanceBandIndex(b.miles);
      if (byBand !== 0) return byBand;
    }
    const byPlan = planRank(a.plan) - planRank(b.plan);
    if (byPlan !== 0) return byPlan;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}
