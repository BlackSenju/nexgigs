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

const INTERVAL_LABELS: Record<string, string> = {
  weekly: "wk",
  biweekly: "2wk",
  monthly: "mo",
  quarterly: "qtr",
  yearly: "yr",
};

/**
 * "/mo", "/wk"... for listings that bill on a schedule. A subscription with no
 * interval on record is shown as "/mo"; anything else has no suffix.
 */
export function catalogPriceSuffix(
  listingType: string | null | undefined,
  recurringInterval: string | null | undefined,
): string | undefined {
  const interval = recurringInterval?.toLowerCase();
  if (interval) return `/${INTERVAL_LABELS[interval] ?? interval}`;
  return listingType === "subscription" ? "/mo" : undefined;
}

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
  /** "weekly", "monthly"... for listings that bill on a schedule. Left out when it couldn't be looked up. */
  recurringInterval?: string | null;
}

export interface ListingCardFields {
  id: string;
  title: string;
  price: number;
  /** "/mo", "/wk"... so a repeating charge never reads as a one-time price. */
  priceSuffix?: string;
  imageUrl: string | null;
  typeLabel: string | null;
  fulfillment: string | null;
  place: string | null;
  distanceMiles: number | null;
  sellerName: string | null;
  sellerId: string | null;
  sellerHref: string | null;
  /** Completed sales, from the listing's own counter; 0 shows nothing. */
  soldCount: number;
}

/**
 * A city as people typed it on their profile, tidied for display: "oak creek"
 * becomes "Oak Creek". Names with their own capitals ("McFarland") are left alone.
 */
export function tidyPlace(place: string | null | undefined): string | null {
  const trimmed = place?.trim().replace(/\s+/g, " ");
  if (!trimmed) return null;
  if (trimmed !== trimmed.toLowerCase() && trimmed !== trimmed.toUpperCase()) return trimmed;
  // Capitalise the first character of each word, after a space or a hyphen.
  return trimmed.toLowerCase().replace(/(^|[\s-])(\S)/g, (_match, gap: string, letter: string) => gap + letter.toUpperCase());
}

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/**
 * How the buyer gets it. Says nothing for older listings with no fulfillment
 * details rather than guessing.
 */
export function fulfillmentLabel(item: Pick<CardSource, "reach" | "listing_type" | "shippingPrice">): string | null {
  switch (item.reach) {
    case "local":
      return item.listing_type === "product" ? "Pickup or local delivery" : "In person";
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
    // Unknown is not the same as none on record: claim no schedule then.
    priceSuffix: item.recurringInterval === undefined
      ? undefined : catalogPriceSuffix(item.listing_type, item.recurringInterval),
    imageUrl: item.image_url,
    typeLabel: LISTING_TYPE_LABELS[item.listing_type] ?? null,
    fulfillment: fulfillmentLabel(item),
    place: tidyPlace(seller?.city),
    // Only local results carry a distance, and the card shows it as a band.
    distanceMiles: item.reach === "local" || item.reach === null ? item.distanceMiles : null,
    sellerName,
    sellerId: seller?.id ?? null,
    sellerHref: sellerName && seller?.id ? `/shop/seller/${seller.id}` : null,
    soldCount: Math.max(0, Math.floor(Number(item.total_sold ?? 0))) || 0,
  };
}
