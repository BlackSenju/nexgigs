// Where a notification takes you when you tap it. Every link a notification
// stores must pass isSafeNotificationLink, or tapping it does nothing.

/**
 * First-party routes a notification may open. The `link` value lives in
 * Supabase and could be set by a compromised account or a future RLS gap,
 * so it's treated as untrusted: anything outside these is ignored.
 * Add a prefix here whenever a new sender links somewhere new.
 */
export const NOTIFICATION_LINK_PREFIXES = [
  "/dashboard",
  "/jobs",
  "/gigs",
  "/messages",
  "/orders",
  "/profile",
  "/shop",
  "/notifications",
  "/applications",
  "/business",
  "/onboarding",
  "/verify",
  "/settings",
  "/support",
  "/subscription",
  "/saved",
] as const;

/**
 * Only same-site paths under an allowed prefix. Refuses absolute URLs,
 * protocol-relative (`//evil.com`) and backslash tricks, `javascript:` and
 * anything with control characters.
 */
export function isSafeNotificationLink(link: unknown): link is string {
  if (typeof link !== "string" || link.length === 0 || link.length > 500) return false;
  if (!link.startsWith("/") || link.startsWith("//") || link.includes("\\")) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(link)) return false;
  return NOTIFICATION_LINK_PREFIXES.some(
    (p) => link === p || link.startsWith(`${p}/`) || link.startsWith(`${p}?`) || link.startsWith(`${p}#`),
  );
}

/**
 * The parts of the order page a notification can open straight onto: the id
 * of each section's heading. If a section isn't shown (say the order is on
 * hold), the page opens at the top, where the status says why.
 */
export const ORDER_SECTIONS = {
  /** The seller's buttons: mark delivered, refund, cancel. */
  actions: "seller-actions",
  /** The refunds list, including any that didn't go through. */
  refunds: "order-refunds",
  /** The buyer's review of the order. */
  review: "order-review",
} as const;

export type OrderSection = keyof typeof ORDER_SECTIONS;

/** `/orders/<id>`, opened at the part of the page the person needs. */
export function orderLink(orderId: string, section?: OrderSection): string {
  const path = `/orders/${encodeURIComponent(orderId)}`;
  return section ? `${path}#${ORDER_SECTIONS[section]}` : path;
}
