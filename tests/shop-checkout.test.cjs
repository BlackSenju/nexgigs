const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

function transpile(relativePath) {
  return ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
const evaluateRoute = compileFunction(transpile("src/app/api/stripe/shop-checkout/route.ts"), ["require", "exports", "process"]);
const quote = {};
compileFunction(transpile("src/lib/shop-quote.ts"), ["require", "exports"])(require, quote);

const itemId = "5f32b23d-e165-4a31-a136-e5d889813643";
const orderId = "0a0a0a0a-0000-4000-8000-000000000001";
const requestId = "9d1f5c2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f";
const buyerId = "buyer";
const sellerId = "seller";
const accountId = "acct_seller";

const expiresAt = Math.floor(Date.now() / 1000) + 3600;
function storedOrder(overrides = {}) {
  return {
    order_id: orderId, created: true, payment_status: "awaiting_payment", stripe_checkout_session_id: null,
    checkout_expires_at: new Date(expiresAt * 1000).toISOString(),
    total_cents: 1235, platform_fee_cents: 93, matches: true,
    lines: [{ title: "Woodworking lesson", tier: "basic", unit_price_cents: 1235, quantity: 1 }],
    ...overrides,
  };
}

function setup({
  user = { id: buyerId, email: "buyer@example.com" },
  key = "sk_test_stub",
  fee = "750",
  item = {},
  connectId = accountId,
  account = {},
  order = storedOrder(),
  orderError = null,
  attach = true,
  sessionError = null,
  existingSession = { status: "open", url: "https://checkout.stripe.com/existing" },
} = {}) {
  const calls = { queries: [], accounts: [], sessions: [], retrieved: [], rpc: [] };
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
  const admin = {
    async rpc(name, args) {
      calls.rpc.push({ name, args });
      if (name === "nexgigs_shop_order_create") return orderError ? { data: null, error: orderError } : { data: order, error: null };
      if (name === "nexgigs_shop_order_attach_checkout") return { data: attach, error: null };
      return { data: true, error: null };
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
        async create(params, options) {
          calls.sessions.push({ params, options });
          if (sessionError) throw sessionError;
          return { id: "cs_test_new", url: "https://checkout.stripe.com/test-session", expires_at: params.expires_at };
        },
        async retrieve(id) {
          calls.retrieved.push(id);
          return existingSession;
        },
      },
    },
  };

  const route = {};
  evaluateRoute((name) => {
    if (name === "@/lib/supabase/server") return { createClient: () => supabase };
    if (name === "@/lib/supabase/admin") return { createAdminClient: () => admin };
    if (name === "@/lib/stripe") return { stripe };
    if (name === "@/lib/shop-quote") return quote;
    return require(name);
  }, route, { env: { STRIPE_SECRET_KEY: key, SHOP_MARKETPLACE_FEE_BPS: fee } });
  return {
    calls,
    checkout(body = { itemId, requestId }) {
      return route.POST(new Request("http://localhost/api/stripe/shop-checkout", {
        method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
      }));
    },
  };
}

const rpcNames = (calls) => calls.rpc.map((c) => c.name);

test("rejects unauthenticated, malformed and non-test requests before lookup", async () => {
  for (const [options, body, status] of [
    [{ user: null }, { itemId }, 401],
    [{}, "{", 400],
    [{}, { itemId, tier: "unexpected" }, 400],
    [{}, { itemId: "not-a-uuid" }, 400],
    [{}, { itemId, requestId: "not-a-uuid" }, 400],
    [{ key: "sk_live_stub" }, { itemId }, 503],
    [{ key: "" }, { itemId }, 503],
    [{ fee: "10001" }, { itemId }, 503],
    [{ fee: "-5" }, { itemId }, 503],
  ]) {
    const { calls, checkout } = setup(options);
    assert.equal((await checkout(body)).status, status);
    assert.deepEqual(calls.queries, []);
    assert.deepEqual(calls.accounts, []);
    assert.deepEqual(calls.rpc, []);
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
    assert.deepEqual(calls.rpc, [], "no order is created");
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
    assert.deepEqual(calls.rpc, []);
    assert.deepEqual(calls.sessions, []);
  }
});

test("saves the order first, then builds the test destination charge from the stored row", async () => {
  const { calls, checkout } = setup();
  const response = await checkout({ itemId, tier: "basic", requestId, price: 1 });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { url: "https://checkout.stripe.com/test-session" });

  assert.deepEqual(rpcNames(calls), ["nexgigs_shop_order_create", "nexgigs_shop_order_attach_checkout"]);
  assert.deepEqual(calls.rpc[0].args, {
    p_buyer_id: buyerId, p_seller_id: sellerId, p_idempotency_key: requestId, p_fulfillment_method: "service", p_fee_bps: 750,
    p_lines: [{ item_id: itemId, title: "Woodworking lesson", listing_type: "service", tier: "basic", unit_price_cents: 1235, quantity: 1 }],
  });
  assert.deepEqual(calls.rpc[1].args, { p_order_id: orderId, p_session_id: "cs_test_new" });

  assert.equal(calls.sessions.length, 1);
  const [{ params, options }] = calls.sessions;
  assert.deepEqual(options, { idempotencyKey: `nexgigs-shop-order-${orderId}` });
  assert.equal(params.line_items[0].price_data.unit_amount, 1235);
  assert.equal(params.line_items[0].price_data.product_data.name, "Woodworking lesson (Basic)");
  assert.equal(params.payment_intent_data.application_fee_amount, 93);
  assert.equal(params.payment_intent_data.transfer_data.destination, accountId);
  assert.equal(params.metadata.nexgigs_order_id, orderId);
  assert.equal(params.metadata.nexgigs_type, "shop_purchase");
  assert.deepEqual(params.payment_intent_data.metadata, params.metadata);
  assert.equal(params.client_reference_id, orderId);
  assert.equal(params.customer_email, "buyer@example.com");
  assert.equal(params.success_url, `http://localhost/orders/${orderId}?checkout=returned`);
  assert.equal(params.cancel_url, `http://localhost/shop/${itemId}`);
  assert.equal(params.expires_at, expiresAt, "the expiry stored with the order, so a repeat sends identical parameters");
});

test("a missing request ID still gets its own order", async () => {
  const { calls, checkout } = setup();
  assert.equal((await checkout({ itemId })).status, 200);
  assert.match(calls.rpc[0].args.p_idempotency_key, /^[0-9a-f-]{36}$/);
});

test("omits the application fee when the stored fee is zero", async () => {
  const { calls, checkout } = setup({ order: storedOrder({ platform_fee_cents: 0 }) });
  assert.equal((await checkout()).status, 200);
  assert.equal("application_fee_amount" in calls.sessions[0].params.payment_intent_data, false);
});

test("a repeated request reopens the same checkout instead of starting another", async () => {
  const open = setup({ order: storedOrder({ created: false, stripe_checkout_session_id: "cs_test_old" }) });
  assert.deepEqual(await (await open.checkout()).json(), { url: "https://checkout.stripe.com/existing" });
  assert.deepEqual(open.calls.retrieved, ["cs_test_old"]);
  assert.deepEqual(open.calls.sessions, []);

  const complete = setup({
    order: storedOrder({ created: false, stripe_checkout_session_id: "cs_test_old" }),
    existingSession: { status: "complete", url: null },
  });
  assert.deepEqual(await (await complete.checkout()).json(), { url: `http://localhost/orders/${orderId}` });

  const expiredSession = setup({
    order: storedOrder({ created: false, stripe_checkout_session_id: "cs_test_old" }),
    existingSession: { status: "expired", url: null },
  });
  const expiredResponse = await expiredSession.checkout();
  assert.equal(expiredResponse.status, 409);
  assert.equal((await expiredResponse.json()).restart, true, "the page starts a fresh attempt");

  const paid = setup({ order: storedOrder({ created: false, payment_status: "paid", stripe_checkout_session_id: "cs_test_old" }) });
  assert.deepEqual(await (await paid.checkout()).json(), { url: `http://localhost/orders/${orderId}` });
  assert.deepEqual(paid.calls.retrieved, []);

  for (const status of ["expired", "failed", "cancelled"]) {
    const ended = setup({ order: storedOrder({ created: false, payment_status: status }) });
    const response = await ended.checkout();
    assert.equal(response.status, 409, status);
    assert.equal((await response.json()).restart, true);
    assert.deepEqual(ended.calls.sessions, []);
  }

  const unattached = setup({ order: storedOrder({ created: false }) });
  assert.equal((await unattached.checkout()).status, 200);
  assert.equal(unattached.calls.sessions.length, 1, "Stripe's idempotency key returns any session made earlier");

  const reused = setup({ order: storedOrder({ created: false, matches: false }) });
  assert.equal((await reused.checkout()).status, 409);
  assert.deepEqual(reused.calls.sessions, []);
});

test("only a refused Stripe request cancels the order it created", async () => {
  const refused = Object.assign(new Error("bad param"), { type: "StripeInvalidRequestError" });
  const { calls, checkout } = setup({ sessionError: refused });
  assert.equal((await checkout()).status, 502);
  assert.deepEqual(rpcNames(calls), ["nexgigs_shop_order_create", "nexgigs_shop_order_cancel_unstarted"]);
  assert.deepEqual(calls.rpc[1].args, { p_order_id: orderId, p_reason: "stripe_session_refused" });

  // A timeout may have made a session, so the order stays open for Stripe's expiry event.
  const timeout = setup({ sessionError: Object.assign(new Error("socket hang up"), { type: "StripeConnectionError" }) });
  assert.equal((await timeout.checkout()).status, 502);
  assert.deepEqual(rpcNames(timeout.calls), ["nexgigs_shop_order_create"]);

  // A repeat that collides with the first attempt (lock or idempotency conflict)
  // must never cancel the first attempt's live session.
  for (const type of ["StripeIdempotencyError", "StripeInvalidRequestError", "StripeAPIError"]) {
    const repeat = setup({
      order: storedOrder({ created: false }),
      sessionError: Object.assign(new Error("conflict"), { type, statusCode: 409 }),
    });
    const response = await repeat.checkout();
    assert.equal(response.status, 409, type);
    assert.deepEqual(rpcNames(repeat.calls), ["nexgigs_shop_order_create"], type);
  }
});

test("a checkout too close to its stored expiry starts over instead of calling Stripe", async () => {
  const late = setup({
    order: storedOrder({ created: false, checkout_expires_at: new Date(Date.now() + 20 * 60e3).toISOString() }),
  });
  const response = await late.checkout();
  assert.equal(response.status, 409);
  assert.equal((await response.json()).restart, true);
  assert.deepEqual(late.calls.sessions, []);
});

test("never hands out a session the order didn't record, and stops if the order can't be saved", async () => {
  const conflict = setup({ attach: false });
  const response = await conflict.checkout();
  assert.equal(response.status, 409);
  assert.equal((await response.json()).url, undefined, "the unrecorded session's URL is never returned");

  const unsaved = setup({ orderError: { code: "23514" } });
  assert.equal((await unsaved.checkout()).status, 500);
  assert.deepEqual(unsaved.calls.sessions, []);
});
