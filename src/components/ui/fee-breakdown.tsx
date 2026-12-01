import { feePercentLabel, sellerNet } from "@/lib/fees";
import { cn } from "@/lib/utils";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const format = (cents: number) => money.format(cents / 100);

interface FeeBreakdownProps {
  /** The listing price in whole cents, or null while the seller is typing. */
  itemsCents: number | null;
  /** Delivery or shipping the buyer pays on top, passed on to the seller. */
  passThroughCents?: number;
  /** The fee checkout charges, in basis points. Null hides the figures. */
  feeBps: number | null;
  /** What the pass-through line is called, e.g. "Shipping". */
  passThroughLabel?: string;
  className?: string;
}

/**
 * "You get $X after fees", shown to a seller before they publish a price.
 * Uses the same rule as the order ledger. If the fee can't be read it says
 * so instead of showing a number that might be wrong.
 */
export function FeeBreakdown({
  itemsCents, passThroughCents = 0, feeBps, passThroughLabel = "Delivery or shipping", className,
}: FeeBreakdownProps) {
  const net = itemsCents !== null && feeBps !== null
    ? sellerNet({ itemsCents, passThroughCents, feeBps })
    : null;

  if (feeBps === null) {
    return (
      <p className={cn("text-sm text-fg-muted", className)}>
        We couldn&apos;t load the current NexGigs fee. You&apos;ll see it on every order before any payout.
      </p>
    );
  }

  if (!net || net.itemsCents === 0) {
    return (
      <p className={cn("text-sm text-fg-muted", className)}>
        NexGigs keeps {feePercentLabel(feeBps)} of the item price when it sells. Enter a price to see what you get.
      </p>
    );
  }

  return (
    <dl className={cn("rounded-control border border-line bg-surface-raised p-4 text-sm", className)}>
      <div className="flex justify-between gap-4 text-fg-muted">
        <dt>Buyer pays for the item</dt>
        <dd className="tabular-nums">{format(net.itemsCents)}</dd>
      </div>
      {net.passThroughCents > 0 && (
        <div className="mt-1.5 flex justify-between gap-4 text-fg-muted">
          <dt>{passThroughLabel} (yours, no fee)</dt>
          <dd className="tabular-nums">{format(net.passThroughCents)}</dd>
        </div>
      )}
      <div className="mt-1.5 flex justify-between gap-4 text-fg-muted">
        <dt>NexGigs fee ({feePercentLabel(feeBps)})</dt>
        <dd className="tabular-nums">−{format(net.feeCents)}</dd>
      </div>
      <div className="mt-3 flex justify-between gap-4 border-t border-line pt-3 font-semibold text-foreground">
        <dt>You get</dt>
        <dd className="tabular-nums">{format(net.netCents)}</dd>
      </div>
      <p className="mt-2 text-xs text-fg-subtle">
        Paid to your bank by Stripe. Refunds and disputes change this amount.
      </p>
    </dl>
  );
}
