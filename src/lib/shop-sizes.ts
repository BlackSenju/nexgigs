// Sizes on a product listing, each with its own stock. The database checks
// the same rules (20261219000000_shop_item_sizes.sql); these give the seller's
// forms clear messages first and read stored sizes safely.
import { z } from "zod";

export const MAX_SIZES = 12;
export const MAX_SIZE_LABEL = 12;
export const MAX_SIZE_STOCK = 100_000;

/** Offered as one-tap chips; sellers can add their own (e.g. "One size", "10.5"). */
export const SIZE_PRESETS = ["XS", "S", "M", "L", "XL", "2XL", "3XL"] as const;

/** A size as the seller types it: stock is text until saved. */
export interface SizeRow {
  label: string;
  stock: string;
}

/** Stored sizes as editable rows. */
export const toSizeRows = (sizes: readonly SizeOption[]): SizeRow[] =>
  sizes.map((size) => ({ label: size.label, stock: size.stock === null ? "" : String(size.stock) }));

export interface SizeOption {
  label: string;
  /** Null: not tracked (made to order). */
  stock: number | null;
}

const sizeOption = z.object({
  label: z.string().trim()
    .min(1, "Give every size a name")
    .max(MAX_SIZE_LABEL, `Size names can be up to ${MAX_SIZE_LABEL} characters`),
  stock: z.number().int().min(0).max(MAX_SIZE_STOCK).nullable(),
});

export const sizeOptionsSchema = z.array(sizeOption)
  .min(1, "Add at least one size")
  .max(MAX_SIZES, `A listing can have up to ${MAX_SIZES} sizes`)
  .superRefine((sizes, ctx) => {
    const seen = new Set<string>();
    for (const size of sizes) {
      const key = size.label.toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({ code: "custom", message: `${size.label} is listed twice` });
        return;
      }
      seen.add(key);
    }
    const tracked = sizes.filter((size) => size.stock !== null).length;
    if (tracked !== 0 && tracked !== sizes.length) {
      ctx.addIssue({ code: "custom", message: "Enter stock for every size, or for none" });
      return;
    }
    // The total becomes the listing's stock, which has the same limit.
    if (sizes.reduce((sum, size) => sum + (size.stock ?? 0), 0) > MAX_SIZE_STOCK) {
      ctx.addIssue({ code: "custom", message: `All sizes together can have up to ${MAX_SIZE_STOCK.toLocaleString("en-US")} in stock` });
    }
  });

/** The stored sizes, or null when the listing has none or the value is unreadable. */
export function parseSizeOptions(value: unknown): SizeOption[] | null {
  const parsed = sizeOptionsSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Units left of one size; null when untracked or when there is no such size. */
export function sizeStock(sizes: readonly SizeOption[] | null, label: string | null): number | null {
  return sizes?.find((size) => size.label === label)?.stock ?? null;
}

export function sizeSoldOut(size: SizeOption): boolean {
  return size.stock === 0;
}

/** "S–XL" style summary for the listing details: every size, in order. */
export function sizeSummary(sizes: readonly SizeOption[]): string {
  return sizes.map((size) => size.label).join(", ");
}

/**
 * Turns the seller's typed stock into stored sizes. Blank stock, or made to
 * order, means untracked. Returns the first problem as a sentence.
 */
export function toSizeOptions(
  rows: readonly SizeRow[],
  madeToOrder: boolean,
): { ok: true; sizes: SizeOption[] } | { ok: false; error: string } {
  const typed = rows.map((row) => ({ label: row.label.trim(), stock: row.stock.trim() }));
  const bad = typed.find((row) => !madeToOrder && row.stock !== "" && !/^\d{1,6}$/.test(row.stock));
  if (bad) return { ok: false, error: `Enter a whole number for ${bad.label || "each size"}'s stock` };
  const parsed = sizeOptionsSchema.safeParse(typed.map((row) => ({
    label: row.label,
    stock: madeToOrder || row.stock === "" ? null : Number(row.stock),
  })));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the sizes" };
  return { ok: true, sizes: parsed.data };
}
