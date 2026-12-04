// What a seller keeps from a shop sale, for showing "you get $X after fees"
// before they publish a price. Pure, in whole cents.
//
// This mirrors the order ledger (nexgigs_shop_order_create): the NexGigs fee
// is a share of the items only, rounded half up, and delivery or shipping
// charges go to the seller untouched. The ledger stays the source of truth
// for real orders; tests keep the two in step.

/** Used when SHOP_MARKETPLACE_FEE_BPS isn't set, same as checkout. */
export const DEFAULT_SHOP_FEE_BPS = 1000;

const BPS_SETTING = /^\d{1,5}$/;

/**
 * Reads the fee setting (basis points, 1000 = 10%). Returns null when it is
 * set to something unusable, so callers show no figure rather than a wrong one.
 */
export function parseFeeBps(setting: string | undefined): number | null {
  if (setting === undefined) return DEFAULT_SHOP_FEE_BPS;
  if (!BPS_SETTING.test(setting)) return null;
  const bps = Number(setting);
  return bps <= 10_000 ? bps : null;
}

export interface SellerNet {
  itemsCents: number;
  /** Delivery or shipping the buyer pays, passed on to the seller. */
  passThroughCents: number;
  feeCents: number;
  netCents: number;
}

const isCents = (value: number) => Number.isInteger(value) && value >= 0;

export function sellerNet(input: {
  itemsCents: number;
  passThroughCents?: number;
  feeBps: number;
}): SellerNet | null {
  const { itemsCents, passThroughCents = 0, feeBps } = input;
  if (!isCents(itemsCents) || !isCents(passThroughCents)) return null;
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 10_000) return null;

  const feeCents = Math.floor((itemsCents * feeBps + 5000) / 10_000);
  return {
    itemsCents,
    passThroughCents,
    feeCents,
    netCents: itemsCents + passThroughCents - feeCents,
  };
}

/** "10%", "7.5%". */
export function feePercentLabel(feeBps: number): string {
  return `${Number((feeBps / 100).toFixed(2))}%`;
}
