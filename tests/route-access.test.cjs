// The middleware: which pages need an account, where signing in takes you,
// and that Next.js actually runs it (it never did from the repository root).
const assert = require("node:assert/strict");
const { existsSync, readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const loaded = new Map();
function load(relativePath, overrides = {}) {
  const key = relativePath + JSON.stringify(Object.keys(overrides));
  if (loaded.has(key)) return loaded.get(key);
  const { outputText } = ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  loaded.set(key, exports);
  const localRequire = (name) => overrides[name]
    ?? (name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`) : require(name));
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

const { isProtectedPath, isAuthPage, safeNextPath, mustOfferKeepAccount, LEAVING_PATH, AFTER_SIGN_IN, authCallbackUrl, afterAuthCallback, CONFIRMED_SIGN_IN_PATH, signInPath, signUpPath } = load("src/lib/route-access.ts");

test("an email confirmation link comes back to the site it was asked from", () => {
  assert.equal(authCallbackUrl("nexgigs.com", "https"), "https://nexgigs.com/auth/callback");
  assert.equal(authCallbackUrl("nexgigs-abc123-team.vercel.app", null), "https://nexgigs-abc123-team.vercel.app/auth/callback");
  assert.equal(authCallbackUrl("NexGigs.com", "http"), "https://nexgigs.com/auth/callback", "only local runs use http");
  assert.equal(authCallbackUrl("localhost:3000", "http"), "http://localhost:3000/auth/callback");
  for (const bad of [null, undefined, "", "evil.example/path", "a@evil.example", "nexgigs.com\\evil", "-bad.com", "host:999999", "x.com?y"]) {
    assert.equal(authCallbackUrl(bad, "https"), undefined, String(bad));
  }
});

test("sign-up asks for the confirmation link to return here, and says to check email when one is needed", () => {
  const action = readFileSync(resolve(__dirname, "../src/lib/actions/auth.ts"), "utf8");
  assert.match(action, /emailRedirectTo: authCallbackUrl\(/);
  assert.match(action, /const signedInNow = Boolean\(data\.session\);/);
  assert.match(action, /if \(!signedInNow\) return \{ checkEmail: true as const \};\s*redirect\(safeNextPath\(next\)\);/);
  const page = readFileSync(resolve(__dirname, "../src/app/(auth)/signup/page.tsx"), "utf8");
  assert.match(page, /"checkEmail" in result/);
  assert.match(page, /Check your email/);
});
const root = (path) => resolve(__dirname, "..", path);

test("Next.js runs the middleware: it sits next to the app, not at the repo root", () => {
  assert.ok(existsSync(root("src/middleware.ts")));
  assert.ok(!existsSync(root("middleware.ts")), "a root middleware.ts is ignored while the app is in src/");
  assert.match(readFileSync(root("src/middleware.ts"), "utf8"), /updateSession\(request\)/);
});

test("pages that need an account are protected; browsing stays public", () => {
  for (const path of [
    "/dashboard", "/dashboard/storefront", "/orders", "/orders/e8fc7856", "/messages", "/notifications",
    "/settings", "/settings/ai-profile", "/profile/me", "/shop/sell", "/shop/abc/fulfillment", "/shop/abc/pricing",
    "/jobs/post", "/jobs/123/instant-match", "/storefront-preview", "/admin", "/gigs", "/business",
  ]) assert.equal(isProtectedPath(path), true, path);
  for (const path of [
    "/", "/shop", "/shop/abc", "/shop/seller/abc", "/jobs", "/jobs/123", "/profile/abc", "/store/my-shop",
    "/login", "/signup", "/terms", "/privacy", "/how-it-works", "/safety", "/support", "/contact",
    "/ordersx", "/dashboards", "/shop/abc/fulfillmentx", "/shop/abc/pricingx",
  ]) assert.equal(isProtectedPath(path), false, path);
});

test("the sign-in pages are recognised exactly", () => {
  assert.equal(isAuthPage("/login"), true);
  assert.equal(isAuthPage("/signup"), true);
  assert.equal(isAuthPage("/login/"), true);
  assert.equal(isAuthPage("/loginhelp"), false);
  assert.equal(isAuthPage("/shop"), false);
});

test("after signing in you go back to the page you asked for, never off the site", () => {
  assert.equal(safeNextPath("/orders/e8fc7856#order-refunds"), "/orders/e8fc7856#order-refunds");
  assert.equal(safeNextPath("/orders?view=sales"), "/orders?view=sales");
  assert.equal(safeNextPath("/shop?near=Milwaukee%2C%20WI"), "/shop?near=Milwaukee%2C%20WI");
  for (const bad of [
    null, undefined, "", 7, "orders", "https://evil.example", "//evil.example/x", "/\\evil.example",
    "/%5Cevil", "javascript:alert(1)", "/login", "/login?redirect=/x", "/signup", "/x\n", `/${"a".repeat(600)}`,
    // Dot segments that only turn into "//host" once the path is cleaned up (Codex review on #23).
    "/a/..//evil.example", "/.//evil.example", "/x/..//evil.example?y=1",
  ]) {
    const next = safeNextPath(bad);
    assert.ok(next === "/" || (next.startsWith("/") && !next.startsWith("//")), String(bad));
    if (bad !== "/%5Cevil") assert.equal(next, "/", String(bad));
  }
});

// The matcher from src/middleware.ts, as Next.js applies it to a path.
const matcherSource = readFileSync(root("src/middleware.ts"), "utf8").match(/"(\/\(\(\?![^"]+)"/)[1];
const matcher = new RegExp(`^${JSON.parse(`"${matcherSource}"`)}$`);

test("the middleware runs on pages and APIs, not on static files", () => {
  for (const path of [
    "/", "/orders", "/orders/abc", "/login", "/shop/abc", "/store/my-shop",
    "/api/stripe/portal", "/api/cron/job-matches", "/api/webhooks/persona",
  ]) {
    assert.ok(matcher.test(path), `runs on ${path}`);
  }
  for (const path of [
    "/auth/callback", "/_next/static/chunks/main.js", "/_next/image", "/sw.js", "/workbox-4754cb34.js", "/manifest.json",
    "/icons/icon-192.png", "/media/milwaukee-public-market.jpg", "/favicon.ico", "/.well-known/assetlinks.json",
  ]) {
    assert.ok(!matcher.test(path), `skips ${path}`);
  }
});

const AAL1 = { currentLevel: "aal1", nextLevel: "aal1" };
const AAL2 = { currentLevel: "aal2", nextLevel: "aal2" };
const MFA_REQUIRED = { currentLevel: "aal1", nextLevel: "aal2" };

// updateSession with a fake Supabase client: signed in or not.
function middlewareWith(user, { throws = false, level = AAL1, levelError = null, refresh = false, calls = [] } = {}) {
  const fakeSsr = {
    createServerClient: (_url, _key, { cookies }) => ({
      auth: {
        getUser: async () => {
          calls.push("getUser");
          if (throws) throw new Error("offline");
          if (refresh) {
            cookies.setAll([{ name: "sb-x-auth-token", value: "new", options: { path: "/" } }],
              { "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0" });
          }
          return { data: { user } };
        },
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: level, error: levelError }) },
      },
    }),
  };
  return load("src/lib/supabase/middleware.ts", { "@supabase/ssr": fakeSsr }).updateSession;
}

async function run(path, user, { method = "GET", headers = {}, cookie = true, ...options } = {}) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  const { NextRequest } = require("next/server");
  // A fresh module per case, so the fake client matches the case.
  loaded.clear();
  const updateSession = middlewareWith(user, options);
  const allHeaders = { ...headers, ...(cookie ? { cookie: "sb-x-auth-token=old" } : {}) };
  return updateSession(new NextRequest(new URL(path, "https://nexgigs.test"), { method, headers: allHeaders }));
}
const location = (response) => response.headers.get("location") && new URL(response.headers.get("location"));

test("a signed-out visitor is sent to sign in, keeping where they were going", async () => {
  const response = await run("/orders/e8fc7856?tab=1", null, { cookie: false });
  assert.equal(response.status, 307);
  assert.equal(location(response).pathname, "/login");
  assert.equal(location(response).searchParams.get("redirect"), "/orders/e8fc7856?tab=1");
  // Client-side navigation adds _rsc; it never ends up in the return link.
  const rsc = await run("/orders?view=sales&_rsc=abc", null, { cookie: false });
  assert.equal(location(rsc).searchParams.get("redirect"), "/orders?view=sales");
  assert.equal(safeNextPath("/orders?_rsc=abc"), "/orders");
});

test("public pages open for everyone without waiting on Supabase, and an outage never blocks a page", async () => {
  const calls = [];
  assert.equal((await run("/shop/abc", null, { cookie: false, calls })).headers.get("location"), null);
  assert.deepEqual(calls, [], "no session cookie, public page: no Supabase call");
  assert.equal((await run("/orders", null, { throws: true })).headers.get("location"), null);
});

test("a signed-in person on the sign-in page goes where the link pointed", async () => {
  const user = { id: "u1" };
  assert.equal(location(await run("/login?redirect=/orders/abc", user)).pathname, "/orders/abc");
  assert.equal(location(await run("/login?redirect=https://evil.example", user)).href, "https://nexgigs.test/");
  assert.equal((await run("/orders/abc", user)).headers.get("location"), null);
});

test("two-step sign-in can finish: its code check and the half-signed-in page aren't redirected", async () => {
  const user = { id: "u1" };
  // Server actions post to the page they're on.
  assert.equal((await run("/login?redirect=/orders", user, { method: "POST", headers: { "next-action": "abc" } })).headers.get("location"), null);
  assert.equal((await run("/login", user, { headers: { "next-action": "abc" } })).headers.get("location"), null);
  // Password done, code not yet: stays on /login.
  assert.equal((await run("/login", user, { level: MFA_REQUIRED })).headers.get("location"), null);
  // A session that ran out mid-visit doesn't turn an action into a redirect either.
  assert.equal((await run("/orders/abc", null, { method: "POST", headers: { "next-action": "x" } })).headers.get("location"), null);
});

test("an enrolled AAL1 session cannot reach member actions, APIs, or pages", async () => {
  const user = { id: "u1" };
  for (const path of ["/orders/abc", "/shop/abc"]) {
    const response = await run(path, user, { level: MFA_REQUIRED });
    assert.equal(response.status, 307, path);
    assert.equal(location(response).pathname, "/login", path);
    assert.equal(location(response).searchParams.get("redirect"), path, path);
  }

  const action = await run("/orders/abc", user, {
    method: "POST", headers: { "next-action": "member-action" }, level: MFA_REQUIRED,
  });
  assert.equal(action.status, 403);

  const api = await run("/api/stripe/portal", user, { method: "POST", level: MFA_REQUIRED });
  assert.equal(api.status, 403);
});

test("completed and non-enrolled sessions keep their normal access", async () => {
  const user = { id: "u1" };
  for (const level of [AAL1, AAL2]) {
    assert.equal((await run("/orders/abc", user, { level })).status, 200);
    assert.equal((await run("/orders/abc", user, {
      method: "POST", headers: { "next-action": "member-action" }, level,
    })).status, 200);
    assert.equal((await run("/api/stripe/portal", user, { method: "POST", level })).status, 200);
  }
});

test("unknown assurance fails closed for authenticated requests", async () => {
  const user = { id: "u1" };
  assert.equal((await run("/orders/abc", user, { level: null })).status, 503);
  assert.equal((await run("/api/stripe/portal", user, {
    method: "POST", levelError: new Error("offline"),
  })).status, 503);
});

function guardedServerClient(level, levelError = null) {
  loaded.clear();
  const auth = {
    getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
    mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: level, error: levelError }) },
  };
  const { createClient } = load("src/lib/supabase/server.ts", {
    "@supabase/ssr": { createServerClient: () => ({ auth }) },
    "next/headers": { cookies: () => ({ getAll: () => [], set: () => {} }) },
  });
  return createClient();
}

test("the shared server client withholds users until required MFA is complete", async () => {
  assert.equal((await guardedServerClient(MFA_REQUIRED).auth.getUser()).data.user, null);
  assert.equal((await guardedServerClient(null).auth.getUser()).data.user, null);
  assert.equal((await guardedServerClient(AAL1).auth.getUser()).data.user.id, "u1");
  assert.equal((await guardedServerClient(AAL2).auth.getUser()).data.user.id, "u1");
});

test("MFA completion stays available while factor removal requires guarded identity", () => {
  const source = readFileSync(root("src/lib/actions/mfa.ts"), "utf8");
  const challenge = source.slice(source.indexOf("export async function challengeMFA"), source.indexOf("export async function verifyMFA("));
  const verify = source.slice(source.indexOf("export async function verifyMFA("), source.indexOf("export async function getMFAFactors"));
  const factors = source.slice(source.indexOf("export async function getMFAFactors"), source.indexOf("export async function unenrollMFA"));
  const unenroll = source.slice(source.indexOf("export async function unenrollMFA"), source.indexOf("export async function getAAL"));
  assert.doesNotMatch(challenge, /getUser/, "AAL1 sessions must be able to start their challenge");
  assert.doesNotMatch(verify, /getUser/, "AAL1 sessions must be able to finish their challenge");
  assert.ok(factors.indexOf("auth.getUser()") < factors.indexOf("mfa.listFactors()"));
  assert.ok(unenroll.indexOf("auth.getUser()") < unenroll.indexOf("mfa.unenroll("));
});

test("refreshed session cookies are never cacheable, redirect or not", async () => {
  const page = await run("/shop", { id: "u1" }, { refresh: true });
  assert.match(page.headers.get("cache-control"), /no-store/);
  assert.match(page.headers.get("set-cookie"), /sb-x-auth-token=new/);
  const redirect = await run("/login", { id: "u1" }, { refresh: true });
  assert.equal(redirect.status, 307);
  assert.match(redirect.headers.get("cache-control"), /no-store/);
  assert.match(redirect.headers.get("set-cookie"), /sb-x-auth-token=new/);
});

test("password sign-in follows the redirect it was given, checked", () => {
  const action = readFileSync(root("src/lib/actions/auth.ts"), "utf8");
  assert.match(action, /export async function login\(input: LoginInput, next\?: string \| null\)/);
  assert.match(action, /redirect\(safeNextPath\(next\)\)/);
  const page = readFileSync(root("src/app/(auth)/login/page.tsx"), "utf8");
  assert.match(page, /login\(data, redirectParam\(\)\)/);
  assert.match(page, /router\.push\(safeNextPath\(redirectParam\(\)\)\)/, "two-step sign-in too");
});

test("the keep-your-account page needs an account; the public deletion page doesn't", () => {
  assert.equal(LEAVING_PATH, "/account/leaving");
  assert.equal(isProtectedPath("/account/leaving"), true);
  assert.equal(isProtectedPath("/account/delete"), false, "Google Play needs it to work signed out");
  assert.equal(mustOfferKeepAccount("/dashboard"), true);
  assert.equal(mustOfferKeepAccount("/orders/abc"), true);
  assert.equal(mustOfferKeepAccount("/account/leaving"), false, "no redirect loop");
  assert.equal(mustOfferKeepAccount("/shop/abc"), false, "public pages stay open");
  assert.equal(mustOfferKeepAccount("/account/delete"), false);
});

test("a member who asked to delete their account is offered to keep it before any signed-in page", async () => {
  const leaving = { id: "u1", app_metadata: { deletion_scheduled_for: "2027-01-01T00:00:00Z" } };
  for (const path of ["/dashboard", "/orders/abc", "/settings/account", "/shop/sell"]) {
    const response = await run(path, leaving);
    assert.equal(response.status, 307, path);
    assert.equal(location(response).pathname, "/account/leaving", path);
  }
  assert.equal((await run("/account/leaving", leaving)).headers.get("location"), null);
  assert.equal((await run("/shop/abc", leaving)).headers.get("location"), null);
  assert.equal((await run("/account/delete", leaving)).headers.get("location"), null);
  // Everyone else carries on as before.
  assert.equal((await run("/dashboard", { id: "u2", app_metadata: {} })).headers.get("location"), null);
  assert.equal((await run("/dashboard", { id: "u3" })).headers.get("location"), null);
});

test("the leaving redirect keeps refreshed session cookies", async () => {
  const leaving = { id: "u1", app_metadata: { deletion_scheduled_for: "2027-01-01T00:00:00Z" } };
  const response = await run("/dashboard", leaving, { refresh: true });
  assert.equal(location(response).pathname, "/account/leaving");
  assert.match(response.headers.get("set-cookie"), /sb-x-auth-token=new/);
  assert.match(response.headers.get("cache-control"), /no-store/);
});

test("sign-up, the email and Google return page, and the Android app all open the new home", () => {
  assert.equal(AFTER_SIGN_IN, "/");
  const action = readFileSync(root("src/lib/actions/auth.ts"), "utf8");
  assert.ok(!action.includes('redirect("/dashboard")'), "sign-up no longer lands on the dashboard");
  assert.equal(safeNextPath(undefined), AFTER_SIGN_IN, "sign-up with no page to go back to opens home");
  const callback = readFileSync(root("src/app/auth/callback/page.tsx"), "utf8");
  assert.ok(!callback.includes('"/dashboard"'), "the return page no longer lands on the dashboard");
  assert.match(callback, /go\(AFTER_SIGN_IN\)/);
  assert.equal(JSON.parse(readFileSync(root("android-app/twa-manifest.json"), "utf8")).startUrl, "/");
  assert.match(readFileSync(root("android-app/app/build.gradle"), "utf8"), /defaultUrl: "https:\/\/nexgigs\.com\/"/);
  // A Google sign-up has no profile until a page makes one; home and the dashboard both do.
  for (const page of ["src/app/(app)/page.tsx", "src/app/(app)/dashboard/page.tsx"]) {
    assert.match(readFileSync(root(page), "utf8"), /await ensureProfileExists[<(]/, page);
  }
});

// A confirmation link only signs someone in if it's opened in the same
// browser within about 5 minutes (Supabase's PKCE flow state). Later, or on
// another device, the email is confirmed but there's no session: say so on
// the sign-in page instead of dropping them home signed out (Dec 3 test).
test("a link that confirmed the email but couldn't sign in goes to sign-in with a note", () => {
  assert.equal(afterAuthCallback(true, true), AFTER_SIGN_IN);
  assert.equal(afterAuthCallback(true, false), CONFIRMED_SIGN_IN_PATH);
  assert.equal(afterAuthCallback(false, true), AFTER_SIGN_IN);
  assert.equal(afterAuthCallback(false, false), AFTER_SIGN_IN, "no code in the link: nothing failed, just go home");
  assert.equal(CONFIRMED_SIGN_IN_PATH, "/login?confirmed=1");
  assert.equal(isAuthPage(CONFIRMED_SIGN_IN_PATH.split("?")[0]), true);
});

test("the return page checks for a session before choosing where to go", () => {
  const page = readFileSync(resolve(__dirname, "../src/app/auth/callback/page.tsx"), "utf8");
  assert.match(page, /supabase\.auth\.getSession\(\)/);
  assert.match(page, /go\(afterAuthCallback\(Boolean\(code\), signedIn, takeNextPath\(\)\)\)/);
});

test("the sign-in page says the email is confirmed when sent there by the link", () => {
  const page = readFileSync(resolve(__dirname, "../src/app/(auth)/login/page.tsx"), "utf8");
  assert.match(page, /get\("confirmed"\) === "1"/);
  assert.match(page, /Your email is confirmed\. Sign in below to finish setting up your account\./);
});

// ── Keeping someone's place through sign-in and sign-up ─────────────────────

const { rememberNextPath, takeNextPath } = load("src/lib/after-auth.ts");
const memoryStore = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
};

test("sign-in and sign-up links carry the page to come back to, and nothing unsafe", () => {
  assert.equal(signInPath("/jobs/123"), "/login?redirect=%2Fjobs%2F123");
  assert.equal(signUpPath("/shop?near=Milwaukee"), "/signup?redirect=%2Fshop%3Fnear%3DMilwaukee");
  for (const none of [undefined, null, "/", "https://evil.example", "//evil.example", "/login"]) {
    assert.equal(signInPath(none), "/login", String(none));
    assert.equal(signUpPath(none), "/signup", String(none));
  }
});

test("the auth return page passes the saved page on through home", () => {
  assert.equal(afterAuthCallback(true, true), "/");
  assert.equal(afterAuthCallback(true, true, "/jobs/123"), "/?next=%2Fjobs%2F123");
  assert.equal(afterAuthCallback(true, false, "/jobs/123"), "/login?confirmed=1&redirect=%2Fjobs%2F123");
  assert.equal(afterAuthCallback(true, false), CONFIRMED_SIGN_IN_PATH);
  assert.equal(afterAuthCallback(false, false, "/jobs/123"), "/");
  assert.equal(afterAuthCallback(true, true, "//evil.example"), "/");
  const home = readFileSync(root("src/app/(app)/page.tsx"), "utf8");
  assert.ok(home.indexOf("await viewer()") < home.indexOf("redirect(next)"), "home makes the profile before moving on");
  assert.match(home, /if \(signedIn && next !== AFTER_SIGN_IN\) redirect\(next\)/);
});

test("the saved page is used once, expires, and is cleared by a sign-in without one", () => {
  const store = memoryStore();
  rememberNextPath("/jobs/123", store, 1000);
  assert.equal(takeNextPath(store, 2000), "/jobs/123");
  assert.equal(takeNextPath(store, 2000), "/", "read once");

  rememberNextPath("/jobs/123", store, 1000);
  assert.equal(takeNextPath(store, 1000 + 61 * 60 * 1000), "/", "too old");

  rememberNextPath("/jobs/123", store, 1000);
  rememberNextPath(null, store, 1500);
  assert.equal(takeNextPath(store, 2000), "/", "an unfinished sign-in doesn't steer the next one");

  store.setItem("nexgigs_after_auth", JSON.stringify({ path: "https://evil.example", at: 1000 }));
  assert.equal(takeNextPath(store, 1001), "/");
  store.setItem("nexgigs_after_auth", "not json");
  assert.equal(takeNextPath(store, 1001), "/");
  assert.equal(takeNextPath(null), "/", "storage blocked");
});

test("a guest on a gig or listing is sent to sign in and back, not into a form that fails", () => {
  const gig = readFileSync(root("src/app/(app)/jobs/[id]/page.tsx"), "utf8");
  assert.match(gig, /signInPath\(`\/jobs\/\$\{id\}`\)/);
  assert.match(gig, /Sign in to bid/);
  const listing = readFileSync(root("src/app/(app)/shop/[id]/page.tsx"), "utf8");
  assert.ok(!listing.includes('href="/login"'), "a bare sign-in link loses the listing");
  assert.match(listing, /signInPath\(`\/shop\/\$\{item\.id\}`\)/);
});
