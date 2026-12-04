import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface ChoiceCardProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  selected: boolean;
}

/** One option in a set of choices. The selected one is outlined, never orange. */
export function ChoiceCard({ selected, className, ...props }: ChoiceCardProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        "min-h-11 rounded-control border px-4 py-2.5 text-left text-sm font-medium transition-colors",
        selected
          ? "border-foreground bg-surface-raised text-foreground"
          : "border-line-strong text-fg-muted hover:border-fg-subtle hover:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

interface ChoiceGroupProps {
  /** The visible question the choices answer. Omit when a heading already asks it. */
  legend?: string;
  /** Read to screen readers when there is no visible legend. */
  label?: string;
  className?: string;
  children: ReactNode;
}

/** Groups choice cards under one question. */
export function ChoiceGroup({ legend, label, className, children }: ChoiceGroupProps) {
  return (
    <fieldset aria-label={legend ? undefined : label}>
      {legend && <legend className="field-label mb-1.5">{legend}</legend>}
      <div className={cn("grid gap-2", className)}>{children}</div>
    </fieldset>
  );
}

interface CheckRowProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  children: ReactNode;
}

/** A checkbox with its label, tall enough to tap. */
export function CheckRow({ children, className, ...props }: CheckRowProps) {
  return (
    <label className={cn("flex min-h-11 cursor-pointer items-center gap-3 text-sm text-foreground", className)}>
      <input type="checkbox" className="h-4 w-4 shrink-0 accent-accent" {...props} />
      <span className="flex items-center gap-2">{children}</span>
    </label>
  );
}
