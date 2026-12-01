import { type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface StickyActionBarProps {
  /** What the action costs or gives, e.g. the all-in total. */
  summary?: ReactNode;
  /** The primary button (and at most one secondary). */
  children: ReactNode;
  /** False on pages without the app's mobile tab bar, e.g. public storefronts. */
  aboveTabBar?: boolean;
  className?: string;
}

/**
 * Keeps the buy or book button in reach on phones. Fixed above the mobile tab
 * bar; on larger screens it sits in the page flow where it is placed.
 *
 * Pages using it should add `pb-28 sm:pb-0` to their content so the bar never
 * covers the last lines.
 */
export function StickyActionBar({ summary, children, aboveTabBar = true, className }: StickyActionBarProps) {
  return (
    <div
      className={cn(
        "fixed inset-x-0 z-40 border-t border-line bg-surface-raised/95 px-4 py-3 shadow-pop backdrop-blur",
        // --tabbar-h is the app's mobile tab bar height (globals.css).
        aboveTabBar ? "bottom-[calc(var(--tabbar-h)+env(safe-area-inset-bottom))]" : "bottom-0 pb-safe",
        "sm:static sm:z-auto sm:rounded-card sm:border sm:bg-card sm:p-4 sm:shadow-card sm:backdrop-blur-none",
        className,
      )}
    >
      <div className="mx-auto flex max-w-page items-center gap-3">
        {summary && <div className="min-w-0 flex-1">{summary}</div>}
        <div className={cn("flex shrink-0 items-center gap-2", !summary && "flex-1 [&>*]:flex-1")}>{children}</div>
      </div>
    </div>
  );
}
