"use client";

import { BadgeCheck } from "lucide-react";
import { createBadgeLookup } from "@/components/ui/badge-lookup";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/** The badges table is public-read and tiny. */
const useFounderNumber = createBadgeLookup("founder-badge", async (ids) => {
  const { data, error } = await createClient().from("nexgigs_founder_badges").select("user_id, founder_number").in("user_id", ids);
  if (error) throw new Error(error.message);
  return new Map(data.map((row) => [row.user_id, row.founder_number]));
});

interface FounderBadgeProps {
  userId: string | null | undefined;
  /** "sm" for cards and message lists; "md" next to a name on a profile or shop. */
  size?: "sm" | "md";
  className?: string;
}

/** "Founder #12" next to a name, for the first 100 Milwaukee founders. Renders nothing for everyone else. */
export function FounderBadge({ userId, size = "sm", className }: FounderBadgeProps) {
  const number = useFounderNumber(userId);
  if (number === null) return null;
  return (
    <span
      title={`Founding member #${number} of the first 100 in Milwaukee`}
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-brand-orange/10 text-accent-ink font-semibold whitespace-nowrap align-middle",
        size === "sm" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-xs",
        className,
      )}
    >
      <BadgeCheck className={size === "sm" ? "w-3 h-3" : "w-3.5 h-3.5"} aria-hidden />
      Founder #{number}
    </span>
  );
}
