import { type LucideIcon } from "lucide-react";
import { type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  /** Says plainly why it's empty and what would change that. */
  description?: ReactNode;
  /** The one thing to do next, usually a `ButtonLink`. */
  action?: ReactNode;
  /** Use h2 under a page title, h3 inside a section. */
  headingLevel?: "h2" | "h3";
  className?: string;
}

/**
 * Shown when there is honestly nothing to list. It never pads the page with
 * sample content; it invites the visitor to be the first.
 */
export function EmptyState({
  icon: Icon, title, description, action, headingLevel: Heading = "h2", className,
}: EmptyStateProps) {
  return (
    <div className={cn("mx-auto flex max-w-md flex-col items-center px-4 py-14 text-center", className)}>
      {Icon && (
        <span className="mb-4 grid h-12 w-12 place-items-center rounded-full border border-line bg-card">
          <Icon aria-hidden="true" className="h-5 w-5 text-fg-subtle" />
        </span>
      )}
      <Heading className="text-lg font-semibold text-foreground">{title}</Heading>
      {description && <p className="mt-2 text-sm leading-6 text-fg-muted">{description}</p>}
      {action && <div className="mt-6 flex flex-wrap justify-center gap-3">{action}</div>}
    </div>
  );
}
