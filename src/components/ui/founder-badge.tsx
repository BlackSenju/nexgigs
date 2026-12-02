"use client";

import { useEffect, useState } from "react";
import { BadgeCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/*
 * Founding member badges, looked up by account id. Every badge on a page
 * (a feed of 30 gig cards, say) joins one query, so no page query has to
 * change shape to show it. The badges table is public-read and tiny.
 */

const known = new Map<string, number | null>();
const waiting = new Set<string>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
/** PostgREST puts the ids in the URL, so keep each request well short of URL limits. */
const BATCH = 100;

async function flush(): Promise<void> {
  timer = null;
  const ids = Array.from(waiting);
  waiting.clear();
  const supabase = createClient();
  for (let i = 0; i < ids.length; i += BATCH) {
    const chunk = ids.slice(i, i + BATCH);
    const { data, error } = await supabase.from("nexgigs_founder_badges").select("user_id, founder_number").in("user_id", chunk);
    if (error) {
      // No badge is better than a broken card; try again on the next page.
      console.error("[founder-badge]", error.message);
      continue;
    }
    for (const id of chunk) known.set(id, null);
    for (const row of data ?? []) known.set(row.user_id, row.founder_number);
  }
  listeners.forEach((notify) => notify());
}

function request(id: string): void {
  if (known.has(id) || waiting.has(id)) return;
  waiting.add(id);
  if (!timer) timer = setTimeout(flush, 0);
}

function useFounderNumber(userId: string | null | undefined): number | null {
  const [number, setNumber] = useState<number | null>(() => (userId ? known.get(userId) ?? null : null));
  useEffect(() => {
    if (!userId) return;
    const update = () => setNumber(known.get(userId) ?? null);
    listeners.add(update);
    request(userId);
    update();
    return () => { listeners.delete(update); };
  }, [userId]);
  return number;
}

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
        "inline-flex items-center gap-1 rounded-full bg-brand-orange/10 text-brand-orange font-semibold whitespace-nowrap align-middle",
        size === "sm" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-xs",
        className,
      )}
    >
      <BadgeCheck className={size === "sm" ? "w-3 h-3" : "w-3.5 h-3.5"} aria-hidden />
      Founder #{number}
    </span>
  );
}
