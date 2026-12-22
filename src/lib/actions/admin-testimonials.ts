"use server";

// The admin side of testimonials: nothing shows publicly until it's approved
// here, and an approved one can be taken down again.
import { z } from "zod";
import { isAdmin } from "@/lib/actions/admin";
import { logAuditEvent } from "@/lib/audit";
import { sendNotification } from "@/lib/notifications";
import { safeError } from "@/lib/safe-error";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { TESTIMONIAL_PATH, toAdminTestimonials, type AdminTestimonial } from "@/lib/testimonials";

type Fail = { ok: false; error: string };

const LOAD_FAILED = "Couldn't load testimonials. Try again.";

/** Every testimonial, newest first. Admins only. */
export async function getAdminTestimonials(): Promise<{ ok: true; testimonials: AdminTestimonial[] } | Fail> {
  if (!(await isAdmin())) return { ok: false, error: "Admin access required." };
  const { data, error } = await createAdminClient().rpc("nexgigs_testimonials_admin");
  if (error) return { ok: false, error: safeError("admin-testimonials.list", error, LOAD_FAILED) };
  const testimonials = toAdminTestimonials(data);
  if (!testimonials) return { ok: false, error: safeError("admin-testimonials.list", "unexpected shape", LOAD_FAILED) };
  return { ok: true, testimonials };
}

const reviewInput = z.object({
  memberId: z.string().uuid(),
  version: z.number().int().positive(),
  decision: z.enum(["approved", "declined"]),
});

/**
 * Approve or decline one. `version` is the one on the admin's screen: if the
 * member has changed it since, nothing happens and the admin reads the new one.
 */
export async function reviewTestimonial(input: z.input<typeof reviewInput>): Promise<{ ok: true } | Fail> {
  if (!(await isAdmin())) return { ok: false, error: "Admin access required." };
  const parsed = reviewInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Refresh the page and try again." };
  const { memberId, version, decision } = parsed.data;

  const { data: { user } } = await createClient().auth.getUser();
  const { data, error } = await createAdminClient()
    .from("nexgigs_testimonials")
    .update({ status: decision, reviewed_at: new Date().toISOString(), reviewed_by: user?.id ?? null })
    .eq("member_id", memberId)
    .eq("version", version)
    .neq("status", decision)
    .select("member_id");
  if (error) return { ok: false, error: safeError("admin-testimonials.review", error, "Couldn't save that. Try again.") };
  if (!data?.length) return { ok: false, error: "This one has changed since you opened the page. Refresh and read it again." };

  await logAuditEvent(user?.id ?? null, "admin.action", "testimonial", memberId, { action: `testimonial_${decision}`, version });
  try {
    await sendNotification({
      userId: memberId,
      type: "review",
      title: decision === "approved" ? "Your testimonial was approved" : "We're not showing your testimonial",
      body: decision === "approved"
        ? "Thanks. It can now show on the home and Business pages."
        : "You can change it and send it again.",
      link: TESTIMONIAL_PATH,
    });
  } catch (notifyError) {
    safeError("admin-testimonials.notify", notifyError);
  }
  return { ok: true };
}
