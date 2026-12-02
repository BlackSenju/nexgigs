import Link from "next/link";
import { Loader2 } from "lucide-react";
import { type ButtonHTMLAttributes, type ComponentProps, forwardRef } from "react";
import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

// `gap-2` spaces an icon from its label. Icons written before the gap existed
// carry their own margin (`mr-2`); `[&>svg]:mx-0` cancels it so they don't double up.
const BASE =
  "inline-flex items-center justify-center gap-2 [&>svg]:mx-0 [&>svg]:shrink-0 rounded-control font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50";

const VARIANTS: Record<ButtonVariant, string> = {
  // The one filled orange control on a screen: the thing we want people to do.
  primary: "bg-accent text-accent-fg hover:bg-accent-hover active:bg-accent-press",
  secondary: "bg-surface-raised text-foreground hover:bg-surface-hover active:bg-line-strong",
  outline: "border border-line-strong text-foreground hover:border-fg-subtle hover:bg-card active:bg-surface-raised",
  ghost: "text-fg-muted hover:bg-card hover:text-foreground",
  danger: "bg-danger-solid text-white hover:bg-danger-solid/90 active:bg-danger-solid/80",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3 text-sm",
  md: "min-h-11 px-4 text-sm",
  lg: "min-h-12 px-5 text-base",
};

/** The button look as class names, for elements that aren't a `<button>`. */
export function buttonClasses({
  variant = "primary",
  size = "md",
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner and blocks clicks while work is in flight. */
  loading?: boolean;
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, loading = false, disabled, children, ...props }, ref) => (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, className })}
      {...props}
    >
      {loading && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  ),
);
Button.displayName = "Button";

/** A link that looks like a button. Use this instead of a button inside a link. */
function ButtonLink({
  variant,
  size,
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <Link className={buttonClasses({ variant, size, className })} {...props} />;
}

export { Button, ButtonLink };
