// The one place the app reads stored coordinates that belong to someone else.
//
// Gig and profile coordinates can be a home. The public API key cannot select
// them, so they are read here with the service role, snapped to a grid cell
// of about a kilometre at once, and only the snapped point is returned.
// Callers never see an exact coordinate, so they cannot leak one.
//
// This is a plain server module, deliberately not a "use server" file: an
// exported server action is callable by anyone, and these lookups must only
// run from code that has already decided what the caller may see.

import { approximateArea, type Point } from "@/lib/gig-feed";
import { createAdminClient } from "@/lib/supabase/admin";

type Located = { id: string; latitude: number | string | null; longitude: number | string | null };

function unique(ids: readonly (string | null | undefined)[]): string[] {
  return Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
}

function toAreas(rows: readonly Located[]): Map<string, Point> {
  const areas = new Map<string, Point>();
  for (const row of rows) {
    const area = approximateArea(row.latitude, row.longitude);
    if (area) areas.set(row.id, area);
  }
  return areas;
}

function serviceRole() {
  try {
    return createAdminClient();
  } catch {
    // Without the service role there is no location, never an exact one.
    console.error("Private locations unavailable: service role not configured");
    return null;
  }
}

/**
 * The general area of each gig, keyed by gig id. Gigs with no stored location
 * are left out. A failed lookup returns no areas rather than failing the page.
 */
export async function gigAreas(jobIds: readonly (string | null | undefined)[]): Promise<Map<string, Point>> {
  const ids = unique(jobIds);
  const admin = ids.length > 0 ? serviceRole() : null;
  if (!admin) return new Map();
  const { data, error } = await admin.from("nexgigs_jobs").select("id, latitude, longitude").in("id", ids);
  if (error) {
    console.error("Gig areas failed to load", error.code);
    return new Map();
  }
  return toAreas(data ?? []);
}

/**
 * The general area of each member, keyed by member id, for members who chose
 * to save a location. Same rules as gigAreas.
 */
export async function memberAreas(userIds: readonly (string | null | undefined)[]): Promise<Map<string, Point>> {
  const ids = unique(userIds);
  const admin = ids.length > 0 ? serviceRole() : null;
  if (!admin) return new Map();
  const { data, error } = await admin.from("nexgigs_profiles").select("id, latitude, longitude").in("id", ids);
  if (error) {
    console.error("Member areas failed to load", error.code);
    return new Map();
  }
  return toAreas(data ?? []);
}
