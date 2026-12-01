import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isAuthPage, isProtectedPath, safeNextPath } from "@/lib/route-access";

/**
 * Runs on every page request (src/middleware.ts). Refreshes the Supabase
 * session so its cookies don't expire mid-visit, sends signed-out visitors
 * from pages that need an account to sign in (and back afterwards), and sends
 * signed-in people away from the sign-in pages. Pages still check the
 * session themselves; the rules live in lib/route-access.ts.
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
  try {
    const { data: { user } } = await supabase.auth.getUser();
    signedIn = Boolean(user);
  } catch {
    // Supabase unreachable: don't block the page, it checks again itself.
    return supabaseResponse;
  }

  // Only page loads are redirected. Server actions post to the page they're
  // on (the two-step sign-in code is checked from /login), and the action
  // checks the session itself; a redirect would break it.
  const pageLoad = (request.method === "GET" || request.method === "HEAD") && !request.headers.has("next-action");
  if (!pageLoad) return supabaseResponse;

  if (!signedIn && protectedPage) {
    const target = request.nextUrl.clone();
    target.pathname = "/login";
    target.search = "";
    target.searchParams.set("redirect", returnPath(request));
    return withSessionCookies(NextResponse.redirect(target), supabaseResponse, noStore);
  }

  if (signedIn && authPage) {
    // Halfway through two-step sign-in (password done, code not yet): stay on
    // the sign-in page so they can finish.
    const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (level && level.currentLevel === "aal1" && level.nextLevel === "aal2") return supabaseResponse;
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
