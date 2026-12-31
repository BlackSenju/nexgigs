import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { optOutByToken } from "@/lib/marketing-email";
import { apiError } from "@/lib/api-response";
import { safeError } from "@/lib/safe-error";
import { siteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * POST /api/email/unsubscribe?t=<token>
 *
 * The mail app's own Unsubscribe button (Gmail, Apple Mail) posts here, with
 * no sign-in and no further question. The token in the member's own email is
 * the proof, so there is no session check.
 */
export async function POST(request: NextRequest) {
  try {
    const outcome = await optOutByToken(createAdminClient(), request.nextUrl.searchParams.get("t"));
    if (outcome === "bad_link") return apiError("invalid_request", "That unsubscribe link isn't valid.");
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiError("server_error", safeError("email.unsubscribe", error, "We couldn't unsubscribe you just now. Try again."));
  }
}

/** Someone who opens the address in a browser gets the page with the button. */
export function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("t") ?? "";
  return NextResponse.redirect(`${siteUrl()}/unsubscribe?t=${encodeURIComponent(token)}`);
}
