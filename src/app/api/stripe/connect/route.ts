import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createConnectAccount,
  createOnboardingLink,
  knownAccountStatus,
} from "@/lib/stripe";
import { logAuditEvent } from "@/lib/audit";
import { stripeReturnOrigin } from "@/lib/stripe-return-origin";
import { apiError, rateLimited } from "@/lib/api-response";
import { withinLimits } from "@/lib/request-limits";

/**
 * POST /api/stripe/connect
 * Start Stripe Connect onboarding for a gigger.
 * If they already have an account, generate a new onboarding link.
 */
export async function POST(request: Request) {
  const origin = stripeReturnOrigin(request.url);
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return apiError("not_authenticated", "Not authenticated");
  }

  if (!(await withinLimits([["connectPerUser", user.id]]))) {
    return rateLimited(10 * 60, "Too many payout setup attempts. Wait a few minutes and try again.");
  }

  // The payout account id is a private column: a member reads their own through nexgigs_my_profile().
  const { data: profile } = await supabase.rpc("nexgigs_my_profile").maybeSingle();

  if (!profile) {
    return apiError("not_found", "Profile not found");
  }

  try {
    // If user already has a Connect account, check status or generate new link.
    // A saved account from the old Stripe account comes back null: make a new one.
    const status = profile.stripe_connect_account_id
      ? await knownAccountStatus(profile.stripe_connect_account_id)
      : null;
    if (status && profile.stripe_connect_account_id) {
      if (status.ready) {
        return NextResponse.json({
          status: "active",
          message: "Your Stripe account is ready to receive payments.",
        });
      }

      // Account exists but onboarding incomplete — generate new link
      const url = await createOnboardingLink(
        profile.stripe_connect_account_id,
        origin
      );
      return NextResponse.json({ onboardingUrl: url });
    }

    // Create new Connect account
    const { accountId, onboardingUrl } = await createConnectAccount(
      user.id,
      user.email!,
      profile.first_name,
      profile.last_initial,
      origin
    );

    // Save account ID to profile. Payout details are written by the server
    // only (the profile guard refuses them from a member's own session).
    await createAdminClient()
      .from("nexgigs_profiles")
      .update({ stripe_connect_account_id: accountId })
      .eq("id", user.id);

    await logAuditEvent(user.id, "payment.authorized", "stripe_connect", accountId, {
      action: "account_created",
    });

    return NextResponse.json({ onboardingUrl });
  } catch (error) {
    // Stripe errors can name accounts or settings: log them, show a plain message.
    console.error("Stripe Connect onboarding failed", error);
    return apiError("server_error", "Failed to set up payments. Please try again.");
  }
}

/**
 * GET /api/stripe/connect
 * Check the current user's Connect account status.
 */
export async function GET() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return apiError("not_authenticated", "Not authenticated");
  }

  const { data: profile } = await supabase.rpc("nexgigs_my_profile").maybeSingle();

  if (!profile?.stripe_connect_account_id) {
    return NextResponse.json({ status: "not_connected" });
  }

  try {
    const status = await knownAccountStatus(
      profile.stripe_connect_account_id
    );
    if (!status) return NextResponse.json({ status: "not_connected" });
    return NextResponse.json({
      status: status.ready ? "active" : "incomplete",
      detailsSubmitted: status.detailsSubmitted,
      chargesEnabled: status.chargesEnabled,
    });
  } catch {
    return NextResponse.json({ status: "error" });
  }
}
