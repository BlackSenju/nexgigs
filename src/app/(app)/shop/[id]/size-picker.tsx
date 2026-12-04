"use client";

import { cn } from "@/lib/utils";
import { sizeSoldOut, type SizeOption } from "@/lib/shop-sizes";

/** Few enough left to say so. */
const LOW_STOCK = 3;

/** The buyer picks one size; sold-out sizes stay visible but can't be picked. */
export function SizePicker({ sizes, selected, onSelect }: {
  sizes: readonly SizeOption[];
  selected: string | null;
  onSelect: (label: string) => void;
}) {
  const chosen = sizes.find((size) => size.label === selected) ?? null;
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-foreground">
        Size{chosen && <span className="font-normal text-fg-muted">: {chosen.label}</span>}
      </legend>
      <div className="flex flex-wrap gap-2">
        {sizes.map((size) => {
          const soldOut = sizeSoldOut(size);
          const isSelected = size.label === selected;
          return (
            <button
              key={size.label}
              type="button"
              aria-pressed={isSelected}
              disabled={soldOut}
              onClick={() => onSelect(size.label)}
              className={cn(
                "min-h-11 min-w-12 rounded-control border px-3 text-sm font-medium transition-colors",
                isSelected
                  ? "border-foreground bg-surface-raised text-foreground"
                  : "border-line-strong text-fg-muted hover:border-fg-subtle hover:text-foreground",
                soldOut && "cursor-not-allowed text-fg-subtle line-through opacity-60 hover:border-line-strong hover:text-fg-subtle",
              )}
            >
              {size.label}
              {soldOut && <span className="sr-only"> (sold out)</span>}
            </button>
          );
        })}
      </div>
      {chosen && chosen.stock !== null && chosen.stock > 0 && chosen.stock <= LOW_STOCK && (
        <p className="mt-2 text-xs text-fg-muted">Only {chosen.stock} left in {chosen.label}.</p>
      )}
    </fieldset>
  );
}
