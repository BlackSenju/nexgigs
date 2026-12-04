// Pure rules for shop orders: listing quotes, status wording, and how Stripe
// events map onto the ledger and its follow-ups.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

function load(relativePath) {
  const { outputText } = ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  // "@/lib/x" imports resolve to src/lib/x.ts.
  const localRequire = (name) => (name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`) : require(name));
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

const { dollarsToCents, quoteListing, lineLabel } = load("src/lib/shop-quote.ts");
const { orderStatusCopy, disputeNote, sellerPayoutCents } = load("src/lib/shop-order-status.ts");
const { shopActionFromEvent, applyShopStripeEvent } = load("src/lib/shop-order-events.ts");
const fulfillmentModule = (() => {
  const quoteModule = load("src/lib/shop-quote.ts");
  const { outputText } = ts.transpileModule(readFileSync(resolve(__dirname, "..", "src/lib/shop-fulfillment.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => (name === "@/lib/shop-quote" ? quoteModule : require(name)), exports);
  return exports;
})();
const { offeredMethods, maxQuantity } = fulfillmentModule;

const ORDER = "a1b2c3d4-0000-4000-8000-000000000001";
const listing = (overrides = {}) => ({
  id: "item-1", title: "Woodworking lesson", listing_type: "service",
  price: "30.00", price_basic: "12.35", price_standard: null, price_premium: "", ...overrides,
});

test("listing prices become whole cents", () => {
  assert.equal(dollarsToCents("12.35"), 1235);
  assert.equal(dollarsToCents(19.99), 1999);
  assert.equal(dollarsToCents("0.1"), 10);
  assert.equal(dollarsToCents("1.005"), 101, "half up on the exact decimal, not the float");
  assert.equal(dollarsToCents(1.005), 101);
  assert.equal(dollarsToCents("0.994"), 99);
  assert.equal(dollarsToCents("0.995"), 100);
  assert.equal(dollarsToCents(" 12 "), 1200);
  assert.equal(dollarsToCents("12.3"), 1230);
  assert.equal(dollarsToCents(30), 3000);
  for (const bad of [null, undefined, "", "abc", "-1", "1e3", "1.", ".5", Infinity, NaN]) {
    assert.equal(dollarsToCents(bad), null, String(bad));
  }
});

test("quotes take the price from the listing and the method from its type", () => {
  assert.deepEqual(quoteListing(listing(), null), {
    ok: true, fulfillmentMethod: "service",
    line: { item_id: "item-1", title: "Woodworking lesson", listing_type: "service", tier: null, unit_price_cents: 3000, quantity: 1 },
  });
  assert.equal(quoteListing(listing(), "basic").line.unit_price_cents, 1235);
  assert.equal(quoteListing(listing({ listing_type: "digital" }), null).fulfillmentMethod, "digital");
  assert.equal(quoteListing(listing({ listing_type: "experience" }), null).fulfillmentMethod, "service");

  for (const type of ["subscription", "mystery"]) {
    assert.deepEqual(quoteListing(listing({ listing_type: type }), null),
      { ok: false, status: 409, error: "Checkout is unavailable for this listing" });
  }
  for (const [overrides, tier] of [[{}, "standard"], [{}, "premium"], [{ price: "0.99" }, null], [{ price: "1000000" }, null], [{ price: null }, null]]) {
    const result = quoteListing(listing(overrides), tier);
    assert.equal(result.ok, false);
    assert.equal(result.status, 400);
  }
  assert.equal(quoteListing(listing({ price: "1.00" }), null).line.unit_price_cents, 100, "$1 is the minimum");
});

test("products need the buyer's method and a quantity from 1 to 10", () => {
  const product = listing({ listing_type: "product", price: "12.00" });
  assert.deepEqual(quoteListing(product, null), { ok: false, status: 400, error: "Choose pickup, delivery or shipping" });
  assert.equal(quoteListing(product, null, { fulfillmentMethod: "digital" }).ok, false);
  for (const method of ["pickup", "local_delivery", "shipping"]) {
    const result = quoteListing(product, null, { fulfillmentMethod: method, quantity: 3 });
    assert.equal(result.fulfillmentMethod, method);
    assert.equal(result.line.quantity, 3);
  }
  for (const quantity of [0, 11, 2.5, -1]) {
    assert.equal(quoteListing(product, null, { fulfillmentMethod: "pickup", quantity }).ok, false, String(quantity));
  }
  assert.equal(quoteListing(listing(), null, { quantity: 2 }).ok, false, "services are bought singly");
  assert.equal(quoteListing(listing(), null, { fulfillmentMethod: "pickup" }).ok, false);
  assert.equal(quoteListing(listing(), null, { fulfillmentMethod: "service" }).ok, true);
});

test("line titles are trimmed and capped for the snapshot", () => {
  assert.equal(quoteListing(listing({ title: `  ${"x".repeat(250)}  ` }), null).line.title.length, 200);
  assert.equal(quoteListing(listing({ title: "   " }), null).line.title, "Shop listing");
  assert.equal(lineLabel({ title: "Lesson", tier: "basic" }), "Lesson (Basic)");
  assert.equal(lineLabel({ title: "Lesson", tier: null }), "Lesson");
});

const FUTURE = new Date(Date.now() + 3600e3).toISOString();
const base = {
  payment_status: "paid", dispute_status: "none", needs_review: false, checkout_expires_at: FUTURE,
  total_cents: 3000, refunded_cents: 0, platform_fee_cents: 300,
};

test("status wording states only what Stripe confirmed", () => {
  const statuses = ["awaiting_payment", "paid", "failed", "expired", "cancelled", "refunded", "partially_refunded"];
  for (const status of statuses) {
    for (const role of ["buyer", "seller"]) {
      const copy = orderStatusCopy({ ...base, payment_status: status, refunded_cents: 1000 }, role, "Sal S.");
      assert.ok(copy.label && copy.detail, `${status}/${role}`);
      assert.doesNotMatch(`${copy.label} ${copy.detail}`, /escrow|held|hold|guarantee|protected|released/i);
      assert.equal(copy.pending, status === "awaiting_payment");
    }
  }
  assert.match(orderStatusCopy(base, "buyer", "Sal S.").detail, /Sal S\./);
  assert.match(orderStatusCopy(base, "seller", "Bea B.").detail, /Deliver this order to Bea B\./);
  assert.equal(orderStatusCopy({ ...base, payment_status: "expired" }, "buyer", "x").detail, "No payment was taken.");
  assert.equal(orderStatusCopy({ ...base, payment_status: "partially_refunded", refunded_cents: 1000 }, "buyer", "x").detail,
    "$10.00 of $30.00 was refunded.");
  assert.equal(disputeNote("none"), null);
  assert.match(disputeNote("open"), /open/);
});

test("the seller payout is shown only for a settled, undisputed payment", () => {
  assert.equal(sellerPayoutCents(base), 2700);
  assert.equal(sellerPayoutCents({ ...base, dispute_status: "open" }), null);
  for (const status of ["awaiting_payment", "refunded", "partially_refunded", "expired"]) {
    assert.equal(sellerPayoutCents({ ...base, payment_status: status }), null, status);
  }
});

// ── Stripe event mapping ──

const session = (overrides = {}) => ({
  id: "cs_test_1", payment_status: "paid", amount_total: 3000, currency: "usd", payment_intent: "pi_1",
  metadata: { nexgigs_type: "shop_purchase", nexgigs_order_id: ORDER.toUpperCase() }, ...overrides,
});
const event = (type, object, id = "evt_1") => ({ id, type, data: { object } });

test("checkout session events map to payment actions for shop orders only", () => {
  assert.deepEqual(shopActionFromEvent(event("checkout.session.completed", session())), {
    action: "paid", orderId: ORDER, sessionId: "cs_test_1", paymentIntentId: "pi_1", amountCents: 3000, currency: "usd",
    refundedCents: null, disputeStatus: null,
  });
  assert.equal(shopActionFromEvent(event("checkout.session.async_payment_succeeded", session({ payment_status: "unpaid" }))).action, "paid");
  assert.equal(shopActionFromEvent(event("checkout.session.async_payment_failed", session())).action, "payment_failed");
  assert.equal(shopActionFromEvent(event("checkout.session.expired", session({ payment_intent: null }))).action, "expired");
  assert.equal(shopActionFromEvent(event("checkout.session.completed", session({ payment_status: "unpaid" }))), null,
    "a delayed payment method pays in a later event");
  assert.equal(shopActionFromEvent(event("checkout.session.completed", session({ payment_intent: { id: "pi_obj" } }))).paymentIntentId, "pi_obj");

  for (const metadata of [{}, { nexgigs_type: "subscription", nexgigs_order_id: ORDER }, { nexgigs_type: "shop_purchase" },
    { nexgigs_type: "shop_purchase", nexgigs_order_id: "not-a-uuid" }, null]) {
    assert.equal(shopActionFromEvent(event("checkout.session.completed", session({ metadata }))), null,
      "gig, subscription and pre-ledger shop sessions are left to the existing handlers");
  }
  assert.equal(shopActionFromEvent(event("payment_intent.succeeded", {})), null);
});

test("refund and dispute events map by payment", () => {
  assert.deepEqual(shopActionFromEvent(event("charge.refunded", { payment_intent: "pi_1", amount_refunded: 500, metadata: {} })), {
    action: "refund", orderId: null, sessionId: null, paymentIntentId: "pi_1", amountCents: null, currency: null,
    refundedCents: 500, disputeStatus: null,
  });
  assert.equal(shopActionFromEvent(event("charge.refunded", { payment_intent: null, amount_refunded: 5 })), null);
  const dispute = (type, status) => shopActionFromEvent(event(type, { payment_intent: "pi_1", status }));
  assert.equal(dispute("charge.dispute.created", "needs_response").disputeStatus, "open");
  assert.equal(dispute("charge.dispute.closed", "won").disputeStatus, "won");
  assert.equal(dispute("charge.dispute.closed", "warning_closed").disputeStatus, "won");
  assert.equal(dispute("charge.dispute.closed", "lost").disputeStatus, "lost");
  assert.equal(dispute("charge.dispute.closed", "under_review"), null);
  assert.equal(dispute("charge.dispute.updated", "under_review"), null);
});

function deps(results, { metadata = null, notifyFails = false, rpcError = null } = {}) {
  const calls = { apply: [], notify: [], alerts: [], lookups: [] };
  const queue = [...results];
  return {
    calls,
    deps: {
      async applyEvent(args) {
        calls.apply.push(args);
        return rpcError ? { data: null, error: { message: rpcError } } : { data: queue.shift(), error: null };
      },
      async retrievePaymentIntentMetadata(id) { calls.lookups.push(id); return metadata; },
      async orderTitle() { return "Woodworking lesson"; },
      async notify(input) { calls.notify.push(input); if (notifyFails) throw new Error("push down"); },
      async alert(message) { calls.alerts.push(message); },
    },
  };
}

const paidEvent = event("checkout.session.completed", session());
const applied = (from, to) => ({ outcome: "applied", order_id: ORDER, buyer_id: "buyer", seller_id: "seller", from_status: from, to_status: to });

test("a recorded payment notifies the buyer and seller once", async () => {
  const { calls, deps: d } = deps([applied("awaiting_payment", "paid")]);
  assert.equal(await applyShopStripeEvent(paidEvent, d), "handled");
  assert.equal(calls.apply.length, 1);
  assert.deepEqual({ ...calls.apply[0] }, {
    p_event_id: "evt_1", p_event_type: "checkout.session.completed", p_action: "paid", p_order_id: ORDER,
    p_session_id: "cs_test_1", p_payment_intent_id: "pi_1", p_amount_cents: 3000, p_currency: "usd",
    p_refunded_cents: null, p_dispute_status: null,
  });
  assert.deepEqual(calls.notify.map((n) => [n.userId, n.type, n.title, n.link]), [
    ["buyer", "order", "Payment confirmed", `/orders/${ORDER}`],
    // The seller lands on their buttons; the buyer on the order itself.
    ["seller", "order", "New paid order", `/orders/${ORDER}#seller-actions`],
  ]);
  assert.match(calls.notify[1].body, /Woodworking lesson/);
  assert.deepEqual(calls.alerts, []);

  for (const outcome of ["duplicate", "ignored", "unknown_order"]) {
    const quiet = deps([{ outcome }]);
    assert.equal(await applyShopStripeEvent(paidEvent, quiet.deps), "handled", "shop events stop at the ledger");
    assert.deepEqual(quiet.calls.notify, []);
  }
});

test("follow-ups never undo a recorded event", async () => {
  const failing = deps([applied("awaiting_payment", "paid")], { notifyFails: true });
  assert.equal(await applyShopStripeEvent(paidEvent, failing.deps), "handled", "a failed notification still acknowledges");

  const late = deps([applied("expired", "paid")]);
  assert.equal(await applyShopStripeEvent(paidEvent, late.deps), "handled");
  assert.match(late.calls.alerts[0], /paid after it closed \(expired\)/);

  const mismatch = deps([{ outcome: "mismatch", order_id: ORDER }]);
  assert.equal(await applyShopStripeEvent(paidEvent, mismatch.deps), "handled");
  assert.match(mismatch.calls.alerts[0], /did not match Stripe event evt_1/);
  assert.deepEqual(mismatch.calls.notify, []);

  await assert.rejects(applyShopStripeEvent(paidEvent, deps([], { rpcError: "db down" }).deps), /db down/,
    "a database failure makes the webhook fail so Stripe resends");
});

test("a refund for a payment the ledger hasn't recorded yet is resent; other payments are ignored", async () => {
  const refund = event("charge.refunded", { payment_intent: "pi_9", amount_refunded: 500, metadata: {} });

  const ours = deps([{ outcome: "unknown_order" }, { outcome: "retry", order_id: ORDER }],
    { metadata: { nexgigs_type: "shop_purchase", nexgigs_order_id: ORDER } });
  assert.equal(await applyShopStripeEvent(refund, ours.deps), "retry");
  assert.deepEqual(ours.calls.lookups, ["pi_9"]);
  assert.equal(ours.calls.apply[1].p_order_id, ORDER);

  const gig = deps([{ outcome: "unknown_order" }], { metadata: { nexgigs_job_id: "job-1" } });
  assert.equal(await applyShopStripeEvent(refund, gig.deps), "not_shop", "left to the gig handlers");
  assert.equal(gig.calls.apply.length, 1, "no second ledger call for a gig payment");

  const partial = deps([applied("paid", "partially_refunded")]);
  assert.equal(await applyShopStripeEvent(refund, partial.deps), "handled");
  assert.deepEqual(partial.calls.notify.map((n) => n.title), ["Partial refund issued", "Order partly refunded"]);

  // A second partial refund keeps the same label but is new money back.
  const second = deps([applied("partially_refunded", "partially_refunded")]);
  assert.equal(await applyShopStripeEvent(refund, second.deps), "handled");
  assert.deepEqual(second.calls.notify.map((n) => n.title), ["Partial refund issued", "Order partly refunded"]);
  const same = deps([applied("paid", "paid")]);
  await applyShopStripeEvent(refund, same.deps);
  assert.deepEqual(same.calls.notify, [], "no change, no notification");

  const sessionEvent = deps([{ outcome: "unknown_order" }]);
  assert.equal(await applyShopStripeEvent(paidEvent, sessionEvent.deps), "handled");
  assert.deepEqual(sessionEvent.calls.lookups, [], "sessions carry their order ID, so no lookup");
});

test("an unmatched payment or an elapsed checkout window never reads as waiting", () => {
  const review = orderStatusCopy({ ...base, payment_status: "awaiting_payment", needs_review: true }, "buyer", "x");
  assert.equal(review.label, "Payment under review");
  assert.equal(review.pending, false);
  assert.equal(sellerPayoutCents({ ...base, needs_review: true }), null);

  const past = new Date(Date.now() - 60e3).toISOString();
  const lapsed = orderStatusCopy({ ...base, payment_status: "awaiting_payment", checkout_expires_at: past }, "buyer", "x");
  assert.deepEqual([lapsed.label, lapsed.detail, lapsed.pending], ["Checkout not completed", "No payment was recorded.", false]);
  assert.equal(orderStatusCopy({ ...base, payment_status: "refunded", needs_review: true, refunded_cents: 3000 }, "buyer", "x").label,
    "Refunded", "a completed refund is the final word");
});

test("disputes alert the team, and non-shop events go to the existing handlers", async () => {
  const dispute = event("charge.dispute.created", { payment_intent: "pi_1", status: "needs_response" });
  const d = deps([applied("paid", "paid")]);
  assert.equal(await applyShopStripeEvent(dispute, d.deps), "handled");
  assert.match(d.calls.alerts[0], /dispute on shop order .* is now open/);
  assert.deepEqual(d.calls.notify, []);

  const other = deps([]);
  assert.equal(await applyShopStripeEvent(event("customer.subscription.updated", {}), other.deps), "not_shop");
  assert.deepEqual(other.calls.apply, []);
});

test("a listing offers pickup only once the seller has saved a pickup spot", () => {
  const item = {
    listing_type: "product", pickup_enabled: true, local_delivery_enabled: true, delivery_radius_miles: 10,
    delivery_fee_cents: 500, shipping_enabled: true, shipping_fee_cents: 799, stock_quantity: 4,
  };
  assert.deepEqual(offeredMethods(item).map((o) => o.method), ["pickup", "local_delivery", "shipping"]);
  assert.deepEqual(offeredMethods(item, false).map((o) => o.method), ["local_delivery", "shipping"]);
  assert.deepEqual(offeredMethods({ ...item, listing_type: "service" }), []);
  assert.equal(maxQuantity(item), 4);
  assert.equal(maxQuantity({ ...item, stock_quantity: null }), 10);
  assert.equal(maxQuantity({ ...item, stock_quantity: 0 }), 0);
});
