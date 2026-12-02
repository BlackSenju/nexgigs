// What the home page shows: the newest listings and the newest open gigs.
// Server only. Never selects gig coordinates, so they can't reach the browser.

import { searchShop, type ShopResult } from "@/lib/actions/shop-discovery";
import { createClient } from "@/lib/supabase/server";
import type { GigCardData } from "@/components/jobs/gig-card";

export interface HomeFeed<T> {
  items: T[];
  /** True when loading failed, so the page says so instead of "nothing here yet". */
  failed: boolean;
}

export async function newestListings(limit = 8): Promise<HomeFeed<ShopResult>> {
  try {
    const result = await searchShop({});
    return { items: result.items.slice(0, limit), failed: Boolean(result.error) };
  } catch (error) {
    console.error("Home listings failed to load", error instanceof Error ? error.name : "Unknown error");
    return { items: [], failed: true };
  }
}

type GigRow = {
  id: string;
  poster_id: string | null;
  title: string;
  description: string | null;
  category: string;
  city: string | null;
  neighborhood: string | null;
  price: number | null;
  price_min: number | null;
  price_max: number | null;
  hourly_rate: number | null;
  duration_type: string | null;
  is_urgent: boolean | null;
  is_remote: boolean | null;
  applications_count: number | null;
  created_at: string;
  poster: { first_name: string; last_initial: string } | { first_name: string; last_initial: string }[] | null;
};

export async function newestGigs(limit = 4): Promise<HomeFeed<GigCardData>> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("nexgigs_jobs")
      .select(`
        id, poster_id, title, description, category, city, neighborhood,
        price, price_min, price_max, hourly_rate, duration_type,
        is_urgent, is_remote, applications_count, created_at,
        poster:nexgigs_profiles!poster_id(first_name, last_initial)
      `)
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) {
      console.error("Home gigs failed to load", error.code);
      return { items: [], failed: true };
    }
    const items = ((data ?? []) as GigRow[]).map((row): GigCardData => {
      const poster = Array.isArray(row.poster) ? row.poster[0] ?? null : row.poster;
      return {
        id: row.id,
        title: row.title,
        description: row.description,
        category: row.category,
        city: row.city,
        neighborhood: row.neighborhood,
        price: row.price,
        priceMin: row.price_min,
        priceMax: row.price_max,
        hourlyRate: row.hourly_rate,
        durationType: row.duration_type,
        isUrgent: row.is_urgent,
        isRemote: row.is_remote,
        posterName: poster ? `${poster.first_name} ${poster.last_initial}.` : null,
        posterId: row.poster_id,
        createdAt: row.created_at,
        applicationsCount: row.applications_count,
      };
    });
    return { items, failed: false };
  } catch (error) {
    console.error("Home gigs failed to load", error instanceof Error ? error.name : "Unknown error");
    return { items: [], failed: true };
  }
}
