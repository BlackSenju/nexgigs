// Turns a listing row and the buyer's choices into the order line and
// fulfillment method a shop order stores. Pure: the database checks the
// method, stock and address and computes totals and fees from this line, and
// the Stripe session is built from what the database stored.

export const PACKAGE_TIERS = ["basic", "standard", "premium"] as const;
export type PackageTier = (typeof PACKAGE_TIERS)[number];

export const PHYSICAL_METHODS = ["pickup", "local_delivery", "shipping"] as const;
export type PhysicalMethod = (typeof PHYSICAL_METHODS)[number];
export type FulfillmentMethod = "digital" | "service" | PhysicalMethod;

/** A buyer can order up to this many of a product at once. */
export const MAX_PRODUCT_QUANTITY = 10;

export interface QuotableListing {
  id: string;
  title: string;
  listing_type: string;
  price: number | string | null;
  price_basic?: number | string | null;
  price_standard?: number | string | null;
  price_premium?: number | string | null;
}

export interface BuyerChoice {
  fulfillmentMethod?: FulfillmentMethod | null;
  quantity?: number | null;
  /** The size picked, for a product listed in sizes. The database checks it. */
  size?: string | null;
}

export interface OrderLine {
  item_id: string;
  title: string;
  listing_type: string;
  tier: PackageTier | null;
  unit_price_cents: number;
  quantity: number;
  /** Only present when a size was picked. */
  size?: string;
}

export type QuoteResult =
  | { ok: true; fulfillmentMethod: FulfillmentMethod; line: OrderLine }
  | { ok: false; status: 400 | 409; error: string };

const TITLE_LIMIT = 200;
const MAX_UNIT_CENTS = 99_999_999;
// Same limit as the sizes a seller can name (src/lib/shop-sizes.ts).
const MAX_SIZE_LABEL = 12;

// Non-product listings have one way to be delivered and are bought singly.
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

function chooseMethod(listingType: string, choice: BuyerChoice):
  { ok: true; method: FulfillmentMethod; quantity: number } | { ok: false; status: 400 | 409; error: string } {
  const quantity = choice.quantity ?? 1;
  if (listingType === "product") {
    const method = choice.fulfillmentMethod;
    if (!method || !(PHYSICAL_METHODS as readonly string[]).includes(method)) {
      return { ok: false, status: 400, error: "Choose pickup, delivery or shipping" };
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PRODUCT_QUANTITY) {
      return { ok: false, status: 400, error: `Choose a quantity from 1 to ${MAX_PRODUCT_QUANTITY}` };
    }
    return { ok: true, method, quantity };
  }

  const method = METHOD_BY_TYPE[listingType];
  if (!method) return { ok: false, status: 409, error: "Checkout is unavailable for this listing" };
  if (choice.fulfillmentMethod && choice.fulfillmentMethod !== method) {
    return { ok: false, status: 400, error: "That option isn't offered for this listing" };
  }
  if (quantity !== 1) return { ok: false, status: 400, error: "This listing is bought one at a time" };
  return { ok: true, method, quantity };
}

export function quoteListing(listing: QuotableListing, tier: PackageTier | null, choice: BuyerChoice = {}): QuoteResult {
  const chosen = chooseMethod(listing.listing_type, choice);
  if (!chosen.ok) return chosen;

  const unitPriceCents = dollarsToCents(tier ? listing[`price_${tier}`] : listing.price);
  if (unitPriceCents === null || unitPriceCents < 100 || unitPriceCents > MAX_UNIT_CENTS) {
    return {
      ok: false,
      status: 400,
      error: tier ? "This package is no longer available" : "Invalid listing price",
    };
  }

  const size = choice.size?.trim() || null;
  if (size && (listing.listing_type !== "product" || size.length > MAX_SIZE_LABEL)) {
    return { ok: false, status: 400, error: "That size isn't offered for this listing" };
  }

  const title = listing.title.trim().slice(0, TITLE_LIMIT) || "Shop listing";
  return {
    ok: true,
    fulfillmentMethod: chosen.method,
    line: {
      item_id: listing.id,
      title,
      listing_type: listing.listing_type,
      tier,
      unit_price_cents: unitPriceCents,
      quantity: chosen.quantity,
      ...(size ? { size } : {}),
    },
  };
}

/**
 * The name shown on the Stripe receipt, e.g. "Woodworking lesson (Basic)" or
 * "Heart on Fire hoodie (Size M)".
 */
export function lineLabel(line: Pick<OrderLine, "title" | "tier"> & { size?: string | null }): string {
  const extras = [
    line.tier && `${line.tier[0].toUpperCase()}${line.tier.slice(1)}`,
    line.size && `Size ${line.size}`,
  ].filter(Boolean);
  return extras.length ? `${line.title} (${extras.join(", ")})` : line.title;
}
