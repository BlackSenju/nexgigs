// Testimonials about NexGigs itself (reviews of gigs and orders live
// elsewhere). The database enforces these rules
// (20261223000000_testimonials.sql); these copies decide what the pages show,
// so they must match it.
import { z } from "zod";

export const TESTIMONIAL_PATH = "/settings/testimonial";
export const QUOTE_MIN = 20;
export const QUOTE_MAX = 400;

export const TESTIMONIAL_ROLES = ["gigger", "hirer", "seller", "buyer"] as const;
export type TestimonialRole = (typeof TESTIMONIAL_ROLES)[number];
export const ROLE_LABELS: Record<TestimonialRole, string> = {
  gigger: "Gigger", hirer: "Hirer", seller: "Seller", buyer: "Buyer",
};

export const TESTIMONIAL_STATUSES = ["pending", "approved", "declined"] as const;
export type TestimonialStatus = (typeof TESTIMONIAL_STATUSES)[number];

const ratingSchema = z.number().int().min(1).max(5);
const roleSchema = z.enum(TESTIMONIAL_ROLES);

/** What the form sends. Line breaks and runs of spaces become one space. */
export const testimonialSchema = z.object({
  rating: ratingSchema.refine(Boolean, "Pick from 1 to 5 stars"),
  quote: z.string().transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string()
      .min(QUOTE_MIN, `Write at least ${QUOTE_MIN} characters`)
      .max(QUOTE_MAX, `Keep it to ${QUOTE_MAX} characters`)),
  role: roleSchema,
  showPhoto: z.boolean(),
});
export type TestimonialInput = z.input<typeof testimonialSchema>;

const publicSchema = z.object({
  rating: ratingSchema,
  quote: z.string().min(1),
  role: roleSchema,
  first_name: z.string().min(1),
  last_initial: z.string().nullable(),
  photo: z.string().nullable(),
});

export interface PublicTestimonial {
  rating: number;
  quote: string;
  role: TestimonialRole;
  firstName: string;
  lastInitial: string | null;
  photo: string | null;
}

/** nexgigs_testimonials_public() output, checked, with anything malformed dropped. */
export function toPublicTestimonials(raw: unknown): PublicTestimonial[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const parsed = publicSchema.safeParse(item);
    if (!parsed.success) return [];
    const { first_name, last_initial, ...rest } = parsed.data;
    return [{ ...rest, firstName: first_name, lastInitial: last_initial || null }];
  });
}

const mineSchema = z.object({
  is_admin: z.boolean(),
  roles: z.array(roleSchema),
  testimonial: z.object({
    rating: ratingSchema, quote: z.string(), role: roleSchema,
    show_photo: z.boolean(), status: z.enum(TESTIMONIAL_STATUSES),
  }).nullable(),
});

export interface MyTestimonial {
  isAdmin: boolean;
  /** Roles finished work gives them. Empty: nothing finished yet. */
  roles: TestimonialRole[];
  testimonial: { rating: number; quote: string; role: TestimonialRole; showPhoto: boolean; status: TestimonialStatus } | null;
}

/** nexgigs_my_testimonial() output, or null when it isn't what we expect. */
export function toMyTestimonial(raw: unknown): MyTestimonial | null {
  const parsed = mineSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { is_admin, roles, testimonial } = parsed.data;
  if (!testimonial) return { isAdmin: is_admin, roles, testimonial: null };
  const { show_photo, ...rest } = testimonial;
  return { isAdmin: is_admin, roles, testimonial: { ...rest, showPhoto: show_photo } };
}

export interface AdminTestimonial extends PublicTestimonial {
  memberId: string;
  status: TestimonialStatus;
  version: number;
  submittedAt: string;
  /** Why it's off the site even if approved: the account is suspended or closing, or the work was refunded or disputed. */
  hidden: "account" | "work" | null;
}

const adminSchema = publicSchema.extend({
  member_id: z.string().uuid(),
  status: z.enum(TESTIMONIAL_STATUSES),
  version: z.number().int(),
  submitted_at: z.string(),
  hidden: z.enum(["account", "work"]).nullable(),
});

/** nexgigs_testimonials_admin() output, or null when it isn't what we expect. */
export function toAdminTestimonials(raw: unknown): AdminTestimonial[] | null {
  const parsed = z.array(adminSchema).safeParse(raw);
  if (!parsed.success) return null;
  return parsed.data.map(({ member_id, submitted_at, first_name, last_initial, ...rest }) => ({
    ...rest, memberId: member_id, submittedAt: submitted_at, firstName: first_name, lastInitial: last_initial || null,
  }));
}

/** "Bea B.", never more than the first name and initial. */
export function displayName(firstName: string, lastInitial: string | null): string {
  return lastInitial ? `${firstName} ${lastInitial}.` : firstName;
}
