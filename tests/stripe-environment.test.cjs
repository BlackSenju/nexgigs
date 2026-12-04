const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

function load(relativePath, modules = {}) {
  const source = ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  compileFunction(source, ["require", "exports"])((name) => modules[name] ?? require(name), exports);
  return exports;
}

const config = load("src/lib/subscription-config.ts");
const prices = load("src/lib/subscription-prices.ts", { "@/lib/subscription-config": config });
const origins = load("src/lib/stripe-return-origin.ts");

// ── Subscription prices ─────────────────────────────────────────

test("each tier falls back to the price ID in subscription-config when no variable is set", () => {
  for (const [tier, tierConfig] of Object.entries(config.SUBSCRIPTION_TIERS)) {
    assert.equal(prices.stripePriceIdFor(tier, {}), tierConfig.stripePriceId);
  }
});

test("a per-environment variable replaces the default price for that tier only", () => {
  const env = { STRIPE_PRICE_PRO: "price_sandboxPro", STRIPE_PRICE_BUSINESS_GROWTH: " price_sandboxGrowth " };
  assert.equal(prices.stripePriceIdFor("pro", env), "price_sandboxPro");
  assert.equal(prices.stripePriceIdFor("business_growth", env), "price_sandboxGrowth");
  assert.equal(prices.stripePriceIdFor("elite", env), config.SUBSCRIPTION_TIERS.elite.stripePriceId);
});

test("a blank variable is treated as unset", () => {
  assert.equal(prices.stripePriceIdFor("enterprise", { STRIPE_PRICE_ENTERPRISE: "  " }),
    config.SUBSCRIPTION_TIERS.enterprise.stripePriceId);
});

test("a variable that is not a Stripe price ID fails loudly instead of charging the wrong plan", () => {
  assert.throws(() => prices.stripePriceIdFor("pro", { STRIPE_PRICE_PRO: "prod_wrongThing" }),
    /STRIPE_PRICE_PRO must be a Stripe price ID/);
});

test("every tier has its own variable name", () => {
  const names = Object.keys(config.SUBSCRIPTION_TIERS).map((tier) => prices.stripePriceEnvName(tier));
  assert.deepEqual(names, [
    "STRIPE_PRICE_PRO", "STRIPE_PRICE_ELITE", "STRIPE_PRICE_BUSINESS_STARTER",
    "STRIPE_PRICE_BUSINESS_GROWTH", "STRIPE_PRICE_ENTERPRISE",
  ]);
});

// ── Return origin for Stripe-hosted pages ───────────────────────

test("without a configured origin, people return to the site they came from", () => {
  assert.equal(origins.stripeReturnOrigin("https://nexgigs.com/api/stripe/subscribe", {}), "https://nexgigs.com");
});

test("a configured origin wins, reduced to scheme and host", () => {
  const env = { SHOP_CHECKOUT_RETURN_ORIGIN: "https://nexgigs-git-feat.vercel.app/some/path?x=1" };
  assert.equal(origins.stripeReturnOrigin("https://other.vercel.app/api/stripe/connect", env),
    "https://nexgigs-git-feat.vercel.app");
});

test("a configured origin that is not an http(s) URL is ignored", () => {
  for (const bad of ["not a url", "javascript:alert(1)", "ftp://nexgigs.com", "   "]) {
    assert.equal(origins.stripeReturnOrigin("https://nexgigs.com/api/stripe/connect", { SHOP_CHECKOUT_RETURN_ORIGIN: bad }),
      "https://nexgigs.com", `should ignore ${JSON.stringify(bad)}`);
  }
});

// ── What actually reaches Stripe (stand-in Stripe, no network) ──

const fakeResponse = {
  NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) },
};

function fakeSupabase(profile) {
  const query = { select: () => query, eq: () => query, single: async () => ({ data: profile }), update: () => query };
  return {
    auth: { getUser: async () => ({ data: { user: { id: "user-1", email: "a@example.com" } } }) },
    from: () => query,
    // A member's own billing ids are private columns, read through this function.
    rpc: (name) => ({ maybeSingle: async () => ({ data: name === "nexgigs_my_profile" ? profile : null }) }),
  };
}

function loadSubscribe({ env = {}, createSession, overLimit = false, savedCustomerExists = true }) {
  return load("src/app/api/stripe/subscribe/route.ts", {
    "next/server": fakeResponse,
    "@/lib/api-response": load("src/lib/api-response.ts", { "next/server": fakeResponse }),
    "@/lib/request-limits": { withinLimits: async () => !overLimit },
    "@/lib/safe-error": load("src/lib/safe-error.ts"),
    "@/lib/supabase/server": { createClient: () => fakeSupabase({ stripe_customer_id: "cus_1" }) },
    // A new billing id is saved with the service role (the profile guard).
    "@/lib/supabase/admin": { createAdminClient: () => fakeSupabase({}) },
    "@/lib/stripe": {
      stripe: { checkout: { sessions: { create: createSession } } },
      createCustomer: async () => "cus_new",
      customerExists: async () => savedCustomerExists,
    },
    "@/lib/subscription-config": config,
    "@/lib/subscription-prices": {
      ...prices,
      stripePriceIdFor: (tier) => prices.stripePriceIdFor(tier, env),
    },
    "@/lib/stripe-return-origin": {
      stripeReturnOrigin: (url) => origins.stripeReturnOrigin(url, env),
    },
  });
}

const subscribeRequest = (tier, url = "https://nexgigs-git-feat.vercel.app/api/stripe/subscribe") =>
  ({ url, json: async () => ({ tier }) });

test("subscription checkout sends the sandbox price and links back to the preview it started on", async () => {
  let sent;
  const route = loadSubscribe({
    env: { STRIPE_PRICE_PRO: "price_sandboxPro" },
    createSession: async (params) => { sent = params; return { url: "https://checkout.stripe.com/c/1" }; },
  });
  const res = await route.POST(subscribeRequest("pro"));
  assert.equal(res.status, 200);
  assert.equal(sent.line_items[0].price, "price_sandboxPro");
  assert.equal(sent.success_url, "https://nexgigs-git-feat.vercel.app/subscription?success=true&tier=pro");
  assert.equal(sent.cancel_url, "https://nexgigs-git-feat.vercel.app/subscription?canceled=true");
});

test("subscription checkout keeps the production price when no variable is set", async () => {
  let sent;
  const route = loadSubscribe({
    createSession: async (params) => { sent = params; return { url: "https://checkout.stripe.com/c/2" }; },
  });
  await route.POST(subscribeRequest("elite", "https://nexgigs.com/api/stripe/subscribe"));
  assert.equal(sent.line_items[0].price, config.SUBSCRIPTION_TIERS.elite.stripePriceId);
  assert.equal(sent.success_url, "https://nexgigs.com/subscription?success=true&tier=elite");
});

test("a customer saved under the old Stripe account is replaced with a new one", async () => {
  let sent;
  const route = loadSubscribe({
    savedCustomerExists: false,
    createSession: async (params) => { sent = params; return { url: "https://checkout.stripe.com/c/3" }; },
  });
  const res = await route.POST(subscribeRequest("pro"));
  assert.equal(res.status, 200);
  assert.equal(sent.customer, "cus_new");
});

test("prototype names are not accepted as tiers", async () => {
  const route = loadSubscribe({ createSession: async () => assert.fail("should not reach Stripe") });
  for (const tier of ["toString", "__proto__", "constructor"]) {
    assert.equal((await route.POST(subscribeRequest(tier))).status, 400, tier);
  }
});

test("a Stripe failure is logged but its text never reaches the browser", async () => {
  const route = loadSubscribe({
    createSession: async () => { throw new Error("No such price: 'price_secret123' on acct_live"); },
  });
  const originalError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  try {
    const res = await route.POST(subscribeRequest("pro"));
    assert.equal(res.status, 500);
    assert.equal(res.body.error, "Checkout failed. Please try again.");
    assert.doesNotMatch(JSON.stringify(res.body), /price_secret123|acct_live/);
    assert.equal(logged.length, 1);
  } finally {
    console.error = originalError;
  }
});

function loadStripeLib(calls) {
  class FakeStripe {
    constructor() {
      this.accounts = { create: async (params) => { calls.account = params; return { id: "acct_test1" }; } };
      this.accountLinks = {
        create: async (params) => { calls.links.push(params); return { url: "https://connect.stripe.com/setup/x" }; },
      };
    }
  }
  return load("src/lib/stripe.ts", { stripe: { default: FakeStripe } });
}

test("seller onboarding links return to the given site, for new and existing accounts", async () => {
  const calls = { links: [] };
  const previousKey = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = "sk_test_stand_in";
  try {
    const lib = loadStripeLib(calls);
    const origin = "https://nexgigs-git-feat.vercel.app";
    await lib.createConnectAccount("user-1", "a@example.com", "Ada", "M", origin);
    await lib.createOnboardingLink("acct_existing", origin);
    assert.equal(calls.links.length, 2);
    for (const link of calls.links) {
      assert.equal(link.refresh_url, `${origin}/profile/me?stripe=refresh`);
      assert.equal(link.return_url, `${origin}/profile/me?stripe=success`);
      assert.equal(link.type, "account_onboarding");
    }
    assert.equal(calls.links[0].account, "acct_test1");
    assert.equal(calls.links[1].account, "acct_existing");
  } finally {
    if (previousKey === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = previousKey;
  }
});

// ── The routes use them ─────────────────────────────────────────

const read = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");

test("subscription checkout and seller onboarding no longer hard-code nexgigs.com return links", () => {
  for (const path of ["src/app/api/stripe/subscribe/route.ts", "src/lib/stripe.ts"]) {
    assert.doesNotMatch(read(path), /(success_url|cancel_url|refresh_url|return_url):\s*[`"]https:\/\/nexgigs\.com/,
      `${path} still hard-codes a nexgigs.com return link`);
  }
  assert.match(read("src/app/api/stripe/subscribe/route.ts"), /stripePriceIdFor\(tier\)/);
  assert.match(read("src/app/api/stripe/subscribe/route.ts"), /stripeReturnOrigin\(request\.url\)/);
  assert.match(read("src/app/api/stripe/connect/route.ts"), /stripeReturnOrigin\(request\.url\)/);
  assert.match(read("src/app/api/stripe/shop-checkout/route.ts"), /stripeReturnOrigin\(request\.url\)/);
});

test("plan checkout is rate limited per account and never reaches Stripe when over", async () => {
  let reached = false;
  const route = loadSubscribe({ overLimit: true, createSession: async () => { reached = true; return { url: "https://checkout.stripe.com/x" }; } });
  const response = await route.POST(subscribeRequest("pro"));
  assert.equal(response.status, 429);
  assert.equal(response.body.code, "rate_limited");
  assert.equal(reached, false);
});
