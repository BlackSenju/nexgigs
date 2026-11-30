import "server-only";

import type { Point } from "@/lib/shop-discovery";

/** City and ZIP centres change rarely: cache lookups for 30 days. */
const CACHE_SECONDS = 60 * 60 * 24 * 30;

export interface Place extends Point {
  label: string;
  /** Two-letter state code of the match, when Mapbox reports one. */
  state?: string;
}

/**
 * Resolve a city or ZIP code ("Oak Creek, WI", "53154") to the centre of that
 * place. Street addresses are deliberately not resolved: discovery only ever
 * works at city/ZIP precision. Returns null when unknown or unavailable.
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
      next: { revalidate: CACHE_SECONDS },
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
