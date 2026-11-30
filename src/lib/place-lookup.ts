import "server-only";

import type { Point } from "@/lib/shop-discovery";

export interface Place extends Point {
  label: string;
  /** Two-letter state code of the match, when Mapbox reports one. */
  state?: string;
}

/**
 * Fallback geocoder for place names our Census table can't resolve
 * (nexgigs_find_place). Resolves a city or ZIP to the centre of that place;
 * street addresses are deliberately not resolved. Results are used for one
 * request and not cached or stored, per Mapbox's temporary geocoding terms.
 * Returns null when unknown or unavailable.
 */
export async function lookupPlace(query: string): Promise<Place | null> {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  const trimmed = query.trim();
  if (!token || !trimmed) return null;

  const url = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(trimmed)}.json`);
  url.searchParams.set("access_token", token);
  url.searchParams.set("country", "US");
  url.searchParams.set("types", "place,postcode,locality");
  url.searchParams.set("limit", "1");

  try {
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const feature = data.features?.[0];
    const center = feature?.center;
    if (!Array.isArray(center) || center.length !== 2) return null;
    const [longitude, latitude] = center.map(Number);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

    let state: string | undefined;
    for (const ctx of feature.context ?? []) {
      if (String(ctx.id).startsWith("region.")) state = ctx.short_code?.replace("US-", "");
    }
    const name = String(feature.text ?? trimmed);
    return { latitude, longitude, label: state ? `${name}, ${state}` : name, state };
  } catch {
    return null;
  }
}
