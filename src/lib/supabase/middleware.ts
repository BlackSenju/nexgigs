import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Note: this only runs if a middleware file inside `src/` calls it. The one
  // at the repository root is not picked up by Next.js while the app lives in
  // `src/`, so today pages make their own sign-in checks. These rules are kept
  // in step with the app so turning the middleware on doesn't change behaviour.
  //
  // Browsing is public: home, the shop, listings, the gig feed, gig pages,
  // public profiles and storefronts. Only pages that need an account are listed.
  const pathname = request.nextUrl.pathname;
  const protectedRoutes = [
    "/dashboard", "/gigs", "/messages", "/saved", "/orders", "/notifications",
    "/profile/me", "/settings", "/rewards", "/earnings", "/subscription",
    "/jobs/post", "/jobs/ai-matches", "/shop/sell",
    "/business", "/admin", "/ghost-wall", "/safety",
  ];
  const isProtected = protectedRoutes.some((route) => pathname === route || pathname.startsWith(`${route}/`))
    // A listing's seller settings and a gig's instant match are owner-only.
    || /^\/shop\/[^/]+\/fulfillment/.test(pathname)
    || /^\/jobs\/[^/]+\/instant-match/.test(pathname);

  if (isProtected && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // Keep the query, so a search or filter survives signing in.
    url.search = "";
    url.searchParams.set("redirect", `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(url);
  }

  // Signed-in people have no use for the sign-in and sign-up pages. Home (`/`)
  // is a real page for them now, so it is no longer redirected.
  const isAuthRoute = ["/login", "/signup"].some((route) => pathname.startsWith(route));
  if (isAuthRoute && user) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
