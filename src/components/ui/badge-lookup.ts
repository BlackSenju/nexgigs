"use client";

import { useEffect, useState } from "react";

/** PostgREST puts the ids in the URL, so keep each request well short of URL limits. */
const BATCH = 100;

/**
 * A badge looked up by account id. Every badge on a page (a feed of 30 gig
 * cards, say) joins one query, so no page query has to change shape to show
 * it. `load` returns a value for the accounts that have the badge; the rest
 * are remembered as having none. If it throws, they're tried again on the
 * next page: no badge is better than a broken card.
 */
export function createBadgeLookup<T>(name: string, load: (ids: string[]) => Promise<ReadonlyMap<string, T>>) {
  const known = new Map<string, T | null>();
  const waiting = new Set<string>();
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  async function flush(): Promise<void> {
    timer = null;
    const ids = Array.from(waiting);
    waiting.clear();
    for (let i = 0; i < ids.length; i += BATCH) {
      const chunk = ids.slice(i, i + BATCH);
      try {
        const found = await load(chunk);
        for (const id of chunk) known.set(id, found.get(id) ?? null);
      } catch (error) {
        console.error(`[${name}]`, error instanceof Error ? error.message : error);
      }
    }
    listeners.forEach((notify) => notify());
  }

  function request(id: string): void {
    if (known.has(id) || waiting.has(id)) return;
    waiting.add(id);
    if (!timer) timer = setTimeout(flush, 0);
  }

  return function useBadge(userId: string | null | undefined): T | null {
    const [value, setValue] = useState<T | null>(() => (userId ? known.get(userId) ?? null : null));
    useEffect(() => {
      if (!userId) return;
      const update = () => setValue(known.get(userId) ?? null);
      listeners.add(update);
      request(userId);
      update();
      return () => { listeners.delete(update); };
    }, [userId]);
    return value;
  };
}
