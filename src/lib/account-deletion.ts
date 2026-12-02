/**
 * Closing a shop and deleting an account: what blocks a deletion, how each
 * blocker is shown, and the dates. Shared by the settings page, the server
 * actions and the daily erase job. The rules themselves live in the database
 * (supabase/migrations/20261212000000_close_shop_and_account_deletion.sql).
 */

/** Days between asking to delete and the account being erased. */
export const DELETION_GRACE_DAYS = 30;

/** What the member types to confirm they want their account deleted. */
export const DELETE_CONFIRM_WORD = "DELETE";

export const BLOCKER_KINDS = ["admin", "sell", "buy", "dispute", "refund", "gig"] as const;
export type BlockerKind = (typeof BLOCKER_KINDS)[number];

export interface Blocker {
  kind: BlockerKind;
  id: string;
  title: string | null;
}

/** What the member sees for each blocker: what to do, and where to do it. */
export function describeBlocker(blocker: Blocker): { text: string; href: string | null } {
  const item = blocker.title ? `“${blocker.title}”` : "an order";
  switch (blocker.kind) {
    case "admin":
      return { text: "Admin accounts can't be deleted here. Ask another admin to remove your admin access first.", href: null };
    case "sell":
      return { text: `Hand over ${item} or cancel and refund it.`, href: `/orders/${blocker.id}` };
    case "buy":
      return { text: `${item[0].toUpperCase()}${item.slice(1)} hasn't reached you yet. Wait for it, or ask the seller to cancel it.`, href: `/orders/${blocker.id}` };
    case "dispute":
      return { text: "A card dispute on one of your orders is still open. It has to be settled first.", href: `/orders/${blocker.id}` };
    case "refund":
      return { text: "A refund on one of your orders hasn't gone through yet.", href: `/orders/${blocker.id}` };
    case "gig":
      return {
        text: `Finish or cancel the hired gig${blocker.title ? ` “${blocker.title}”` : ""}, and make sure it's paid.`,
        href: "/gigs",
      };
  }
}

/** The blockers the database returned, keeping only well-formed ones. */
export function parseBlockers(value: unknown): Blocker[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const { kind, id, title } = entry as Record<string, unknown>;
    if (typeof kind !== "string" || !(BLOCKER_KINDS as readonly string[]).includes(kind)) return [];
    if (typeof id !== "string") return [];
    return [{ kind: kind as BlockerKind, id, title: typeof title === "string" ? title : null }];
  });
}

/** "January 3, 2027", in US time, for pages and emails. */
export function formatDeletionDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "long", day: "numeric", year: "numeric", timeZone: "America/Chicago",
  });
}

/** What an admin sees for each clean-up step that failed after an erase (see lib/account-erasure.ts). */
export const CLEANUP_STEP_LABELS: Record<string, string> = {
  files: "Uploaded photos weren't all removed",
  plan: "The paid plan wasn't cancelled in Stripe",
  founder: "The Founding member badge wasn't taken off",
  signIn: "The sign-in wasn't removed",
  audit: "The erase wasn't written to the audit log",
};
