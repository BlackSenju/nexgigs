import { type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: string;
  description?: ReactNode;
  /** Buttons that act on the whole page, top right. */
  actions?: ReactNode;
  className?: string;
}

/** The title block every app page starts with. */
export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <header className={cn("mb-6 flex flex-wrap items-start justify-between gap-4 sm:mb-8", className)}>
      <div className="min-w-0">
        <h1 className="page-title">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-sm leading-6 text-fg-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** The standard page width and padding, so screens line up with each other. */
export function PageContainer({
  width = "page",
  className,
  children,
}: { width?: "narrow" | "page"; className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "mx-auto px-4 py-6 sm:px-8 sm:py-10",
        width === "narrow" ? "max-w-2xl" : "max-w-page",
        className,
      )}
    >
      {children}
    </div>
  );
}
