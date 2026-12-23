"use client";

import { Zap } from "lucide-react";
import { createBadgeLookup } from "@/components/ui/badge-lookup";
import { FIRST_BADGE_LEVEL, levelLabel } from "@/lib/levels";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/** Levels are public, so a visitor can see this too. */
const useLevel = createBadgeLookup("level-badge", async (ids) => {
  const { data, error } = await createClient().from("nexgigs_user_xp").select("user_id, current_level, level_title")
    .in("user_id", ids).gte("current_level", FIRST_BADGE_LEVEL);
  if (error) throw new Error(error.message);
  return new Map(data.map((row) => [String(row.user_id), levelLabel(Number(row.current_level), String(row.level_title))]));
});

interface LevelBadgeProps {
  userId: string | null | undefined;
  /** "sm" for cards and lists; "md" next to a name on a profile or shop. */
  size?: "sm" | "md";
  className?: string;
  /** The label, when the page already has it: shows at once, with no lookup to wait for. */
  label?: string;
}

/**
 * "Level 2 · Side Hustler" next to a name, from level 2 up. It says how
 * active someone has been, and nothing about anyone being checked or verified.
 */
export function LevelBadge({ userId, size = "sm", className, label: known }: LevelBadgeProps) {
  const found = useLevel(known ? null : userId);
  const label = known ?? found;
  if (!label) return null;
  return (
    <span
      title="Earned from finished gigs and reviews on NexGigs"
      className={cn(
        "inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full border border-line-strong bg-surface-raised align-middle font-semibold text-fg-muted",
        size === "sm" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-xs",
        className,
      )}
    >
      <Zap aria-hidden="true" className={cn("shrink-0", size === "sm" ? "h-3 w-3" : "h-3.5 w-3.5")} />
      <span className="truncate">{label}</span>
    </span>
  );
}
