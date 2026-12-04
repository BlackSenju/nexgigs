"use client";

import Link from "next/link";
import { type ButtonHTMLAttributes, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The chip look. Tall enough to tap comfortably (40px). */
function chipClasses(selected: boolean, className?: string) {
  return cn(
    "inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-offset-0",
    selected
      ? "border-foreground bg-foreground text-background"
      : "border-line-strong text-fg-muted hover:border-fg-subtle hover:text-foreground",
    className,
  );
}

interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  selected?: boolean;
}

/** A filter toggle. */
export function Chip({ selected = false, className, ...props }: ChipProps) {
  return <button type="button" aria-pressed={selected} className={chipClasses(selected, className)} {...props} />;
}

/** A chip that goes somewhere, e.g. a category shortcut on the home page. */
export function ChipLink({
  selected = false,
  className,
  ...props
}: ComponentProps<typeof Link> & { selected?: boolean }) {
  return <Link aria-current={selected ? "page" : undefined} className={chipClasses(selected, className)} {...props} />;
}

/** The row chips sit in: one scrolling line on phones, wrapping on larger screens. */
export function ChipRow({ className, children, ...props }: ComponentProps<"div">) {
  return (
    <div
      // The vertical padding keeps focus rings from being clipped by the scroll area.
      className={cn("scrollbar-none -mx-4 -my-1 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0", className)}
      {...props}
    >
      {children}
    </div>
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
  const chips = options.map((option) => (
    <Chip key={option.key || "all"} selected={active === option.key} onClick={() => onSelect(option.key)}>
      {option.label}
    </Chip>
  ));
  return wrap
    ? <div role="group" aria-label={label} className={cn("flex flex-wrap gap-2", className)}>{chips}</div>
    : <ChipRow role="group" aria-label={label} className={className}>{chips}</ChipRow>;
}
