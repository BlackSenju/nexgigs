// Remembers the page someone was on when they left to sign in with Google or
// to confirm their email, so the auth return page can take them back to it.
// It lives in this browser rather than in the return address, because
// Supabase only accepts return addresses on its Redirect URLs list.

import { AFTER_SIGN_IN, safeNextPath } from "@/lib/route-access";

const KEY = "nexgigs_after_auth";
/** Long enough to find a confirmation email, short enough that an old visit doesn't steer a new one. */
const MAX_AGE_MS = 60 * 60 * 1000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** localStorage, or null where the browser blocks it. */
function browserStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Saves where to go after signing in. Home, or anything unsafe, clears an earlier one. */
export function rememberNextPath(next: unknown, store: Store | null = browserStore(), now = Date.now()): void {
  const path = safeNextPath(next);
  try {
    if (path === AFTER_SIGN_IN) store?.removeItem(KEY);
    else store?.setItem(KEY, JSON.stringify({ path, at: now }));
  } catch {
    // Storage full or blocked: they land on home, as before.
  }
}

/** The saved page, once: reading it clears it. Home when there is none or it's too old. */
export function takeNextPath(store: Store | null = browserStore(), now = Date.now()): string {
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return AFTER_SIGN_IN;
    store?.removeItem(KEY);
    const saved = JSON.parse(raw) as { path?: unknown; at?: unknown } | null;
    const age = now - Number(saved?.at);
    return age >= 0 && age <= MAX_AGE_MS ? safeNextPath(saved?.path) : AFTER_SIGN_IN;
  } catch {
    return AFTER_SIGN_IN;
  }
}
