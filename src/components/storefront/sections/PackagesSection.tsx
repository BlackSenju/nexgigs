"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Plus, ShoppingBag } from "lucide-react";
import type { StorefrontPublicView } from "@/lib/actions/storefronts";

type CatalogItem = StorefrontPublicView["packages"][number];

const LISTING_TYPE_LABELS: Record<string, string> = {
  product: "Product",
  digital: "Digital product",
  service: "Service",
  experience: "Experience",
  subscription: "Subscription",
};

const FILTER_LABELS: Record<string, string> = {
  product: "Products",
  digital: "Digital",
  service: "Services",
  experience: "Experiences",
  subscription: "Subscriptions",
};

const INTERVAL_LABELS: Record<string, string> = {
  weekly: "wk",
  biweekly: "2wk",
  monthly: "mo",
  quarterly: "qtr",
  yearly: "yr",
};

const priceFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

const ALL = "all";

export function PackagesSection({
  items,
  isOwnerPreview = false,
}: {
  items: CatalogItem[];
  isOwnerPreview?: boolean;
}) {
  const [filter, setFilter] = useState<string>(ALL);

  // Only offer filters for types this seller actually lists, in a stable order.
  const types = useMemo(() => {
    const present = new Set(items.map((item) => item.listing_type).filter(Boolean) as string[]);
    return Object.keys(FILTER_LABELS).filter((type) => present.has(type));
  }, [items]);

  const visible = filter === ALL ? items : items.filter((item) => item.listing_type === filter);

  if (items.length === 0) {
    if (!isOwnerPreview) return null;
    return (
      <section className="px-2 py-8 sm:px-10 sm:py-12" aria-labelledby="store-catalog-heading">
        <h2 id="store-catalog-heading" className="mb-3 text-2xl font-black text-white sm:text-3xl">
          Catalog
        </h2>
        <div className="rounded-2xl border border-dashed border-zinc-700 p-6 text-center">
          <p className="text-sm text-zinc-300">
            Your catalog is empty, so visitors won&apos;t see this section yet.
          </p>
          <Link
            href="/shop/sell"
            target="_top"
            className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-brand-orange px-4 py-2 text-sm font-bold text-white hover:bg-brand-orange/90"
          >
            <Plus aria-hidden="true" className="h-4 w-4" /> Add your first listing
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="px-2 py-8 sm:px-10 sm:py-12" aria-labelledby="store-catalog-heading">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <h2 id="store-catalog-heading" className="text-2xl font-black text-white sm:text-3xl">
          Catalog
        </h2>
        {types.length > 1 && (
          <div role="group" aria-label="Filter catalog" className="flex flex-wrap gap-2">
            {[ALL, ...types].map((type) => {
              const active = filter === type;
              return (
                <button
                  key={type}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(type)}
                  className={
                    "rounded-full px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white " +
                    (active
                      ? "bg-white text-black"
                      : "bg-zinc-900 text-zinc-300 ring-1 ring-zinc-800 hover:bg-zinc-800")
                  }
                >
                  {type === ALL ? "All" : FILTER_LABELS[type]}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((item) => <CatalogCard key={item.id} item={item} breakOutOfFrame={isOwnerPreview} />)}
      </div>
    </section>
  );
}

function CatalogCard({ item, breakOutOfFrame }: { item: CatalogItem; breakOutOfFrame: boolean }) {
  const label = item.listing_type ? LISTING_TYPE_LABELS[item.listing_type] : undefined;
  const interval = item.recurring_interval?.toLowerCase();
  const priceSuffix = interval
    ? `/${INTERVAL_LABELS[interval] ?? interval}`
    : item.listing_type === "subscription" ? "/mo" : "";

  return (
    <Link
      href={`/shop/${item.id}`}
      // Inside the editor's preview frame, open listings in the full window.
      target={breakOutOfFrame ? "_top" : undefined}
      className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-card transition-colors hover:border-zinc-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      <div className="relative grid aspect-[4/3] place-items-center bg-zinc-900">
        <ShoppingBag aria-hidden="true" className="h-8 w-8 text-zinc-600" />
        {item.image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.image_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-4 sm:p-5">
        {label && <span className="text-xs font-medium text-zinc-400">{label}</span>}
        <h3 className="text-base font-bold leading-snug text-white group-hover:underline">{item.title}</h3>
        {item.description && (
          <p className="line-clamp-3 text-sm text-zinc-400">{item.description}</p>
        )}
        <div className="mt-auto flex items-baseline gap-1 pt-2">
          <span className="text-xl font-black text-white">{priceFormatter.format(item.price)}</span>
          {priceSuffix && <span className="text-sm font-medium text-zinc-400">{priceSuffix}</span>}
        </div>
      </div>
    </Link>
  );
}
