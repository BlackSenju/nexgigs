import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createBackgroundCheck } from "@/lib/checkr";
import { logAuditEvent } from "@/lib/audit";
import { safeError } from "@/lib/safe-error";
import { apiError } from "@/lib/api-response";

/**
 * POST /api/verify/checkr
 * Start Checkr background check for the current user.
 * Requires identity verification first.
 */
export async function POST() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return apiError("not_authenticated", "Not authenticated");
  }

  // Background-check ids are private columns: a member reads their own through nexgigs_my_profile().
  const { data: profile } = await supabase.rpc("nexgigs_my_profile").maybeSingle();

  if (!profile) {
    return apiError("not_found", "Profile not found");
  }

  if (!profile.identity_verified) {
    return apiError("invalid_request", "You must complete ID verification before starting a background check.");
  }

  if (profile.background_checked) {
    return NextResponse.json({ status: "already_checked" });
  }

  try {
    const { candidateId, invitationUrl } = await createBackgroundCheck({
      userId: user.id,
      email: user.email!,
      firstName: profile.first_name,
      lastName: profile.last_initial,
    });

    // Verification details are written by the server only.
    await createAdminClient()
      .from("nexgigs_profiles")
      .update({
        checkr_candidate_id: candidateId,
        checkr_status: "pending",
      })
      .eq("id", user.id);

    await logAuditEvent(user.id, "profile.background_checked", "checkr", candidateId, {
      action: "check_started",
    });

    return NextResponse.json({ invitationUrl, candidateId });
  } catch (error) {
    return apiError("server_error", safeError("verify.checkr", error, "We couldn't start the background check. Please try again later."));
  }
}
