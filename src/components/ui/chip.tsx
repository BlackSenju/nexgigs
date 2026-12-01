"use client";

import { type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  selected?: boolean;
}

/** A filter toggle. Tall enough to tap comfortably (40px). */
export function Chip({ selected = false, className, ...props }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        "inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-medium transition-colors",
        selected
          ? "border-foreground bg-foreground text-background"
          : "border-line-strong text-fg-muted hover:border-fg-subtle hover:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

interface ChipGroupProps<K extends string> {
  /** Announced to screen readers, e.g. "Category". */
  label: string;
  options: readonly { key: K; label: ReactNode }[];
  active: K;
  onSelect: (key: K) => void;
  /** One scrolling row (default) or wrap onto several lines. */
  wrap?: boolean;
  className?: string;
}

/** A row of chips where exactly one is selected. */
export function ChipGroup<K extends string>({
  label, options, active, onSelect, wrap = false, className,
}: ChipGroupProps<K>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "flex gap-2",
        wrap ? "flex-wrap" : "scrollbar-none -mx-4 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0",
        className,
      )}
    >
      {options.map((option) => (
        <Chip key={option.key || "all"} selected={active === option.key} onClick={() => onSelect(option.key)}>
          {option.label}
        </Chip>
      ))}
    </div>
  );
}
