// Which pages need an account, and where to send someone after they sign in.
// Used by src/middleware.ts (through lib/supabase/middleware.ts) and by the
// sign-in page. Pages still check the session themselves; this only stops a
// signed-out visitor from seeing a page that needs an account, and brings
// them back to it once they sign in.

/**
 * Pages that need an account. Browsing stays public: home, the shop and its
 * listings, the gig feed and gig pages, public profiles and storefronts.
 * A prefix covers everything under it (`/settings` covers `/settings/ai-profile`).
 */
export const PROTECTED_PREFIXES = [
  "/dashboard", "/gigs", "/messages", "/saved", "/orders", "/notifications",
  "/profile/me", "/settings", "/rewards", "/earnings", "/subscription",
  "/jobs/post", "/jobs/ai-matches", "/shop/sell", "/storefront-preview",
  "/business", "/admin", "/account/leaving",
] as const;

/**
 * Where someone who asked to delete their account lands when they sign back
 * in: keep the account, or carry on signing out. Every other page that needs
 * an account sends them here first.
 */
export const LEAVING_PATH = "/account/leaving";

/** Owner-only pages under public paths: a listing's seller settings, a gig's instant match and edit page. */
const PROTECTED_PATTERNS = [/^\/shop\/[^/]+\/(fulfillment|pricing)(\/|$)/, /^\/jobs\/[^/]+\/(instant-match|edit)(\/|$)/];

const underPrefix = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => underPrefix(pathname, prefix))
    || PROTECTED_PATTERNS.some((pattern) => pattern.test(pathname));
}

/** The sign-in and sign-up pages, which a signed-in person has no use for. */
/** Whether a member who asked to delete their account should be sent to LEAVING_PATH from this page. */
export function mustOfferKeepAccount(pathname: string): boolean {
  return isProtectedPath(pathname) && !underPrefix(pathname, LEAVING_PATH);
}

export function isAuthPage(pathname: string): boolean {
  return underPrefix(pathname, "/login") || underPrefix(pathname, "/signup");
}

/** Where people land after signing up or in: the 2.0 home, which shows signed-in members their feed. */
export const AFTER_SIGN_IN = "/";

/**
 * The sign-in page, with a note that the email is confirmed. A confirmation
 * link only signs someone in when it's opened in the same browser within
 * about 5 minutes of signing up (Supabase's PKCE flow state). Later, or on
 * another device, it still confirms the email but can't start a session.
 */
export const CONFIRMED_SIGN_IN_PATH = "/login?confirmed=1";

/**
 * Where the auth return page sends someone: home, or sign-in when a link's
 * code didn't sign them in. `next` is the page they were on before. A
 * signed-in member goes there by way of home (`/?next=…`), because home is
 * what creates a new Google member's profile and sends the welcome email.
 */
export function afterAuthCallback(hadCode: boolean, signedIn: boolean, next?: unknown): string {
  const path = safeNextPath(next);
  const query = path === AFTER_SIGN_IN ? null : encodeURIComponent(path);
  if (signedIn) return query ? `${AFTER_SIGN_IN}?next=${query}` : AFTER_SIGN_IN;
  if (!hadCode) return AFTER_SIGN_IN;
  return query ? `${CONFIRMED_SIGN_IN_PATH}&redirect=${query}` : CONFIRMED_SIGN_IN_PATH;
}

function withNext(page: "/login" | "/signup", next: unknown): string {
  const path = safeNextPath(next);
  return path === AFTER_SIGN_IN ? page : `${page}?redirect=${encodeURIComponent(path)}`;
}

/** The sign-in page, coming back to `next` afterwards. */
export const signInPath = (next?: unknown): string => withNext("/login", next);
/** The sign-up page, coming back to `next` afterwards. */
export const signUpPath = (next?: unknown): string => withNext("/signup", next);

/**
 * Where an email confirmation link should bring someone back to: the auth
 * callback on the same site they signed up on (nexgigs.com, or a preview).
 * Without it, Supabase uses the project's default address. Only NexGigs' own
 * hosts pass (OWN_HOST); anything else returns undefined, and Supabase also
 * refuses addresses missing from its Redirect URLs list.
 */
export function authCallbackUrl(host: string | null | undefined, proto: string | null | undefined): string | undefined {
  const origin = siteOrigin(host, proto);
  return origin && `${origin}/auth/callback`;
}

/** The page where someone asks for a password reset link. */
export const FORGOT_PASSWORD_PATH = "/forgot-password";
/** The page a reset link opens, where they choose a new password. */
export const RESET_PASSWORD_PATH = "/reset-password";

/**
 * Where a password reset link should open: the reset page on the same site
 * the reset was asked from. Same host rules as authCallbackUrl; Supabase
 * also needs the address in its Redirect URLs list.
 */
export function passwordResetUrl(host: string | null | undefined, proto: string | null | undefined): string | undefined {
  const origin = siteOrigin(host, proto);
  return origin && `${origin}${RESET_PASSWORD_PATH}`;
}

/**
 * NexGigs' own addresses: the live site, its previews on Vercel, and a local
 * run. A link in an email is only ever built for one of these, so a forged
 * Host header can't point a reset or confirmation link at another site.
 */
const OWN_HOST = /^((www\.)?nexgigs\.com|nexgigs(-[a-z0-9-]+)?\.vercel\.app|(localhost|127\.0\.0\.1)(:\d{1,5})?)$/i;

/** `https://host` for one of NexGigs' own hosts (http only for a local run), otherwise undefined. */
function siteOrigin(host: string | null | undefined, proto: string | null | undefined): string | undefined {
  if (typeof host !== "string" || !OWN_HOST.test(host)) return undefined;
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const scheme = local && proto === "http" ? "http" : "https";
  return `${scheme}://${host.toLowerCase()}`;
}

/**
 * Where to go after signing in: the `redirect` the sign-in link carried, if
 * it's a path on this site, otherwise the home page. Anything that could
 * leave the site (`https://…`, `//host`, backslashes) or loop back to the
 * sign-in pages is ignored, so the link can't be used to send people away.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 500) return AFTER_SIGN_IN;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return AFTER_SIGN_IN;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return AFTER_SIGN_IN;
  let url: URL;
  try {
    url = new URL(value, "https://nexgigs.invalid");
  } catch {
    return AFTER_SIGN_IN;
  }
  if (url.origin !== "https://nexgigs.invalid" || isAuthPage(url.pathname)) return AFTER_SIGN_IN;
  // "/a/..//evil.example" passes the checks above but cleans up to "//evil.example",
  // which a browser reads as another site. Check the cleaned-up path too.
  if (url.pathname.startsWith("//") || url.pathname.includes("\\")) return AFTER_SIGN_IN;
  // Next's internal marker from client-side navigation, never part of a page address.
  if (url.searchParams.has("_rsc")) url.searchParams.delete("_rsc");
  return `${url.pathname}${url.search}${url.hash}`;
}
