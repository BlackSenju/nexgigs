"use client";

import Link from "next/link";
import { ArrowLeft, ChevronRight, Lock } from "lucide-react";
import { type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { Option } from "./sell-config";

const STEP_COUNT = 3;

/** The title block every step of the wizard starts with. */
export function StepHeader({ step, name, title, description }: {
  /** Zero-based. */
  step: number;
  name: string;
  title: string;
  description?: ReactNode;
}) {
  return (
    <header className="mb-6">
      <p className="eyebrow">Step {step + 1} of {STEP_COUNT} · {name}</p>
      <h1 className="page-title mt-2">{title}</h1>
      {description && <p className="mt-2 text-sm leading-6 text-fg-muted">{description}</p>}
      <div aria-hidden="true" className="mt-4 flex gap-2">
        {Array.from({ length: STEP_COUNT }, (_, index) => (
          <span key={index} className={cn("h-1 flex-1 rounded-full", index <= step ? "bg-foreground" : "bg-line-strong")} />
        ))}
      </div>
    </header>
  );
}

/** Goes to the previous step. Looks like the page's back button and sits in its place. */
export function StepBackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-4 inline-flex min-h-9 items-center gap-1.5 rounded text-sm font-medium text-fg-muted transition-colors hover:text-foreground"
    >
      <ArrowLeft aria-hidden="true" className="h-4 w-4" />
      {label}
    </button>
  );
}

/** A group of related fields under a heading. Sections are divided by a hairline. */
export function FormSection({ title, optional = false, description, children }: {
  title: string;
  optional?: boolean;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-4 border-t border-line pt-8 first:border-t-0 first:pt-0">
      <div>
        <h2 className="section-title">
          {title}
          {optional && <span className="ml-2 text-sm font-normal tracking-normal text-fg-subtle">Optional</span>}
        </h2>
        {description && <p className="mt-1 text-sm leading-6 text-fg-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

interface ChoiceButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  selected: boolean;
  description?: string;
}

/** One option in a set of choices. The selected one is outlined, never orange. */
export function ChoiceButton({ selected, description, className, children, ...props }: ChoiceButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        "min-h-11 rounded-control border px-4 py-2.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        description ? "text-left" : "text-center",
        selected
          ? "border-foreground bg-surface-raised text-foreground"
          : "border-line-strong text-fg-muted hover:border-fg-subtle hover:text-foreground",
        className,
      )}
      {...props}
    >
      <span className="block">{children}</span>
      {description && <span className="mt-0.5 block text-xs font-normal leading-5 text-fg-muted">{description}</span>}
    </button>
  );
}

const LAYOUTS = {
  /** Short options side by side, wrapping as needed. */
  wrap: "flex flex-wrap gap-2",
  /** Equal columns: one on phones, three from tablet up. */
  columns: "grid gap-2 sm:grid-cols-3",
} as const;

/** The question a set of choices answers, with the choices under it. */
export function ChoiceFieldset({ label, optional = false, layout = "wrap", hint, children }: {
  label: string;
  optional?: boolean;
  layout?: keyof typeof LAYOUTS;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="field-label mb-2">
        {label}
        {optional && <span className="ml-1.5 font-normal text-fg-subtle">(optional)</span>}
      </legend>
      <div className={LAYOUTS[layout]}>{children}</div>
      {hint && <p className="mt-2 text-xs leading-5 text-fg-subtle">{hint}</p>}
    </fieldset>
  );
}

/** A set of choices where one is picked. */
export function ChoiceGroup({ label, options, value, onChange, layout, hint }: {
  label: string;
  options: readonly Option[];
  value: string;
  onChange: (value: string) => void;
  layout?: keyof typeof LAYOUTS;
  hint?: ReactNode;
}) {
  return (
    <ChoiceFieldset label={label} layout={layout} hint={hint}>
      {options.map((option) => (
        <ChoiceButton
          key={option.value}
          selected={value === option.value}
          description={option.description}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </ChoiceButton>
      ))}
    </ChoiceFieldset>
  );
}

/** A checkbox with its label, tall enough to tap. */
export function CheckboxField({ checked, onChange, children }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm leading-6 text-foreground">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 shrink-0 accent-accent"
      />
      <span>{children}</span>
    </label>
  );
}

/** A feature that needs a paid plan: the whole row links to the plans page. */
export function ProLockedLink({ title, description }: { title: string; description: string }) {
  return (
    <Link
      href="/subscription"
      className="flex items-center gap-3 rounded-card border border-line bg-card p-4 transition-colors hover:border-line-strong"
    >
      <Lock aria-hidden="true" className="h-5 w-5 shrink-0 text-fg-muted" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-foreground">{title}</span>
        <span className="block text-xs leading-5 text-fg-muted">{description}</span>
      </span>
      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-subtle" />
    </Link>
  );
}

/** The "Pro members can…" line under a field that is limited on the free plan. */
export function ProNote({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs leading-5 text-fg-subtle">
      <Link href="/subscription" className="rounded font-medium text-fg-muted underline underline-offset-2 hover:text-foreground">
        Pro members
      </Link>{" "}
      {children}
    </p>
  );
}

/** The row of buttons that ends a step: back on the left, the forward action on the right. */
export function StepActions({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-3 border-t border-line pt-6">
      <div className="flex flex-col-reverse gap-3 sm:flex-row">{children}</div>
      {note && <p className="text-xs leading-5 text-fg-subtle">{note}</p>}
    </div>
  );
}
