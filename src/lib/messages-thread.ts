// Pure helpers for the messages page, kept apart so they can be tested.

/**
 * Links into the messages page: ?to=<member id> from a profile, listing or
 * storefront; ?conversation=<id> from a message email; ?order=<order id>
 * from an order page. A plan with a weekly and a monthly price adds
 * &plan=<listing id>&billing=weekly|monthly to ?to=.
 */
export interface MessagesLink {
  to?: string;
  conversation?: string;
  order?: string;
  plan?: string;
  billing?: string;
}

const LINK_KEYS = ["to", "conversation", "order", "plan", "billing"] as const;

/**
 * Reads the link from the address query (window.location.search). The page
 * is prerendered, so a searchParams prop would be frozen to {} on deploy;
 * the address is the only place the link survives. The ids are checked
 * again by the server actions that use them.
 */
export function readMessagesLink(search: string): MessagesLink {
  const params = new URLSearchParams(search);
  const link: MessagesLink = {};
  for (const key of LINK_KEYS) {
    const value = params.get(key)?.trim();
    if (value) link[key] = value;
  }
  return link;
}

export interface ThreadMessage {
  id: string;
  created_at: string;
}

/**
 * The thread with one more message, in time order. A message can arrive
 * twice (the send result and Realtime) or out of order, so a known id
 * returns the same list and nothing is changed in place.
 */
export function withMessage<T extends ThreadMessage>(list: readonly T[], message: T | null | undefined): readonly T[] {
  if (!message?.id || list.some((m) => m.id === message.id)) return list;
  return [...list, message].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}
