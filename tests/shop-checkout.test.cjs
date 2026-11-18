const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const routeFile = resolve(__dirname, "../src/app/api/stripe/shop-checkout/route.ts");
const { outputText } = ts.transpileModule(readFileSync(routeFile, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const evaluateRoute = compileFunction(outputText, ["require", "exports", "process"]);

const itemId = "5f32b23d-e165-4a31-a136-e5d889813643";
const buyerId = "buyer";
const sellerId = "seller";
const accountId = "acct_seller";

function setup({
  user = { id: buyerId, email: "buyer@example.com" },
  key = "sk_test_stub",
  item = {},
  connectId = accountId,
  account = {},
} = {}) {
  const calls = { queries: [], accounts: [], sessions: [] };
  const listing = {
    id: itemId, seller_id: sellerId, title: "Woodworking lesson",
    price: "30.00", price_basic: "12.35", listing_type: "service", ...item,
  };
  const supabase = {
    auth: { getUser: async () => ({ data: { user } }) },
    from(table) {
      const filters = {};
      calls.queries.push({ table, filters });
      return {
        select() { return this; },
        eq(name, value) { filters[name] = value; return this; },
        async maybeSingle() {
          const data = table === "nexgigs_shop_items"
            ? (listing.is_active === false && filters.is_active ? null : listing)
            : { stripe_connect_account_id: connectId };
          return { data, error: null };
        },
      };
    },
  };
  const stripe = {
    accounts: {
      async retrieve(id) {
        calls.accounts.push(id);
        return {
          id, metadata: { nexgigs_user_id: sellerId },
          capabilities: { transfers: "active" }, payouts_enabled: true, ...account,
        };
      },
    },
    checkout: {
      sessions: {
        async create(params) {
          calls.sessions.push(params);
          return { url: "https://checkout.stripe.com/test-session" };
        },
      },
    },
  };

  const route = {};
  evaluateRoute((name) => {
    if (name === "@/lib/supabase/server") return { createClient: () => supabase };
    if (name === "@/lib/stripe") return { stripe };
    return require(name);
  }, route, { env: { STRIPE_SECRET_KEY: key, SHOP_MARKETPLACE_FEE_BPS: "750" } });
  return {
    calls,
    checkout(body = { itemId }) {
      return route.POST(new Request("http://localhost/api/stripe/shop-checkout", {
        method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
      }));
    },
  };
}

test("rejects unauthenticated, malformed and non-test requests before lookup", async () => {
  for (const [options, body, status] of [
    [{ user: null }, { itemId }, 401],
    [{}, "{", 400],
    [{}, { itemId, tier: "unexpected" }, 400],
    [{}, { itemId: "not-a-uuid" }, 400],
    [{ key: "sk_live_stub" }, { itemId }, 503],
    [{ key: "" }, { itemId }, 503],
  ]) {
    const { calls, checkout } = setup(options);
    assert.equal((await checkout(body)).status, status);
    assert.deepEqual(calls.queries, []);
    assert.deepEqual(calls.accounts, []);
    assert.deepEqual(calls.sessions, []);
  }
});

test("rejects inactive, self-owned, unsupported and stale package selections", async () => {
  for (const [item, tier, status] of [
    [{ is_active: false }, null, 404],
    [{ seller_id: buyerId }, null, 400],
    [{ listing_type: "product" }, null, 409],
    [{ listing_type: "subscription" }, null, 409],
    [{}, "premium", 400],
  ]) {
    const { calls, checkout } = setup({ item });
    assert.equal((await checkout({ itemId, tier })).status, status);
    assert.deepEqual(calls.accounts, []);
    assert.deepEqual(calls.sessions, []);
  }
});

test("requires a payout account that belongs to the seller and can receive funds", async () => {
  for (const options of [
    { connectId: null },
    { account: { metadata: { nexgigs_user_id: "another-seller" } } },
    { account: { capabilities: { transfers: "pending" } } },
    { account: { payouts_enabled: false } },
  ]) {
    const { calls, checkout } = setup(options);
    assert.equal((await checkout()).status, 409);
    assert.deepEqual(calls.sessions, []);
  }
});

test("prices the selected package from the database and sends a test destination charge", async () => {
  const { calls, checkout } = setup();
  const response = await checkout({ itemId, tier: "basic", price: 1 });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { url: "https://checkout.stripe.com/test-session" });
  assert.deepEqual(calls.accounts, [accountId]);
  assert.equal(calls.sessions.length, 1);
  const [session] = calls.sessions;
  assert.equal(session.line_items[0].price_data.unit_amount, 1235);
  assert.equal(session.payment_intent_data.application_fee_amount, 93);
  assert.equal(session.payment_intent_data.transfer_data.destination, accountId);
  assert.equal(session.customer_email, "buyer@example.com");
  assert.equal(session.customer, undefined);
  assert.equal(session.success_url, `http://localhost:3000/shop/${itemId}?checkout_returned=true`);
});
