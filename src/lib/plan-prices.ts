// Weekly and monthly prices on a plan. A listing billed monthly can also
// carry a weekly price; the customer picks one, and the choice goes to the
// seller in a message because plans aren't charged through NexGigs yet.
import { z } from "zod";
import { catalogPriceSuffix } from "@/lib/shop-card";

export const PLAN_INTERVALS = ["weekly", "biweekly", "monthly"] as const;
export type PlanInterval = (typeof PLAN_INTERVALS)[number];
/** What a customer can pick between. */
export type BillingChoice = "monthly" | "weekly";

export const MIN_PLAN_PRICE = 1;
export const MAX_PLAN_PRICE = 10000;

export interface PlanPrices {
  price: number | string;
  price_weekly?: number | string | null;
  recurring_interval: string | null;
  price_basic?: number | string | null;
  price_standard?: number | string | null;
  price_premium?: number | string | null;
}

export interface BillingOption {
  interval: BillingChoice;
  label: string;
  price: number;
  suffix: string;
}

const option = (interval: BillingChoice, label: string, price: number): BillingOption =>
  ({ interval, label, price, suffix: catalogPriceSuffix("subscription", interval) ?? "" });

/** Packages have their own prices, so a listing with any doesn't take a weekly price too. */
export const hasPackages = (item: Pick<PlanPrices, "price_basic" | "price_standard" | "price_premium">): boolean =>
  [item.price_basic, item.price_standard, item.price_premium].some((price) => Number(price) > 0);

/** The prices a customer picks between, monthly first. Empty when there is only one. */
export function billingOptions(item: PlanPrices): BillingOption[] {
  const weekly = Number(item.price_weekly ?? 0);
  if (item.recurring_interval !== "monthly" || !(weekly > 0) || hasPackages(item)) return [];
  return [option("monthly", "Monthly", Number(item.price)), option("weekly", "Weekly", weekly)];
}

/** The messages page, with the customer's choice ready to send to the seller. */
export function planMessageHref(sellerId: string, itemId: string, billing: BillingChoice): string {
  return `/messages?${new URLSearchParams({ to: sellerId, plan: itemId, billing })}`;
}

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** The message a customer can send as it is, or change first. */
export function planMessage(title: string, choice: BillingOption): string {
  const period = choice.interval === "weekly" ? "week" : "month";
  return `Hi, I'm interested in “${title}”, billed ${choice.interval} at ${money.format(choice.price)} per ${period}. Is it available?`;
}

const price = (name: string) => z.number({ error: `Enter ${name}` })
  .min(MIN_PLAN_PRICE, `Enter ${name} of at least $${MIN_PLAN_PRICE}`)
  .max(MAX_PLAN_PRICE, `Enter ${name} of $${MAX_PLAN_PRICE.toLocaleString("en-US")} or less`)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, "Use dollars and cents, like 24.50");

/** What a seller can change on a plan that's already in the shop. */
export const planPricesSchema = z.object({
  title: z.string().trim().min(1, "Enter a title").max(200, "Keep the title under 200 characters"),
  price: price("a price"),
  interval: z.enum(PLAN_INTERVALS, { error: "Choose how often it bills" }),
  weeklyPrice: price("a weekly price").nullable(),
}).refine((input) => input.weeklyPrice === null || input.interval === "monthly", {
  path: ["weeklyPrice"],
  message: "A weekly price can only be added to a plan that bills monthly",
});
export type PlanPricesInput = z.infer<typeof planPricesSchema>;

/** The weekly price for a new listing: null for none, undefined when it isn't allowed. */
export function newListingWeeklyPrice(input: {
  weeklyPrice?: number; recurringInterval?: string; hasPackages: boolean;
}): number | null | undefined {
  if (input.weeklyPrice === undefined) return null;
  if (input.recurringInterval !== "monthly" || input.hasPackages) return undefined;
  const parsed = price("a weekly price").safeParse(input.weeklyPrice);
  return parsed.success ? parsed.data : undefined;
}
