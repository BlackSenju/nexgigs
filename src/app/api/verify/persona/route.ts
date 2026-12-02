import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPersonaInquiry } from "@/lib/persona";
import { logAuditEvent } from "@/lib/audit";
import { safeError } from "@/lib/safe-error";
import { apiError } from "@/lib/api-response";

/**
 * POST /api/verify/persona
 * Start Persona ID verification for the current user.
 */
export async function POST() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return apiError("not_authenticated", "Not authenticated");
  }

  // The inquiry id is a private column: a member reads their own through nexgigs_my_profile().
  const { data: profile } = await supabase.rpc("nexgigs_my_profile").maybeSingle();

  if (!profile) {
    return apiError("not_found", "Profile not found");
  }

  if (profile.identity_verified) {
    return NextResponse.json({ status: "already_verified" });
  }

  try {
    const { inquiryId, sessionUrl } = await createPersonaInquiry({
      userId: user.id,
      email: user.email!,
      firstName: profile.first_name,
      lastName: profile.last_initial,
    });

    // Save inquiry ID
    // Verification details are written by the server only.
    await createAdminClient()
      .from("nexgigs_profiles")
      .update({ persona_inquiry_id: inquiryId })
      .eq("id", user.id);

    await logAuditEvent(user.id, "profile.updated", "persona", inquiryId, {
      action: "inquiry_created",
    });

    return NextResponse.json({ sessionUrl, inquiryId });
  } catch (error) {
    return apiError("server_error", safeError("verify.persona", error, "We couldn't start identity verification. Please try again later."));
  }
}
