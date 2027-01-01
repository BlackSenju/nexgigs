import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

// Lives in src/ because the app does: Next.js only runs a middleware file
// next to the app directory. The one at the repository root never ran.
export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    // Pages and APIs. Session-bearing API requests need the same MFA gate as
    // pages and Server Actions. Public Stripe, cron and webhook calls have no
    // session cookie, so middleware lets them through without a Supabase call.
    // Next's own files, the sign-in callback and static assets stay skipped.
    "/((?!_next/static|_next/image|auth/callback|\\.well-known/|icons/|media/|favicon\\.ico|manifest\\.json|sw\\.js|workbox-[^/]*\\.js|worker-[^/]*\\.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|json|txt|xml|js|css|map|woff2?)$).*)",
  ],
};
