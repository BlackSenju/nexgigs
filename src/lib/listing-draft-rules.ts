// The rules for the listing helper ("NexGigs Assistant" on the forms): what a
// member may send, and what a draft may say. The AI is told these rules in its
// prompt (listing-draft.ts); the checks here are the backstop, so a draft that
// breaks one is thrown away rather than shown. No AI and no database in here.

import { SERVICE_CATEGORIES } from "@/lib/constants";

/** Which form the draft is for: selling a shop item, or posting a gig. */
export type DraftKind = "shop" | "gig";

export interface PriceRange {
  low: number;
  high: number;
}

export interface ListingDraft {
  title: string;
  description: string;
  /** One of the site's categories, or "" when the AI's pick isn't one, so the member chooses. */
  category: string;
  /** A suggestion only. Null when the AI gave none worth showing. */
  priceRange: PriceRange | null;
}

export interface DraftRequest {
  kind: DraftKind;
  line: string;
  /** The shop listing type the member picked (product, service, ...), or "". */
  listingType: string;
  /** A small JPEG as base64, or null. Shop items only. */
  photo: string | null;
}

export const MAX_LINE = 300;
const MIN_WORDS = 3;
const MAX_TITLE = 100;
const MAX_DESCRIPTION = 1500;
const MAX_PRICE = 10_000;
/** About 1 MB of image. The form shrinks the photo well below this before sending. */
const MAX_PHOTO_BASE64 = 1_400_000;

const SHOP_TYPES = ["digital", "product", "service", "experience", "subscription"];
const CATEGORY_NAMES: readonly string[] = SERVICE_CATEGORIES.map((category) => category.name);

const NEEDS_MORE: Record<DraftKind, string> = {
  shop: "Add one more detail so the draft is about your item: what it is, plus its size, what it's made of or what's included.",
  gig: "Add one more detail so the draft is about your gig: what needs doing, plus how big the job is or when you need it.",
};

/** Too little to draft from. A photo can carry a short line. */
export function isThin(line: string, hasPhoto: boolean): boolean {
  if (hasPhoto) return false;
  const words = line.split(/\s+/).filter((word) => /[a-z0-9]/i.test(word));
  return words.length < MIN_WORDS;
}

/** A JPEG as plain base64: what the form sends after shrinking the member's photo. */
function isPhoto(value: unknown): value is string {
  return typeof value === "string"
    && value.length <= MAX_PHOTO_BASE64
    && value.startsWith("/9j/")
    && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
}

/**
 * Reads what the form sent. Answers with the request, with one more detail to
 * ask the member for (nothing was used), or with why it can't be read.
 */
export function readDraftRequest(body: Record<string, unknown>): { request: DraftRequest } | { needsMore: string } | { error: string } {
  const kind = body.draftFor;
  if (kind !== "shop" && kind !== "gig") return { error: "Drafts are for a shop item or a gig." };
  if (typeof body.content !== "string") return { error: "Describe it in one line first." };
  const line = body.content.trim();
  if (line.length > MAX_LINE) return { error: `Keep it to one line: ${MAX_LINE} characters or fewer.` };

  const sentPhoto = body.photo !== undefined && body.photo !== null && body.photo !== "";
  if (sentPhoto && !isPhoto(body.photo)) return { error: "We couldn't read that photo. Try again without it." };
  const photo = kind === "shop" && sentPhoto ? (body.photo as string) : null;

  if (isThin(line, photo !== null)) return { needsMore: NEEDS_MORE[kind] };
  const listingType = typeof body.listingType === "string" && SHOP_TYPES.includes(body.listingType) ? body.listingType : "";
  return { request: { kind, line, listingType, photo } };
}

// Things a draft may only say when the member said them. `inDraft` finds the
// claim; `said` is what in the member's own line allows it. These are a
// backstop behind the prompt, not a full reading of the text: they catch the
// usual ways of making each claim.

// "new" in a place name or about something else ("a new apartment") says nothing about the item.
const NOT_THE_ITEM = "berlin|york|jersey|orleans|glarus|holstein|london|lisbon|richmond|mexico|hampshire|year|apartment|house|home|place|condo|job|city|owners?|customers?|clients?|baby|puppy";

const CLAIMS: Array<{ claim: string; inDraft: RegExp; said: RegExp }> = [
  {
    claim: "new",
    // "new" on its own is too common a word ("new customers"), so only the ways of calling an item new count.
    inDraft: new RegExp(
      `^new\\b(?! (?:${NOT_THE_ITEM})\\b)|\\bnew[,;]|\\bnew and\\b|\\bbrand[\\s-]?new\\b|\\b(?:like|as|nearly|almost|practically)[\\s-]new\\b`
      + "|\\bnew (?:in|with) (?:the )?(?:box|tags?|package|packaging|wrapper)\\b|\\b(?:is|are|it's|they're|condition:?) new\\b"
      + "|\\bnever (?:been )?(?:used|worn|opened|ridden|driven)\\b|\\bunused\\b|\\bunopened\\b|\\bmint condition\\b|\\bfactory sealed\\b",
      "i",
    ),
    said: new RegExp(
      `\\bnew\\b(?! (?:${NOT_THE_ITEM})\\b)|\\bnwt\\b|\\bnib\\b|\\bunused\\b|\\bunopened\\b|\\bnever (?:been )?(?:used|worn|opened|ridden|driven)\\b|\\bmint\\b|\\bsealed\\b`,
      "i",
    ),
  },
  { claim: "tested", inDraft: /\btested\b/i, said: /\btest/i },
  {
    claim: "working",
    inDraft: /\bfully (?:working|functional)\b|\bworks (?:perfectly|great|fine|well|like)\b|\bruns (?:perfectly|great|fine|well|like)\b|\bworking (?:order|condition)\b/i,
    said: /\bworks?\b|\bworking\b|\bruns\b|\bfunctional\b/i,
  },
  { claim: "licensed", inDraft: /\blicen[sc]ed?\b|\blicen[sc]ing\b/i, said: /\blicen[sc]/i },
  { claim: "insured", inDraft: /\binsured\b|\binsurance\b|\bbonded\b/i, said: /\binsur|\bbonded\b/i },
  {
    claim: "verified",
    inDraft: /\bverified\b|\bcertifi(?:ed|cates?|cations?)\b|\bauthentic(?:ated)?\b|\bgenuine\b|\bbackground[\s-]check/i,
    said: /\bverif|\bcertif|\bauthentic|\bgenuine\b|\bbackground[\s-]check/i,
  },
  { claim: "guaranteed", inDraft: /\bguarantee[ds]?\b|\bwarranty\b|\bmoney[\s-]back\b/i, said: /\bguarantee|\bwarrant/i },
];

// "not working", "no warranty", "needs work": the member said the opposite.
// Only words right before it count, and never across a comma ("no rust, works great").
const DENIED = /\b(?:not|no|never|without|needs?|isn't|aren't|wasn't|doesn't|don't|didn't|can't|won't)\s+(?:[\w'-]+\s+){0,2}$/i;

/** True when the member's line says it, and not as the opposite. */
function says(line: string, said: RegExp): boolean {
  const each = new RegExp(said.source, "gi");
  for (let match = each.exec(line); match; match = each.exec(line)) {
    if (!DENIED.test(line.slice(0, match.index))) return true;
  }
  return false;
}

/** The claims a draft makes that the member's own line doesn't. Empty when it makes none. */
export function unsaidClaims(draftText: string, memberLine: string): string[] {
  return CLAIMS.filter(({ inDraft, said }) => inDraft.test(draftText) && !says(memberLine, said)).map(({ claim }) => claim);
}

// A listing never shows how to reach or find the member off NexGigs. These
// cover the usual ways of writing each one, including the ones people use to
// get around a filter. A bare five-digit number is only read as a zip code
// where it looks like a Wisconsin one, so "60000 miles" is left alone.
const STREET = "street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|court|ct|place|pl|parkway|pkwy|highway|hwy|terrace|circle";
const CONTACT: Array<{ found: string; pattern: RegExp }> = [
  { found: "phone number", pattern: /(?<!\d)(?:\+?1[-.\s]{0,3})?(?:\(\d{3}\)|\d{3})[-.\s]{0,3}\d{3}[-.\s]{0,3}\d{4}(?!\d)/ },
  {
    found: "email address",
    pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|\b(?:at|@)\s+(?:gmail|yahoo|hotmail|outlook|icloud|aol)\b|\bdot\s+com\b/i,
  },
  {
    found: "link",
    pattern: /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|net|org|co|io|shop|store|me|app|ee|ly|biz|info|us|link|page|site|gg)\b|\b[a-z0-9-]+\.[a-z]{2,}\/\S/i,
  },
  {
    found: "social handle",
    pattern: /(?:^|[\s(:;,])@[A-Za-z0-9_.]{2,}|\b(?:ig|insta|instagram|snap|snapchat|fb|facebook|tiktok|venmo|cash\s?app|zelle|whatsapp|telegram)\s*[:@]\s*\S/i,
  },
  {
    found: "street address",
    pattern: new RegExp(
      // "1420 N Water Street", the county grid form "N56W13780", and a street named without a number ("on Brady Street").
      `\\b\\d{1,5}\\s+(?:[NSEW]\\.?\\s+)?(?:[A-Za-z0-9.'-]+\\s+){1,3}(?:${STREET})\\b\\.?`
      + "|\\b[NSEW]\\d{1,3}\\s?[NSEW]\\d{2,5}\\b"
      + `|\\b(?:on|at|near|off|by)\\s+(?!(?:a|an|the|my|our|your|this|that|any|every|each|one|same)\\b)(?:[A-Za-z0-9.'-]+\\s+){1,2}(?:${STREET})\\b`,
      "i",
    ),
  },
  { found: "zip code", pattern: /\b(?:WI|Wisconsin|zip(?:\s*code)?)[\s:,]*\d{5}\b|(?<![$\d,.])\b5[34]\d{3}(?:-\d{4})?\b(?!\s*(?:miles|mi|km|btu|lbs?|hours|hrs)\b)/i },
];

/** The kinds of contact detail or address found in the text. Empty when there are none. */
export function contactDetails(text: string): string[] {
  // Every kind of dash reads as a hyphen, so "414–555–0134" is still a phone number.
  const plain = text.replace(/[\u2010-\u2015\u2212]/g, "-");
  return CONTACT.filter(({ pattern }) => pattern.test(plain)).map(({ found }) => found);
}

function readPriceRange(value: unknown): PriceRange | null {
  if (!value || typeof value !== "object") return null;
  const { low, high } = value as { low?: unknown; high?: unknown };
  if (typeof low !== "number" || typeof high !== "number" || !Number.isFinite(low) || !Number.isFinite(high)) return null;
  const range = { low: Math.round(Math.min(low, high)), high: Math.round(Math.max(low, high)) };
  return range.low >= 1 && range.high <= MAX_PRICE ? range : null;
}

/** The draft in an AI answer, or null when it isn't a whole one. Says nothing about whether it keeps the rules. */
export function readDraft(answer: Record<string, unknown>): ListingDraft | null {
  const { title, description, category } = answer;
  if (typeof title !== "string" || typeof description !== "string") return null;
  const draft = { title: title.trim(), description: description.trim() };
  if (!draft.title || !draft.description) return null;
  if (draft.title.length > MAX_TITLE || draft.description.length > MAX_DESCRIPTION) return null;
  return {
    ...draft,
    category: typeof category === "string" && CATEGORY_NAMES.includes(category.trim()) ? category.trim() : "",
    priceRange: readPriceRange(answer.priceRange),
  };
}

export { CATEGORY_NAMES };
