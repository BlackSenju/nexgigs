// Turns a listing row into the order line and fulfillment method a shop order
// stores. Pure: the database computes totals and fees from this line, and the
// Stripe session is built from what the database stored.

export const PACKAGE_TIERS = ["basic", "standard", "premium"] as const;
export type PackageTier = (typeof PACKAGE_TIERS)[number];

export type FulfillmentMethod = "digital" | "service" | "pickup" | "local_delivery" | "shipping";

export interface QuotableListing {
  id: string;
  title: string;
  listing_type: string;
  price: number | string | null;
  price_basic?: number | string | null;
  price_standard?: number | string | null;
  price_premium?: number | string | null;
}

export interface OrderLine {
  item_id: string;
  title: string;
  listing_type: string;
  tier: PackageTier | null;
  unit_price_cents: number;
  quantity: number;
}

export type QuoteResult =
  | { ok: true; fulfillmentMethod: FulfillmentMethod; line: OrderLine }
  | { ok: false; status: 400 | 409; error: string };

const TITLE_LIMIT = 200;
const MAX_UNIT_CENTS = 99_999_999;

// Physical products need a pickup, delivery or shipping choice, which arrives
// with the fulfillment slice. Until then only these types can be bought.
const METHOD_BY_TYPE: Record<string, FulfillmentMethod> = {
  digital: "digital",
  service: "service",
  experience: "service",
};

const DECIMAL_DOLLARS = /^(\d{1,9})(?:\.(\d+))?$/;

/**
 * Listing prices are numeric dollars; returns whole cents (half up) or null.
 * Reads the decimal digits rather than multiplying a float, because values
 * like 1.005 have no exact binary form and would round down.
 */
export function dollarsToCents(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  const match = DECIMAL_DOLLARS.exec(String(value).trim());
  if (!match) return null;
  const fraction = (match[2] ?? "").padEnd(3, "0");
  return Number(match[1]) * 100 + Number(fraction.slice(0, 2)) + (Number(fraction[2]) >= 5 ? 1 : 0);
}

export function quoteListing(listing: QuotableListing, tier: PackageTier | null): QuoteResult {
  const fulfillmentMethod = METHOD_BY_TYPE[listing.listing_type];
  if (!fulfillmentMethod) {
    return { ok: false, status: 409, error: "Checkout is unavailable for this listing" };
  }

  const unitPriceCents = dollarsToCents(tier ? listing[`price_${tier}`] : listing.price);
  if (unitPriceCents === null || unitPriceCents < 100 || unitPriceCents > MAX_UNIT_CENTS) {
    return {
      ok: false,
      status: 400,
      error: tier ? "This package is no longer available" : "Invalid listing price",
    };
  }

  const title = listing.title.trim().slice(0, TITLE_LIMIT) || "Shop listing";
  return {
    ok: true,
    fulfillmentMethod,
    line: {
      item_id: listing.id,
      title,
      listing_type: listing.listing_type,
      tier,
      unit_price_cents: unitPriceCents,
      quantity: 1,
    },
  };
}

/** The name shown on the Stripe receipt, e.g. "Woodworking lesson (Basic)". */
export function lineLabel(line: Pick<OrderLine, "title" | "tier">): string {
  if (!line.tier) return line.title;
  return `${line.title} (${line.tier[0].toUpperCase()}${line.tier.slice(1)})`;
}
