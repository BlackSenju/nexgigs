"use client";

import { useState, useEffect } from "react";
import { Search, ShoppingBag, Loader2, FileText, Package, BookOpen, Calendar, Repeat, Bookmark, Plus } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getShopListings } from "@/lib/actions/shop";
import { cn } from "@/lib/utils";

const TYPE_FILTERS = [
  { key: "", label: "All" },
  { key: "digital", label: "Digital", icon: FileText },
  { key: "product", label: "Products", icon: Package },
  { key: "service", label: "Services", icon: BookOpen },
  { key: "experience", label: "Experiences", icon: Calendar },
  { key: "subscription", label: "Subscriptions", icon: Repeat },
];

type ShopItem = {
  id: string;
  title: string;
  price: number;
  image_url: string | null;
  listing_type: string;
  category: string;
  total_sold: number;
  created_at: string;
  seller: { id: string; first_name: string; last_initial: string; avatar_url: string | null; city: string; state: string } | null;
};

export default function ShopPage() {
  const [items, setItems] = useState<ShopItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [activeType, setActiveType] = useState("");
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    async function load() {
      const data = await getShopListings();
      setItems(data as ShopItem[]);
      setLoading(false);
    }
    load();
  }, []);

  async function handleSearch() {
    setSearching(true);
    const data = await getShopListings({
      search: search || undefined,
      listingType: (activeType as "digital" | "product" | "service" | "experience" | "subscription") || undefined,
    });
    setItems(data as ShopItem[]);
    setSearching(false);
  }

  async function handleTypeFilter(type: string) {
    setActiveType(type);
    setSearching(true);
    const data = await getShopListings({
      search: search || undefined,
      listingType: (type as "digital" | "product" | "service" | "experience" | "subscription") || undefined,
    });
    setItems(data as ShopItem[]);
    setSearching(false);
  }

  function getTypeLabel(type: string) {
    const match = TYPE_FILTERS.find((t) => t.key === type);
    return match?.label ?? type;
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-10">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="page-title">Shop</h1>
          <p className="mt-2 text-sm leading-6 text-zinc-400">Products, services, and experiences from NexGigs sellers.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/saved" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-card">
            <Bookmark aria-hidden="true" className="h-4 w-4" /> Saved
          </Link>
          <Link href="/shop/sell" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand-orange px-3 text-sm font-semibold text-brand-black hover:bg-brand-accent">
            <Plus aria-hidden="true" className="h-4 w-4" /> Create listing
          </Link>
        </div>
      </header>

      {/* Search */}
      <form role="search" className="mb-3 flex max-w-2xl gap-2" onSubmit={(event) => {
        event.preventDefault();
        void handleSearch();
      }}>
        <div className="relative flex-1">
          <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
          type="search"
          aria-label="Search shop listings"
          placeholder="Search listings"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-h-11 w-full rounded-lg border border-line bg-card py-2 pl-10 pr-3 text-sm text-foreground placeholder:text-zinc-400"
        />
        </div>
        <Button type="submit" variant="outline">Search</Button>
      </form>

      {/* Type Filters */}
      <div className="mb-5 flex flex-wrap gap-2 border-b border-line pb-4" aria-label="Listing types">
        {TYPE_FILTERS.map((filter) => (
          <button
            key={filter.key}
            type="button"
            aria-pressed={activeType === filter.key}
            onClick={() => handleTypeFilter(filter.key)}
            className={cn(
              "rounded-md border px-3 py-2 text-xs font-semibold transition-colors",
              activeType === filter.key
                ? "border-brand-accent/50 bg-brand-orange/10 text-brand-accent"
                : "border-line text-zinc-300 hover:border-zinc-500"
            )}
          >
            {filter.label}
          </button>
        ))}
      </div>

      {/* Loading */}
      {(loading || searching) && (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-zinc-500" />
        </div>
      )}

      {/* Items grid */}
      {!loading && !searching && items.length > 0 && (
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <article key={item.id} className="overflow-hidden rounded-xl border border-line bg-card">
              <Link href={`/shop/${item.id}`} className="group block rounded-xl focus-visible:outline-offset-[-3px]">
                <div className="relative grid aspect-[4/3] place-items-center bg-zinc-900">
                  <ShoppingBag aria-hidden="true" className="h-8 w-8 text-zinc-600" />
                  {item.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.image_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                  )}
                </div>
                <div className="p-4 pb-1">
                  <p className="mb-1 text-xs font-medium text-zinc-400">{getTypeLabel(item.listing_type)}</p>
                  <h2 className="line-clamp-2 text-base font-semibold leading-tight text-foreground group-hover:underline">
                    {item.title}
                  </h2>
                  <div className="flex items-center justify-between mt-2">
                    <span className="text-base font-black text-white">${item.price}</span>
                    {item.total_sold > 0 && (
                      <span className="text-xs text-zinc-500">{item.total_sold} sold</span>
                    )}
                  </div>
                  <span className="text-xs text-zinc-400">{item.category}</span>
                </div>
              </Link>
              {item.seller && (
                <p className="px-4 pb-4 pt-1 text-sm text-zinc-400">
                  <Link href={`/shop/seller/${item.seller.id}`} className="rounded text-zinc-300 underline-offset-2 hover:text-brand-accent hover:underline">
                    {item.seller.first_name} {item.seller.last_initial}.
                  </Link>
                  {item.seller.city ? ` · ${item.seller.city}` : ""}
                </p>
              )}
            </article>
          ))}
        </div>
      )}

      {/* Empty state */}
      {!loading && !searching && items.length === 0 && (
        <div className="py-16 text-center">
          <ShoppingBag className="w-10 h-10 text-zinc-700 mx-auto" />
          <h2 className="mt-3 text-base font-semibold text-white">{search || activeType ? "No matching listings" : "No listings yet"}</h2>
          <p className="mt-1 text-sm text-zinc-400">{search || activeType ? "Try another search or listing type." : "New listings will appear here as sellers add them."}</p>
        </div>
      )}
    </div>
  );
}
