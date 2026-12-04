import { cn } from "@/lib/utils";

const whole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** "$25" for round amounts, "$24.50" otherwise. */
export function formatDollars(amount: number): string {
  if (!Number.isFinite(amount)) return "";
  return Number.isInteger(amount) ? whole.format(amount) : exact.format(amount);
}

interface PriceProps {
  /** Dollars, as listings store them. */
  amount: number;
  /** "/hr", "/mo". */
  suffix?: string;
  size?: "md" | "lg" | "xl";
  className?: string;
}

const SIZES = { md: "text-base", lg: "text-xl", xl: "text-3xl" } as const;

/** A price. Always white and bold, so it is the first thing read after the photo. */
export function Price({ amount, suffix, size = "md", className }: PriceProps) {
  return (
    <span className={cn("font-bold tabular-nums tracking-tight text-foreground", SIZES[size], className)}>
      {formatDollars(amount)}
      {suffix && <span className="ml-0.5 text-sm font-medium text-fg-muted">{suffix}</span>}
    </span>
  );
}
