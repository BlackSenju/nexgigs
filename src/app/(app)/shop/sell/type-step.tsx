"use client";

import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { LISTING_TYPES } from "./sell-config";

/** Step 1: what kind of listing this is. Picking one moves straight on to the details. */
export function TypeStep({ selected, onSelect }: { selected: string; onSelect: (key: string) => void }) {
  return (
    <div className="space-y-3">
      {LISTING_TYPES.map((type) => {
        const isSelected = selected === type.key;
        return (
          <button
            key={type.key}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelect(type.key)}
            className={cn(
              "flex w-full items-center gap-4 rounded-card border p-4 text-left transition-colors",
              isSelected ? "border-foreground bg-surface-raised" : "border-line bg-card hover:border-line-strong",
            )}
          >
            <type.icon aria-hidden="true" className="h-6 w-6 shrink-0 text-fg-muted" />
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold text-foreground">{type.label}</span>
              <span className="block text-sm leading-6 text-fg-muted">{type.desc}</span>
            </span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-subtle" />
          </button>
        );
      })}
    </div>
  );
}
