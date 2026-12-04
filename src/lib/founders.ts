import { z } from "zod";

/**
 * The Founding 100: who counts, what they get, and how Android founders
 * reach the Google Play test. Shared by the /founders page, its server
 * actions, the emails and the admin tab.
 */

/** Founding spots in the launch area. */
export const FOUNDER_LIMIT = 100;

/** Where we launch first, by the first three digits of the zip code (the Milwaukee area). */
export const LAUNCH_AREA_NAME = "Milwaukee";
export const LAUNCH_AREA_ZIP_PREFIXES = ["530", "531", "532"] as const;

/** What founders get, shown on the page and in the welcome email. */
export const FOUNDER_PERKS = [
  "A permanent Founding member badge on your profile and shop",
  "6 months of Pro Gigger or Business Starter free when we launch",
  "A seat in the founders group, where you vote on what we build next",
  "Android founders get the app first, through the Google Play test",
] as const;

/** The Android app on Google Play (android-app/twa-manifest.json). */
export const PLAY_PACKAGE = "com.nexgigs.app";
/**
 * The open Google Group that is the tester list for the Play test (the
 * "Closed testing - Alpha" track). Joining it with the Google account used on
 * Google Play is what lets someone into the test; nobody adds emails by hand.
 */
export const PLAY_TESTER_GROUP_URL = "https://groups.google.com/g/nexgigs-testers";
/** Where a tester accepts the invite, after joining the group. */
export const PLAY_OPT_IN_URL = `https://play.google.com/apps/testing/${PLAY_PACKAGE}`;
export const PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE}`;
/** Google asks new developer accounts for this many testers, opted in for 14 days, before going public. */
export const PLAY_TESTERS_NEEDED = 12;
/** Play invites sent per press in the admin tab, so one click can't fire off hundreds of emails. */
export const PLAY_MARK_LIMIT = 50;

export const OFFERS = ["sell", "services", "both"] as const;
export type FounderOffer = (typeof OFFERS)[number];
export const OFFER_LABELS: Record<FounderOffer, string> = {
  sell: "I sell things (products, food, crafts)",
  services: "I offer services or take gigs",
  both: "Both",
};

export const DEVICES = ["android", "iphone", "other"] as const;
export type FounderDevice = (typeof DEVICES)[number];

export function isLaunchAreaZip(zip: string): boolean {
  return LAUNCH_AREA_ZIP_PREFIXES.some((prefix) => zip.startsWith(prefix));
}

/** Letters and digits that can't be mistaken for each other when read aloud or retyped. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** An 8-character invite code from random bytes (pass crypto.randomBytes(8)). */
export function makeReferralCode(bytes: Uint8Array): string {
  if (bytes.length < 8) throw new Error("Need 8 random bytes");
  return Array.from(bytes.slice(0, 8), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export function isReferralCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z2-9]{8}$/.test(value);
}

/** "@shop.name", "instagram.com/shop.name/" or "shop.name" → "shop.name". */
export function normalizeInstagram(value: string): string {
  return value.trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");
}

/**
 * Codes to put on /founders links in posts, bios and flyers, e.g.
 * nexgigs.com/founders?src=instagram. Any other code that passes
 * normalizeSignupSource is kept too (say ?src=flyer-barbershop).
 */
export const SIGNUP_SOURCES = ["instagram", "facebook", "tiktok", "youtube", "flyer", "email"] as const;

/** Most characters kept from a ?src= code; the database allows the same. */
export const SIGNUP_SOURCE_MAX = 32;

/** Labels the admin tab uses itself; a link can't claim them. */
const RESERVED_SIGNUP_SOURCES = new Set(["invite", "unknown"]);

/**
 * " Instagram " → "instagram", "Flyer Barbershop" → "flyer-barbershop".
 * Anything else odd (other symbols, too long, not text, or a label the admin
 * tab uses itself) gives null, so a mangled link never stops someone signing up.
 */
export function normalizeSignupSource(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toLowerCase().replace(/\s+/g, "-");
  if (RESERVED_SIGNUP_SOURCES.has(code)) return null;
  return /^[a-z0-9_-]+$/.test(code) && code.length <= SIGNUP_SOURCE_MAX ? code : null;
}

export interface SignupSourceCount {
  /** The ?src= code, "invite", or "unknown". */
  source: string;
  total: number;
  /** Of those, how many are in the launch area (they can become founders). */
  inLaunchArea: number;
}

/** Sign-ups per source, most first; ties by name. For the admin Founders tab. */
export function countSignupSources(
  rows: readonly { source: string | null; inLaunchArea: boolean }[],
): SignupSourceCount[] {
  const counts = new Map<string, SignupSourceCount>();
  for (const row of rows) {
    const source = row.source ?? "unknown";
    const entry = counts.get(source) ?? { source, total: 0, inLaunchArea: 0 };
    counts.set(source, {
      ...entry,
      total: entry.total + 1,
      inLaunchArea: entry.inLaunchArea + (row.inLaunchArea ? 1 : 0),
    });
  }
  return Array.from(counts.values()).sort((a, b) => b.total - a.total || a.source.localeCompare(b.source));
}

const optional = <T extends z.ZodType<string | undefined>>(schema: T) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), schema.optional());

const required = (message: string) => ({
  error: (issue: { input?: unknown }) => (issue.input === undefined || issue.input === null ? message : undefined),
});

export const founderSignupSchema = z.object({
  firstName: z.string(required("Enter your first name")).trim().min(1, "Enter your first name").max(50, "That name is too long"),
  email: z.string(required("Enter your email")).trim().toLowerCase().email("Enter a valid email").max(320),
  zipCode: z.string(required("Enter your zip code")).trim().regex(/^\d{5}$/, "Enter a 5-digit zip code"),
  offers: z.enum(OFFERS, required("Choose what you'd do on NexGigs")),
  businessName: optional(z.string().trim().max(80, "Keep the business name under 80 characters")),
  instagram: optional(z.string().transform(normalizeInstagram)
    .pipe(z.string().regex(/^[A-Za-z0-9._]{1,30}$/, "That doesn't look like an Instagram handle"))),
  device: z.enum(DEVICES, required("Choose your phone")),
  playEmail: optional(z.string().trim().toLowerCase().email("Enter the Google account email you use on Google Play").max(320)),
  consent: z.literal(true, { error: "Tick the box so we can email you about the launch" }),
  ref: optional(z.string().trim().toUpperCase()),
  // Where they came from (?src=). Cleaned in the action; a bad one is dropped, not an error.
  source: z.unknown().optional(),
});

export type FounderSignupInput = z.input<typeof founderSignupSchema>;

/** Where the person's spot stands, for the thank-you screen. */
export function founderStanding(position: number, inLaunchArea: boolean): "founder" | "waitlist_full" | "waitlist_area" {
  if (!inLaunchArea) return "waitlist_area";
  return position <= FOUNDER_LIMIT ? "founder" : "waitlist_full";
}
