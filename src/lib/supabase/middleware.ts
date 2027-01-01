import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getAuthAssurance, type AuthAssurance } from "@/lib/auth-assurance";
import {
  LEAVING_PATH,
  RESET_PASSWORD_PATH,
  isAuthPage,
  isProtectedPath,
  mustOfferKeepAccount,
  safeNextPath,
} from "@/lib/route-access";

/**
 * Runs on page, Server Action and API requests selected by src/middleware.ts.
 * It refreshes Supabase cookies, enforces MFA before authenticated handlers,
 * sends signed-out visitors from protected pages to sign in, and sends a
 * member who asked to delete their account to "Keep my account" first. Pages
 * and handlers still check identity and authorization themselves.
 */
export async function updateSession(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  // Without Supabase settings every page would fail here; let the pages
  // show their own error instead.
  if (!url || !anonKey) return NextResponse.next({ request });

  const { pathname } = request.nextUrl;
  const protectedPage = isProtectedPath(pathname);
  const authPage = isAuthPage(pathname);
  const hasSession = request.cookies.getAll().some((cookie) => cookie.name.startsWith("sb-"));
  // A signed-out visitor on a public page: nothing to refresh or check, so
  // the page doesn't wait on Supabase.
  if (!hasSession && !protectedPage && !authPage) return NextResponse.next({ request });

  let supabaseResponse = NextResponse.next({ request });
  // Set when the session cookies change; such a response must never be cached
  // by a CDN, or one person's session could be served to another.
  let noStore: Record<string, string> = {};

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
        noStore = { ...(headers ?? {}) };
        Object.entries(noStore).forEach(([key, value]) => supabaseResponse.headers.set(key, value));
      },
    },
  });

  // getUser checks the token with Supabase; getSession would trust the cookie.
  let signedIn = false;
  let leaving = false;
  let assurance: AuthAssurance = "satisfied";
  try {
    const { data: { user } } = await supabase.auth.getUser();
    signedIn = Boolean(user);
    // Set on the sign-in when they asked to delete their account (lib/actions/account.ts).
    leaving = Boolean(user?.app_metadata?.deletion_scheduled_for);
    if (signedIn) assurance = await getAuthAssurance(supabase);
  } catch {
    // Supabase unreachable: don't block the page, it checks again itself.
    return supabaseResponse;
  }

  const apiRequest = pathname === "/api" || pathname.startsWith("/api/");
  const pageLoad = (request.method === "GET" || request.method === "HEAD")
    && !request.headers.has("next-action")
    && !apiRequest;

  // A password-only session for an enrolled account may only finish its MFA
  // challenge. Recovery links may replace that session on their initial page
  // load. All other pages redirect to the challenge, while actions and APIs
  // fail before their handlers can reach member or service-role authority.
  const canFinishAuthentication = authPage || (pageLoad && pathname === RESET_PASSWORD_PATH);
  if (signedIn && assurance !== "satisfied" && !canFinishAuthentication) {
    if (assurance === "mfa_required" && pageLoad) {
      const target = request.nextUrl.clone();
      target.pathname = "/login";
      target.search = "";
      target.searchParams.set("redirect", returnPath(request));
      return withSessionCookies(NextResponse.redirect(target), supabaseResponse, noStore);
    }

    const unavailable = assurance === "unavailable";
    return withSessionCookies(NextResponse.json(
      { error: unavailable ? "Authentication assurance unavailable" : "Two-step verification required" },
      {
        status: unavailable ? 503 : 403,
        headers: { "Cache-Control": "private, no-store" },
      },
    ), supabaseResponse, noStore);
  }

  // Server actions and APIs do their own identity and authorization checks;
  // the assurance gate above runs first without turning failures into redirects.
  if (!pageLoad) return supabaseResponse;

  if (!signedIn && protectedPage) {
    const target = request.nextUrl.clone();
    target.pathname = "/login";
    target.search = "";
    target.searchParams.set("redirect", returnPath(request));
    return withSessionCookies(NextResponse.redirect(target), supabaseResponse, noStore);
  }

  if (leaving && mustOfferKeepAccount(pathname)) {
    const target = request.nextUrl.clone();
    target.pathname = LEAVING_PATH;
    target.search = "";
    return withSessionCookies(NextResponse.redirect(target), supabaseResponse, noStore);
  }

  if (signedIn && authPage) {
    // Halfway through two-step sign-in (password done, code not yet): stay on
    // the sign-in page so they can finish.
    if (assurance !== "satisfied") return supabaseResponse;
    // Already signed in: go where the sign-in link was taking them.
    const next = safeNextPath(request.nextUrl.searchParams.get("redirect"));
    return withSessionCookies(NextResponse.redirect(new URL(next, request.nextUrl.origin)), supabaseResponse, noStore);
  }

  return supabaseResponse;
}

/**
 * The page to come back to after signing in: its path and query, minus
 * Next's internal `_rsc` marker that client-side navigation adds.
 */
function returnPath(request: NextRequest): string {
  const params = new URLSearchParams(request.nextUrl.search);
  params.delete("_rsc");
  const query = params.toString();
  return `${request.nextUrl.pathname}${query ? `?${query}` : ""}`;
}

/** A redirect must carry any refreshed session cookies, or the person is signed out. */
function withSessionCookies(redirect: NextResponse, from: NextResponse, noStore: Record<string, string>): NextResponse {
  from.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  Object.entries(noStore).forEach(([key, value]) => redirect.headers.set(key, value));
  return redirect;
}
