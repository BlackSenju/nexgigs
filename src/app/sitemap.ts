import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";
import { PET_WASTE_PATH, PET_WASTE_STORE_SLUG } from "@/lib/pet-waste-page";
import { LIVE_SITE_URL } from "@/lib/site-url";
import type { Database } from "@/lib/supabase/database.types";

// Rebuilt at most once an hour, so crawlers don't query the database each time.
export const revalidate = 3600;

const PAGES = ["/", "/shop", "/jobs", "/founders", "/how-it-works", "/feature", "/signup", "/contact", "/privacy", "/terms"];
/** Supabase returns at most 1,000 rows a query. Split the sitemap before a list gets near this. */
const ROW_LIMIT = 1000;

const entry = (path: string, changed?: string | null): MetadataRoute.Sitemap[number] => ({
  url: `${LIVE_SITE_URL}${path}`,
  ...(changed ? { lastModified: changed } : {}),
});

/**
 * Open gigs, listings on sale and published storefronts, read as a signed-out
 * visitor so the database's own rules leave out suspended members and closed
 * shops. Member profiles are left out on purpose: they're about a person.
 */
async function memberPages(): Promise<MetadataRoute.Sitemap> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return [];
  const supabase = createClient<Database>(url, anonKey, { auth: { persistSession: false } });

  const [gigs, listings, stores] = await Promise.all([
    supabase.from("nexgigs_jobs").select("id, updated_at").eq("status", "open")
      .order("created_at", { ascending: false }).limit(ROW_LIMIT),
    supabase.from("nexgigs_shop_items").select("id, created_at").eq("is_active", true)
      .order("created_at", { ascending: false }).limit(ROW_LIMIT),
    supabase.from("nexgigs_storefronts").select("slug, updated_at").eq("status", "published")
      .order("updated_at", { ascending: false }).limit(ROW_LIMIT),
  ]);
  for (const { error } of [gigs, listings, stores]) {
    if (error) console.error("Sitemap query failed", error.code);
  }

  return [
    // This page sells one shop's service, so it's listed only while that shop is up.
    ...(stores.data?.some(({ slug }) => slug === PET_WASTE_STORE_SLUG) ? [entry(PET_WASTE_PATH)] : []),
    ...(stores.data ?? []).map((store) => entry(`/store/${store.slug}`, store.updated_at)),
    ...(listings.data ?? []).map((listing) => entry(`/shop/${listing.id}`, listing.created_at)),
    ...(gigs.data ?? []).map((gig) => entry(`/jobs/${gig.id}`, gig.updated_at)),
  ];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return [...PAGES.map((path) => entry(path)), ...await memberPages()];
}
