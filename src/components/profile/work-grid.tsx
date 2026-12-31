import { type ReactNode } from "react";
import { Image as ImageIcon, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type WorkItem = { id: string; title: string; mediaUrl: string | null; isVideo: boolean };

/** One row from `nexgigs_portfolio` as a tile shows it. */
export function toWorkItem(row: Record<string, unknown>): WorkItem {
  return {
    id: String(row.id),
    title: typeof row.title === "string" ? row.title.trim() : "",
    mediaUrl: typeof row.media_url === "string" && row.media_url ? row.media_url : null,
    isVideo: row.media_type === "video",
  };
}

export const WORK_TILE = "relative aspect-square overflow-hidden rounded-control bg-surface-raised";

interface WorkGridProps {
  items: readonly WorkItem[];
  /** The owner's view: each tile gets a delete button. */
  onDelete?: (item: WorkItem) => void;
  /** Extra tiles shown first, each an `<li>` (the owner's "Add work" tile). */
  children?: ReactNode;
  className?: string;
}

/** Photos and videos of a member's work, three to a row. */
export function WorkGrid({ items, onDelete, children, className }: WorkGridProps) {
  return (
    <ul className={cn("grid grid-cols-3 gap-1 sm:gap-2", className)}>
      {children}
      {items.map((item) => {
        const name = item.title || "Portfolio item";
        return (
          <li key={item.id} className={WORK_TILE}>
            {!item.mediaUrl ? (
              <span className="grid h-full w-full place-items-center">
                <ImageIcon aria-hidden="true" className="h-6 w-6 text-fg-subtle" />
              </span>
            ) : item.isVideo ? (
              <video src={item.mediaUrl} controls preload="metadata" aria-label={name} className="h-full w-full object-cover" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.mediaUrl} alt={item.title ? "" : name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
            )}
            {item.title && (
              // A video's title sits at the top, clear of its play controls.
              <span
                className={cn(
                  "absolute inset-x-0 truncate bg-background/85 px-2 py-1 text-xs text-foreground",
                  item.isVideo ? "top-0" : "bottom-0",
                  item.isVideo && onDelete && "pr-11",
                )}
              >
                {item.title}
              </span>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(item)}
                aria-label={`Delete ${name}`}
                className="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-full bg-background/85 text-fg-muted transition-colors hover:text-danger"
              >
                <Trash2 aria-hidden="true" className="h-4 w-4" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
