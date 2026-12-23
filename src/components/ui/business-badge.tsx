"use client";

import { Building2 } from "lucide-react";
import { createBadgeLookup } from "@/components/ui/badge-lookup";
import { isBusinessPlan } from "@/lib/ai-limits";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/** Active plans are public (20261204000000), so a visitor can see this too. */
const useIsBusiness = createBadgeLookup("business-badge", async (ids) => {
  const { data, error } = await createClient().from("nexgigs_subscriptions").select("user_id, tier")
    .in("user_id", ids).eq("status", "active");
  if (error) throw new Error(error.message);
  return new Map(data.filter((row) => isBusinessPlan(row.tier)).map((row) => [String(row.user_id), true]));
});

/**
 * "Business" next to the name on a listing, for members on a business plan.
 * It names the plan, and says nothing about anyone being checked or verified.
 */
export function BusinessBadge({ userId, className }: { userId: string | null | undefined; className?: string }) {
  if (!useIsBusiness(userId)) return null;
  return (
    <span
      title="On a NexGigs business plan"
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-line-strong bg-surface-raised px-1.5 py-0.5 align-middle text-[10px] font-semibold text-fg-muted",
        className,
      )}
    >
      <Building2 aria-hidden="true" className="h-3 w-3" />
      Business
    </span>
  );
}
