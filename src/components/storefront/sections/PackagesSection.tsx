import Link from "next/link";
import { ShoppingBag } from "lucide-react";
import type { StorefrontPublicView } from "@/lib/actions/storefronts";

type CatalogItem = StorefrontPublicView["packages"][number];

const LISTING_TYPE_LABELS: Record<string, string> = {
  product: "Product",
  digital: "Digital product",
  service: "Service",
  experience: "Experience",
  subscription: "Subscription",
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

export function PackagesSection({ items }: { items: CatalogItem[] }) {
  if (items.length === 0) return null;

  return (
    <section className="px-2 py-8 sm:px-10 sm:py-12" aria-labelledby="store-catalog-heading">
      <h2 id="store-catalog-heading" className="mb-5 text-2xl font-black text-white sm:text-3xl">
        Catalog
      </h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => <CatalogCard key={item.id} item={item} />)}
      </div>
    </section>
  );
}

function CatalogCard({ item }: { item: CatalogItem }) {
  const label = item.listing_type ? LISTING_TYPE_LABELS[item.listing_type] : undefined;
  const interval = item.recurring_interval?.toLowerCase();
  const priceSuffix = interval
    ? `/${INTERVAL_LABELS[interval] ?? interval}`
    : item.listing_type === "subscription" ? "/mo" : "";

  return (
    <Link
      href={`/shop/${item.id}`}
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
