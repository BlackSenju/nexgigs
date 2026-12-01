"use client";

import { useState, useEffect, useCallback, lazy, Suspense, useMemo } from "react";
import Link from "next/link";
import { JobCard, type JobCardData } from "@/components/jobs/job-card";
import { JobFilters } from "@/components/jobs/job-filters";
import { Bookmark, MapPin, Search, Loader2, List, Map as MapIcon, Navigation } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { calculateDistance } from "@/lib/distance";
import { DemandAlerts } from "@/components/jobs/demand-alerts";
import { SERVICE_CATEGORIES } from "@/lib/constants";
import { sanitizeOrSearch } from "@/lib/postgrest";

const JobMap = lazy(() =>
  import("@/components/jobs/job-map").then((mod) => ({ default: mod.JobMap }))
);

export default function JobFeedPage() {
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [jobs, setJobs] = useState<JobCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [userCity, setUserCity] = useState("Milwaukee");
  const [userState, setUserState] = useState("WI");
  const [viewMode, setViewMode] = useState<"list" | "map">("list");
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [sortNearMe, setSortNearMe] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");

  const fetchJobs = useCallback(async () => {
    setLoading(true);
    const supabase = createClient();

    let query = supabase
      .from("nexgigs_jobs")
      .select(`
        id, title, description, category, city, neighborhood,
        price, price_min, price_max, hourly_rate, duration_type,
        is_urgent, is_remote, applications_count, created_at,
        latitude, longitude,
        poster_id,
        poster:nexgigs_profiles!poster_id(first_name, last_initial)
      `)
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(50);

    if (selectedCategory !== "All") {
      query = query.eq("category", selectedCategory);
    }
    // Strip characters that mean something in a filter, so "paint (interior)" searches as text.
    const safeSearch = sanitizeOrSearch(searchQuery);
    if (safeSearch) {
      query = query.or(`title.ilike.%${safeSearch}%,description.ilike.%${safeSearch}%`);
    }

    const { data } = await query;

    // Fetch subscription tiers for all poster IDs in one query
    const posterIds = Array.from(new Set((data ?? []).map((j: Record<string, unknown>) => j.poster_id as string).filter(Boolean)));
    const tierMap: Record<string, string> = {};
    if (posterIds.length > 0) {
      const { data: subs } = await supabase
        .from("nexgigs_subscriptions")
        .select("user_id, tier")
        .in("user_id", posterIds)
        .eq("status", "active");
      for (const sub of subs ?? []) {
        tierMap[sub.user_id] = sub.tier;
      }
    }

    const mapped: JobCardData[] = (data ?? []).map((job: Record<string, unknown>) => {
      const poster = job.poster as Record<string, string> | null;
      return {
        id: job.id as string,
        title: job.title as string,
        category: job.category as string,
        description: job.description as string,
        city: job.city as string,
        neighborhood: job.neighborhood as string | undefined,
        price: job.price as number | undefined,
        price_min: job.price_min as number | undefined,
        price_max: job.price_max as number | undefined,
        hourly_rate: job.hourly_rate as number | undefined,
        duration_type: job.duration_type as string,
        is_urgent: job.is_urgent as boolean | undefined,
        is_remote: job.is_remote as boolean | undefined,
        latitude: job.latitude as number | undefined,
        longitude: job.longitude as number | undefined,
        poster_name: poster
          ? `${poster.first_name} ${poster.last_initial}.`
          : "Anonymous",
        poster_tier: tierMap[job.poster_id as string] ?? "free",
        created_at: job.created_at as string,
        applications_count: (job.applications_count as number) ?? 0,
      };
    });

    // Priority search placement: Pro/Elite/Business jobs appear first
    const tierOrder: Record<string, number> = {
      elite: 0, enterprise: 0, business_growth: 0,
      pro: 1, business_starter: 1,
      free: 2,
    };
    const sortedJobs = [...mapped].sort((a, b) => {
      const aOrder = tierOrder[a.poster_tier ?? "free"] ?? 2;
      const bOrder = tierOrder[b.poster_tier ?? "free"] ?? 2;
      if (aOrder !== bOrder) return aOrder - bOrder;
      return 0; // maintain existing date order within same tier
    });

    setJobs(sortedJobs);
    setLoading(false);
  }, [selectedCategory, searchQuery]);

  useEffect(() => {
    fetchJobs();
  }, [fetchJobs]);

  // The home page links here with ?q= and ?category=.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q")?.trim().slice(0, 100);
    const category = params.get("category");
    if (q) setSearchQuery(q);
    if (category && SERVICE_CATEGORIES.some(({ name }) => name === category)) setSelectedCategory(category);
  }, []);

  // Load user's city from profile
  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        supabase
          .from("nexgigs_profiles")
          .select("city, state")
          .eq("id", data.user.id)
          .single()
          .then(({ data: profile }) => {
            if (profile) {
              setUserCity(profile.city);
              setUserState(profile.state);
            }
          });
      }
    });
  }, []);

  function toggleNearby() {
    setLocationMessage("");
    if (userLocation) {
      setSortNearMe((value) => !value);
      return;
    }
    if (!navigator.geolocation) {
      setLocationMessage("Location is unavailable in this browser.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setUserLocation({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
        setSortNearMe(true);
        setLocating(false);
      },
      () => {
        setLocationMessage("We couldn't get your location. You can still browse all gigs.");
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  }

  // Sort jobs by distance when "Near Me" is active
  const displayJobs = useMemo(() => {
    if (!sortNearMe || !userLocation) return jobs;
    return [...jobs].sort((a, b) => {
      const distA =
        a.latitude != null && a.longitude != null
          ? calculateDistance(userLocation.lat, userLocation.lng, a.latitude, a.longitude)
          : Infinity;
      const distB =
        b.latitude != null && b.longitude != null
          ? calculateDistance(userLocation.lat, userLocation.lng, b.latitude, b.longitude)
          : Infinity;
      return distA - distB;
    });
  }, [jobs, sortNearMe, userLocation]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-8 sm:py-10">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Browse gigs</h1>
        <Link href="/saved" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-card">
          <Bookmark aria-hidden="true" className="h-4 w-4" /> Saved
        </Link>
      </header>
      {/* Location header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-brand-orange" />
          <span className="text-sm font-semibold text-white">
            {userCity}, {userState}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-zinc-500">
            {loading ? "..." : `${jobs.length} gigs`}
          </span>
            <button
              type="button"
              aria-pressed={sortNearMe}
              onClick={toggleNearby}
              disabled={locating}
              className={cn(
                "flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition-colors disabled:opacity-50",
                sortNearMe
                  ? "bg-brand-orange/10 text-brand-orange border-brand-orange/30"
                  : "text-zinc-400 border-zinc-700 hover:text-white hover:border-zinc-500"
              )}
            >
              <Navigation className="w-3 h-3" />
              {locating ? "Finding location…" : "Near me"}
            </button>
          <div className="flex rounded-lg border border-zinc-700 overflow-hidden">
            <button
              type="button"
              aria-label="List view"
              aria-pressed={viewMode === "list"}
              onClick={() => setViewMode("list")}
              className={cn(
                "p-1.5 transition-colors",
                viewMode === "list" ? "bg-brand-orange text-brand-black" : "text-zinc-400 hover:text-white"
              )}
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Map view"
              aria-pressed={viewMode === "map"}
              onClick={() => setViewMode("map")}
              className={cn(
                "p-1.5 transition-colors",
                viewMode === "map" ? "bg-brand-orange text-brand-black" : "text-zinc-400 hover:text-white"
              )}
            >
              <MapIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
      {locationMessage && <p role="status" className="mb-3 text-sm text-zinc-300">{locationMessage}</p>}

      {/* Search bar */}
      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
        <input
          type="search"
          aria-label="Search gigs"
          placeholder="Search gigs"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-card border border-zinc-800 text-white text-sm placeholder:text-zinc-500 focus:outline-none focus:border-brand-orange/50 focus:ring-1 focus:ring-brand-orange/50"
        />
      </div>

      {/* Category filters */}
      <div className="mb-4">
        <JobFilters selected={selectedCategory} onSelect={setSelectedCategory} />
      </div>

      {/* High Demand Alerts */}
      <DemandAlerts onCategorySelect={(category) => setSelectedCategory(category)} />

      {/* Map view */}
      {viewMode === "map" && (
        <div className="mb-4 h-80 sm:h-96">
          <Suspense
            fallback={
              <div className="w-full h-full rounded-xl bg-card border border-zinc-800 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-zinc-500" />
              </div>
            }
          >
            <JobMap
              jobs={jobs}
              onJobClick={(id) => {
                window.location.href = `/jobs/${id}`;
              }}
            />
          </Suspense>
        </div>
      )}

      {/* Job list */}
      {loading ? (
        <div className="py-20 flex flex-col items-center text-zinc-500">
          <Loader2 className="w-6 h-6 animate-spin" />
          <span className="mt-2 text-sm">Loading gigs...</span>
        </div>
      ) : (
        <div className="space-y-3">
          {displayJobs.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              userLat={userLocation?.lat}
              userLon={userLocation?.lng}
            />
          ))}

          {displayJobs.length === 0 && (
            <div className="py-12 text-center">
              <p className="text-zinc-500">
                {searchQuery || selectedCategory !== "All"
                  ? "No gigs found. Try a different filter."
                  : "No gigs posted yet. Be the first to post a job!"}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
