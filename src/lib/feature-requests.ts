import { z } from "zod";
import { isLaunchAreaZip, normalizeSignupSource } from "@/lib/founders";

/**
 * "Behind the Business": local business owners asking to be featured in a
 * short video on the NexGigs YouTube channel. Shared by the /feature page,
 * its server action and the admin Features tab.
 *
 * A request is only a request: nothing here says when, or whether, a
 * business will be filmed. Joining NexGigs is never required.
 *
 * We never ask for a street or home address (some owners work from home).
 * The zip code is enough to plan a visit; the address comes later, by
 * phone or email, if a visit happens.
 */

export const FEATURE_PATH = "/feature";

/** How the owner would like us to reach them. */
export const CONTACT_PREFS = ["call", "text", "email"] as const;
export type ContactPref = (typeof CONTACT_PREFS)[number];
export const CONTACT_PREF_LABELS: Record<ContactPref, string> = { call: "Call", text: "Text", email: "Email" };

export const FEATURE_LIMITS = {
  name: 80,
  businessName: 80,
  whatTheyDo: 120,
  link: 200,
  note: 500,
} as const;

/** "(414) 555-0123", "414.555.0123", "+1 414 555 0123" → "4145550123". Anything else → null. */
export function normalizePhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (/[^\d\s().+-]/.test(value)) return null;
  const digits = value.replace(/\D/g, "");
  const local = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return /^[2-9]\d{9}$/.test(local) ? local : null;
}

/** "4145550123" → "(414) 555-0123", for the admin list and the alert email. */
export function formatPhone(digits: string): string {
  return /^\d{10}$/.test(digits) ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : digits;
}

const optional = <T extends z.ZodType<string | undefined>>(schema: T) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), schema.optional());

const required = (message: string) => ({
  error: (issue: { input?: unknown }) => (issue.input === undefined || issue.input === null ? message : undefined),
});

/** One line: no line breaks. */
const oneLine = (max: number, empty: string, tooLong: string) =>
  z.string(required(empty)).trim().min(1, empty).max(max, tooLong).regex(/^[^\r\n]*$/, "Keep it to one line");

export const featureRequestSchema = z.object({
  name: oneLine(FEATURE_LIMITS.name, "Enter your name", "That name is too long"),
  businessName: oneLine(FEATURE_LIMITS.businessName, "Enter your business name", "Keep the business name under 80 characters"),
  whatTheyDo: oneLine(FEATURE_LIMITS.whatTheyDo, "Tell us what your business does", "Keep it to one short line"),
  // Any US zip. Outside the Milwaukee area is welcome; the thank-you says where we start.
  zipCode: z.string(required("Enter your zip code")).trim().regex(/^\d{5}$/, "Enter a 5-digit zip code"),
  email: optional(z.string().trim().toLowerCase().email("Enter a valid email").max(320)),
  phone: optional(z.string().transform((v, ctx) => {
    const phone = normalizePhone(v);
    if (!phone) {
      ctx.addIssue({ code: "custom", message: "Enter a 10-digit US phone number" });
      return z.NEVER;
    }
    return phone;
  })),
  contactPref: optional(z.enum(CONTACT_PREFS, { error: "Choose call, text or email" })),
  link: optional(z.string().trim().max(FEATURE_LIMITS.link, "Keep the link under 200 characters")
    .regex(/^\S+$/, "Enter one Instagram handle or web address")),
  note: optional(z.string().trim().max(FEATURE_LIMITS.note, "Keep this under 500 characters")),
  consent: z.literal(true, { error: "Tick the box so we can contact you about the video" }),
  // Where they came from (?src=). Cleaned in the action; a bad one is dropped, not an error.
  source: z.unknown().optional(),
}).superRefine((data, ctx) => {
  if (!data.email && !data.phone) {
    ctx.addIssue({ code: "custom", path: ["email"], message: "Give us an email or a phone number so we can reach you" });
    return;
  }
  if (data.contactPref === "email" && !data.email) {
    ctx.addIssue({ code: "custom", path: ["contactPref"], message: "Add your email, or pick call or text" });
  }
  if ((data.contactPref === "call" || data.contactPref === "text") && !data.phone) {
    ctx.addIssue({ code: "custom", path: ["contactPref"], message: "Add your phone number, or pick email" });
  }
});

export type FeatureRequestInput = z.input<typeof featureRequestSchema>;
export type FeatureRequest = z.output<typeof featureRequestSchema>;

/**
 * The database row for a checked request. Built from named fields only, so
 * nothing else a client sends (an address, say) can reach the table.
 */
export function featureRequestRow(data: FeatureRequest, consentedAt: string) {
  return {
    contact_name: data.name,
    business_name: data.businessName,
    what_they_do: data.whatTheyDo,
    zip_code: data.zipCode,
    in_launch_area: isLaunchAreaZip(data.zipCode),
    email: data.email ?? null,
    phone: data.phone ?? null,
    contact_pref: data.contactPref ?? null,
    link: data.link ?? null,
    note: data.note ?? null,
    signup_source: normalizeSignupSource(data.source),
    consented_at: consentedAt,
  };
}

/**
 * The optional Founding 100 link on the thank-you screen. It carries the
 * same ?src= as the visit, or "feature" when there wasn't one, so the
 * Founders tab can count people who came through this page.
 */
export function foundersInviteHref(source: unknown): string {
  return `/founders?src=${normalizeSignupSource(source) ?? "feature"}`;
}

/**
 * What the /founders form may fill in for someone who just asked to be
 * featured. Handed over in sessionStorage (this tab only), never in the URL,
 * so an email or zip never lands in links, logs or analytics.
 */
export const FOUNDERS_PREFILL_KEY = "nexgigs.founders-prefill";

export interface FoundersPrefill {
  firstName?: string;
  email?: string;
  zipCode?: string;
  businessName?: string;
}

/** "Tasha M. Jones" → { firstName: "Tasha", ... }. Leaves out anything the Founders form would refuse. */
export function foundersPrefillFrom(data: Pick<FeatureRequest, "name" | "email" | "zipCode" | "businessName">): FoundersPrefill {
  const firstName = data.name.trim().split(/\s+/)[0]?.slice(0, 50);
  return {
    ...(firstName ? { firstName } : {}),
    ...(data.email ? { email: data.email } : {}),
    zipCode: data.zipCode,
    businessName: data.businessName.slice(0, 80),
  };
}

/** Reads a stored prefill back; anything malformed gives an empty object. */
export function parseFoundersPrefill(raw: string | null): FoundersPrefill {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return {};
    const pick = (key: keyof FoundersPrefill, max: number) => {
      const v = (value as Record<string, unknown>)[key];
      return typeof v === "string" && v.trim() && v.length <= max ? { [key]: v.trim() } : {};
    };
    return { ...pick("firstName", 50), ...pick("email", 320), ...pick("zipCode", 5), ...pick("businessName", 80) };
  } catch {
    return {};
  }
}
