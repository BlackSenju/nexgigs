"use server";

// A member posting, changing or removing their own testimonial. The database
// functions decide who may post and as what; every change waits for an admin.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { logAuditEvent } from "@/lib/audit";
import { moderateContent } from "@/lib/moderation";
import { notifyAdmin } from "@/lib/admin-notify";
import { safeError } from "@/lib/safe-error";
import { withinLimit } from "@/lib/request-limits";
import { ROLE_LABELS, TESTIMONIAL_PATH, testimonialSchema, type TestimonialInput } from "@/lib/testimonials";

type Result = { ok: true } | { ok: false; error: string };

// Errors the SQL functions raise on purpose, with sentences meant for people.
const PLAIN_ERRORS = new Set(["22023", "42501"]);
const TOO_MANY = "You've changed this a lot in the last hour. Try again later.";

function sqlError(scope: string, error: { code?: string; message?: string }): string {
  // Postgres uses 42501 for its own refusals too; those aren't written for people.
  const ours = error.code && PLAIN_ERRORS.has(error.code) && !/row-level security|permission denied/i.test(error.message ?? "");
  if (ours && error.message) return error.message;
  return safeError(scope, error, "We couldn't save your testimonial. Try again.");
}

export async function submitTestimonial(input: TestimonialInput): Promise<Result> {
  const parsed = testimonialSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  const { rating, quote, role, showPhoto } = parsed.data;
  if (moderateContent(quote).blocked) {
    return { ok: false, error: "Your testimonial includes words NexGigs doesn't allow. Edit it and try again." };
  }

  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in to post a testimonial" };
  if (!(await withinLimit("testimonialPerUser", user.id))) return { ok: false, error: TOO_MANY };

  const { error } = await supabase.rpc("nexgigs_testimonial_submit", {
    p_rating: rating, p_quote: quote, p_role: role, p_show_photo: showPhoto,
  });
  if (error) return { ok: false, error: sqlError("testimonials.submit", error) };

  // It's saved: a failed alert mustn't look like a failed post.
  const alert = await notifyAdmin({
    eventType: "testimonial",
    title: "New testimonial to approve",
    description: "Open the Testimonials tab in admin to approve or decline it.",
    metadata: { Stars: rating, Role: ROLE_LABELS[role], Words: quote },
  });
  if (!alert.email.sent) console.error("[testimonials.notify] email not sent", alert.email.error);
  await logAuditEvent(user.id, "testimonial.submitted", "testimonial", user.id, { rating, role });
  revalidatePath(TESTIMONIAL_PATH);
  return { ok: true };
}

export async function removeTestimonial(): Promise<Result> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in first" };
  const { error } = await supabase.rpc("nexgigs_testimonial_remove");
  if (error) return { ok: false, error: safeError("testimonials.remove", error, "We couldn't remove it. Try again.") };
  await logAuditEvent(user.id, "testimonial.removed", "testimonial", user.id);
  revalidatePath(TESTIMONIAL_PATH);
  return { ok: true };
}
