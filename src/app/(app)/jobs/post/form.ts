import { formatDollars } from "@/components/ui/price";
import type { PriceRange } from "@/lib/listing-draft-rules";

/** What the post-a-gig form collects. Sent as-is to `createJob`. */
export interface GigForm {
  category: string;
  title: string;
  description: string;
  jobType: string;
  durationType: string;
  city: string;
  state: string;
  zipCode: string;
  neighborhood: string;
  pricingType: string;
  price: string;
  priceMin: string;
  priceMax: string;
  hourlyRate: string;
  isUrgent: boolean;
  isRemote: boolean;
  requiresLicense: boolean;
  teamSizeNeeded: string;
  startDate: string;
  /** The listing helper's budget range, shown on the pricing step as a suggestion. Never sent to `createJob`. */
  suggestedRange?: PriceRange | null;
}

export type UpdateForm = (updates: Partial<GigForm>) => void;

export const INITIAL_FORM: GigForm = {
  category: "",
  title: "",
  description: "",
  jobType: "task",
  durationType: "One-time",
  city: "Milwaukee",
  state: "WI",
  zipCode: "",
  neighborhood: "",
  pricingType: "fixed",
  price: "",
  priceMin: "",
  priceMax: "",
  hourlyRate: "",
  isUrgent: false,
  isRemote: false,
  requiresLicense: false,
  teamSizeNeeded: "1",
  startDate: "",
};

export const STEPS = ["Category", "Details", "Location", "Pricing", "Review"] as const;

export const DURATION_TYPES = ["One-time", "Project", "Recurring"] as const;

export const PRICING_TYPES = [
  { key: "fixed", label: "Fixed price" },
  { key: "range", label: "Price range" },
  { key: "hourly", label: "Hourly rate" },
  { key: "open", label: "Open to bids" },
] as const;

const dollars = (value: string) => formatDollars(Number(value) || 0);

/** The budget as the poster entered it, e.g. "$75", "$50 – $150", "$25/hr". */
export function budgetLabel(form: GigForm): string {
  if (form.pricingType === "fixed") return dollars(form.price);
  if (form.pricingType === "range") return `${dollars(form.priceMin)} – ${dollars(form.priceMax)}`;
  if (form.pricingType === "hourly") return `${dollars(form.hourlyRate)}/hr`;
  return "Open to bids";
}

/**
 * The amounts for the kind of pay that is picked. One typed before switching
 * to another kind is left out: it would be saved without ever being shown.
 */
export function chosenPay(form: GigForm) {
  const amount = (type: string, value: string) => (form.pricingType === type && value ? Number(value) : undefined);
  return {
    price: amount("fixed", form.price),
    priceMin: amount("range", form.priceMin),
    priceMax: amount("range", form.priceMax),
    hourlyRate: amount("hourly", form.hourlyRate),
  };
}

/** "Bay View, Milwaukee, WI 53202", built from what the poster typed. */
export function locationLabel(form: GigForm): string {
  const place = [form.neighborhood, form.city, form.state].filter(Boolean).join(", ");
  return [place, form.zipCode].filter(Boolean).join(" ");
}

/** "Dec 5, 2026". A date with no time is read as that calendar day, not as UTC midnight. */
export function startDateLabel(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
