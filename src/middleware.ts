import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

// Lives in src/ because the app does: Next.js only runs a middleware file
// next to the app directory. The one at the repository root never ran.
export async function middleware(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    // Pages only. Skipped: Next's own files, API routes (each checks its own
    // caller, and Stripe/cron calls must not wait on a session check), the
    // sign-in callback, and static files such as icons, images, the service
    // worker and the web manifest.
    "/((?!_next/static|_next/image|api/|auth/callback|\\.well-known/|icons/|media/|favicon\\.ico|manifest\\.json|sw\\.js|workbox-[^/]*\\.js|worker-[^/]*\\.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|json|txt|xml|js|css|map|woff2?)$).*)",
  ],
};
