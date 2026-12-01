import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createDashboardLink } from "@/lib/stripe";
import { apiError } from "@/lib/api-response";

/**
 * GET /api/stripe/dashboard
 * Generate a Stripe Express dashboard login link for the current user.
 */
export async function GET() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return apiError("not_authenticated", "Not authenticated");
  }

  const { data: profile } = await supabase
    .from("nexgigs_profiles")
    .select("stripe_connect_account_id")
    .eq("id", user.id)
    .single();

  if (!profile?.stripe_connect_account_id) {
    return apiError("invalid_request", "No Stripe account connected");
  }

  try {
    const url = await createDashboardLink(profile.stripe_connect_account_id);
    return NextResponse.json({ url });
  } catch {
    return apiError("server_error", "Failed to generate dashboard link");
  }
}
