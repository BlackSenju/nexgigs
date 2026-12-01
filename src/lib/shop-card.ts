// Turns a shop search result into what a listing card shows. Pure, so the
// wording rules are easy to test: one honest line on how a buyer gets the
// item, the seller's public city, and a distance only when one was measured.

export const LISTING_TYPE_LABELS: Record<string, string> = {
  product: "Product",
  service: "Service",
  digital: "Digital",
  experience: "Experience",
  subscription: "Subscription",
};

/** The fields of a search result the card needs (see ShopResult). */
export interface CardSource {
  id: string;
  title: string;
  price: number;
  image_url: string | null;
  listing_type: string;
  seller: { id?: string; first_name: string; last_initial: string; city: string | null } | null;
  total_sold?: number | null;
  reach: "local" | "ships" | "online" | null;
  distanceMiles: number | null;
  shippingPrice: number | null;
}

export interface ListingCardFields {
  id: string;
  title: string;
  price: number;
  imageUrl: string | null;
  typeLabel: string | null;
  fulfillment: string | null;
  place: string | null;
  distanceMiles: number | null;
  sellerName: string | null;
  sellerHref: string | null;
  /** Completed sales, from the listing's own counter; 0 shows nothing. */
  soldCount: number;
}

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/**
 * How the buyer gets it. Says nothing for older listings with no fulfillment
 * details rather than guessing.
 */
export function fulfillmentLabel(item: Pick<CardSource, "reach" | "listing_type" | "shippingPrice">): string | null {
  switch (item.reach) {
    case "local":
      return item.listing_type === "product" ? "Pickup, delivery or meetup" : "In person";
    case "ships":
      return item.shippingPrice && item.shippingPrice > 0
        ? `Ships · +${money.format(item.shippingPrice)} shipping`
        : "Ships";
    case "online":
      return item.listing_type === "digital" ? "Digital delivery" : "Online session";
    default:
      return null;
  }
}

export function toListingCard(item: CardSource): ListingCardFields {
  const seller = item.seller;
  const sellerName = seller?.first_name
    ? `${seller.first_name}${seller.last_initial ? ` ${seller.last_initial}.` : ""}`
    : null;
  return {
    id: item.id,
    title: item.title,
    price: item.price,
    imageUrl: item.image_url,
    typeLabel: LISTING_TYPE_LABELS[item.listing_type] ?? null,
    fulfillment: fulfillmentLabel(item),
    place: seller?.city?.trim() || null,
    // Only local results carry a distance, and the card shows it as a band.
    distanceMiles: item.reach === "local" || item.reach === null ? item.distanceMiles : null,
    sellerName,
    sellerHref: sellerName && seller?.id ? `/shop/seller/${seller.id}` : null,
    soldCount: Math.max(0, Math.floor(Number(item.total_sold ?? 0))) || 0,
  };
}
