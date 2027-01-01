import { cache } from "react";
import type { Metadata } from "next";
import { JsonLd } from "@/components/seo/json-ld";
import { NOT_LISTED, pageMetadata, summarize } from "@/lib/seo";
import { tidyPlace } from "@/lib/shop-card";
import { LIVE_SITE_URL } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";

type Props = { params: Promise<{ id: string }> };

/** Read once per request, for both the metadata and the structured data. */
const getListing = cache(async (id: string) => {
  const { data, error } = await createClient()
    .from("nexgigs_shop_items")
    .select("title, description, price, image_url, listing_type, stock_quantity, seller:nexgigs_profiles!seller_id(city)")
    .eq("id", id)
    .eq("is_active", true)
    .maybeSingle();
  if (error) console.error("Listing title failed to load", error.code);
  return { listing: data, failed: Boolean(error) };
});

/** The page itself loads in the browser; this gives search engines and link previews the listing's own title and photo. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const { listing, failed } = await getListing(id);
  if (!listing) {
    return { title: "Listing | NexGigs", alternates: { canonical: null }, ...(failed ? {} : { robots: NOT_LISTED }) };
  }
  const seller = Array.isArray(listing.seller) ? listing.seller[0] : listing.seller;
  const city = tidyPlace(seller?.city);
  return pageMetadata({
    title: `${listing.title}${city ? ` in ${city}` : ""} | NexGigs`,
    description: summarize(listing.description, "For sale from an independent local seller on NexGigs."),
    path: `/shop/${id}`,
    image: listing.image_url ? { url: listing.image_url, alt: listing.title } : undefined,
  });
}

export default async function ListingLayout({ params, children }: Props & { children: React.ReactNode }) {
  const { id } = await params;
  const { listing } = await getListing(id);
  // Only things sold at one price. A service or plan isn't a product to a search engine.
  const isProduct = listing?.listing_type === "product" || listing?.listing_type === "digital";
  return (
    <>
      {listing && isProduct && (
        <JsonLd
          data={{
            "@type": "Product",
            name: listing.title,
            description: summarize(listing.description, listing.title),
            ...(listing.image_url ? { image: listing.image_url } : {}),
            offers: {
              "@type": "Offer",
              url: `${LIVE_SITE_URL}/shop/${id}`,
              price: Number(listing.price).toFixed(2),
              priceCurrency: "USD",
              availability: `https://schema.org/${listing.stock_quantity === 0 ? "OutOfStock" : "InStock"}`,
            },
          }}
        />
      )}
      {children}
    </>
  );
}
