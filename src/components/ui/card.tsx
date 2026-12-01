import { type HTMLAttributes, forwardRef } from "react";
import { cn } from "@/lib/utils";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Adds a hover border for cards that are links or buttons. */
  interactive?: boolean;
  /** `none` when the card holds an edge-to-edge image or its own sections. */
  padding?: "none" | "sm" | "md";
}

const PADDING = { none: "", sm: "p-4", md: "p-4 sm:p-6" } as const;

const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ className, interactive = false, padding = "md", ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "rounded-card border border-line bg-card shadow-card",
        PADDING[padding],
        interactive && "transition-colors hover:border-line-strong",
        className,
      )}
      {...props}
    />
  ),
);
Card.displayName = "Card";

function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn("text-base font-semibold text-foreground", className)} {...props} />;
}

function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("mt-1 text-sm leading-6 text-fg-muted", className)} {...props} />;
}

export { Card, CardDescription, CardTitle };
