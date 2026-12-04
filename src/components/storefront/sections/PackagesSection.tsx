"use client";

import { useMemo, useState } from "react";
import { Plus, Store } from "lucide-react";
import { ListingCard, ListingGrid, type ListingCardData } from "@/components/shop/listing-card";
import { ButtonLink } from "@/components/ui/button";
import { ChipGroup } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import type { StorefrontPublicView } from "@/lib/actions/storefronts";
import { LISTING_TYPE_LABELS, catalogPriceSuffix } from "@/lib/shop-card";

type CatalogItem = StorefrontPublicView["packages"][number];

const FILTER_LABELS: Record<string, string> = {
  product: "Products",
  digital: "Digital",
  service: "Services",
  experience: "Experiences",
  subscription: "Subscriptions",
};

const ALL = "all";

/** A catalog row as the shared listing card shows it. Only fields the catalog query returns. */
function toCatalogCard(item: CatalogItem): ListingCardData {
  return {
    id: item.id,
    title: item.title,
    price: item.price,
    priceSuffix: catalogPriceSuffix(item.listing_type, item.recurring_interval),
    imageUrl: item.image_url,
    typeLabel: item.listing_type ? LISTING_TYPE_LABELS[item.listing_type] ?? null : null,
  };
}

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
      <section aria-labelledby="store-catalog-heading">
        <h2 id="store-catalog-heading" className="section-title">Catalog</h2>
        <div className="mt-4 rounded-card border border-dashed border-line-strong">
          <EmptyState
            icon={Store}
            headingLevel="h3"
            title="Your catalog is empty"
            description="Visitors won't see this section until you have an active listing."
            action={(
              // Inside the editor's preview frame, open the listing form in the full window.
              <ButtonLink href="/shop/sell" target="_top" variant="outline">
                <Plus aria-hidden="true" className="h-4 w-4" /> Add your first listing
              </ButtonLink>
            )}
            className="py-10"
          />
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="store-catalog-heading">
      <h2 id="store-catalog-heading" className="section-title">Catalog</h2>
      {types.length > 1 && (
        <ChipGroup
          label="Filter catalog"
          options={[
            { key: ALL, label: "All" },
            ...types.map((type) => ({ key: type, label: FILTER_LABELS[type] })),
          ]}
          active={filter}
          onSelect={setFilter}
          className="mt-4"
        />
      )}
      <ListingGrid className="mt-4">
        {visible.map((item) => (
          <ListingCard
            key={item.id}
            listing={toCatalogCard(item)}
            // Inside the editor's preview frame, open listings in the full window.
            target={isOwnerPreview ? "_top" : undefined}
            headingLevel="h3"
          />
        ))}
      </ListingGrid>
    </section>
  );
}
