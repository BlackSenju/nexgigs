// Pure rules behind order reviews (what's shown, when the buyer can still
// review) and the refund.failed webhook handler, with fake dependencies.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const loaded = new Map();
function load(relativePath) {
  if (loaded.has(relativePath)) return loaded.get(relativePath);
  const { outputText } = ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  loaded.set(relativePath, exports);
  // "@/lib/x" imports resolve to src/lib/x.ts.
  const localRequire = (name) => name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`) : require(name);
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

const { toReviewSummary, reviewerName, reviewWindowOpen, REVIEW_WINDOW_DAYS } = load("src/lib/shop-reviews.ts");
const { refundFailureFromEvent, applyShopRefundFailure } = load("src/lib/shop-refund-events.ts");

const ORDER = "a0000000-0000-4000-8000-000000000001";
const REFUND = "a0000000-0000-4000-8000-000000000002";

test("review summaries drop anything malformed and show nothing without reviews", () => {
  assert.deepEqual(toReviewSummary(null), { count: 0, average: null, reviews: [] });
  assert.deepEqual(toReviewSummary({ count: 0, average: null, reviews: [] }).reviews, []);
  const summary = toReviewSummary({
    count: 3, average: "4.3",
    reviews: [
      { rating: 5, comment: "Great", created_at: "2026-12-01T00:00:00Z", first_name: "Bea", last_initial: "B" },
      { rating: 9, comment: "bad row" },
      { rating: 4, comment: "   ", created_at: "2026-11-01T00:00:00Z", first_name: null },
      null,
    ],
  });
  assert.equal(summary.count, 3);
  assert.equal(summary.average, 4.3);
  assert.equal(summary.reviews.length, 2);
  assert.equal(summary.reviews[1].comment, null, "blank comments become none");
});

test("reviewers are shown by first name and initial only", () => {
  assert.equal(reviewerName({ first_name: "Bea", last_initial: "B" }), "Bea B.");
  assert.equal(reviewerName({ first_name: "Bea", last_initial: null }), "Bea");
  assert.equal(reviewerName({ first_name: null, last_initial: "B" }), "A buyer");
});

test("the review window opens on fulfilment and closes after 90 days, like the database", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  const daysAgo = (n) => new Date(now.getTime() - n * 86400000).toISOString();
  assert.equal(REVIEW_WINDOW_DAYS, 90);
  const order = (o) => ({ fulfillment_status: "fulfilled", payment_status: "paid", dispute_status: "none", fulfilled_at: daysAgo(1), ...o });
  assert.equal(reviewWindowOpen(order({ fulfillment_status: "unfulfilled", fulfilled_at: null }), now), false);
  assert.equal(reviewWindowOpen(order({ fulfillment_status: "cancelled", fulfilled_at: null }), now), false);
  assert.equal(reviewWindowOpen(order(), now), true);
  assert.equal(reviewWindowOpen(order({ fulfilled_at: daysAgo(90) }), now), true);
  assert.equal(reviewWindowOpen(order({ fulfilled_at: daysAgo(91) }), now), false);
  assert.equal(reviewWindowOpen(order({ payment_status: "partially_refunded" }), now), true);
  assert.equal(reviewWindowOpen(order({ payment_status: "refunded" }), now), false);
  assert.equal(reviewWindowOpen(order({ dispute_status: "open" }), now), false);
  assert.equal(reviewWindowOpen(order({ dispute_status: "lost" }), now), false);
  assert.equal(reviewWindowOpen(order({ dispute_status: "won" }), now), true);

  const sql = readFileSync(resolve(__dirname, "../supabase/migrations/20261208000000_shop_order_messages_reviews.sql"), "utf8");
  assert.match(sql, /interval '90 days'/);
});

const refundEvent = (overrides = {}, type = "refund.failed") => ({
  id: "evt_1", type,
  data: { object: {
    object: "refund", id: "re_123", status: "failed", failure_reason: "expired_or_canceled_card",
    metadata: { nexgigs_order_id: ORDER, nexgigs_refund_id: REFUND }, ...overrides,
  } },
});

test("only failed refunds made by the shop count", () => {
  assert.deepEqual(refundFailureFromEvent(refundEvent()),
    { refundId: REFUND, stripeRefundId: "re_123", reason: "expired_or_canceled_card" });
  assert.ok(refundFailureFromEvent(refundEvent({}, "refund.updated")));
  assert.equal(refundFailureFromEvent(refundEvent({ status: "succeeded" }, "refund.updated")), null);
  assert.equal(refundFailureFromEvent(refundEvent({ metadata: {} })), null, "gig and subscription refunds are left alone");
  assert.equal(refundFailureFromEvent(refundEvent({}, "charge.refunded")), null);
  assert.equal(refundFailureFromEvent(refundEvent({ metadata: { nexgigs_order_id: ORDER } })).refundId, null);
});

function fakeDeps(result, { error = null, notifyFails = false } = {}) {
  const calls = { marked: [], notified: [], alerts: [] };
  return {
    calls,
    deps: {
      markFailed: async (args) => { calls.marked.push(args); return { data: result, error }; },
      orderTitle: async () => "Detail kit",
      notify: async (input) => { if (notifyFails) throw new Error("down"); calls.notified.push(input); },
      alert: async (message) => { calls.alerts.push(message); },
    },
  };
}

test("a failed refund is recorded, NexGigs is alerted and both people are told, once", async () => {
  const { deps, calls } = fakeDeps({ outcome: "applied", order_id: ORDER, buyer_id: "buyer", seller_id: "seller", amount_cents: 500 });
  assert.equal(await applyShopRefundFailure(refundEvent(), deps), "handled");
  assert.deepEqual(calls.marked, [{ p_refund_id: REFUND, p_stripe_refund_id: "re_123", p_reason: "expired_or_canceled_card" }]);
  assert.equal(calls.alerts.length, 1);
  assert.match(calls.alerts[0], /\$5\.00 on shop order/);
  assert.deepEqual(calls.notified.map((n) => n.userId), ["buyer", "seller"]);
  assert.ok(calls.notified.every((n) => n.link === `/orders/${ORDER}#order-refunds`), "both open on the refunds list");

  const again = fakeDeps({ outcome: "unchanged", order_id: ORDER });
  assert.equal(await applyShopRefundFailure(refundEvent(), again.deps), "handled");
  assert.equal(again.calls.alerts.length + again.calls.notified.length, 0, "a resent event repeats nothing");
});

test("unmatched refunds alert NexGigs; database errors make Stripe resend; notifications can fail", async () => {
  const unknown = fakeDeps({ outcome: "unknown_refund" });
  assert.equal(await applyShopRefundFailure(refundEvent(), unknown.deps), "handled");
  assert.match(unknown.calls.alerts[0], /doesn't match a shop refund/);

  const broken = fakeDeps(null, { error: { message: "timeout" } });
  await assert.rejects(applyShopRefundFailure(refundEvent(), broken.deps), /could not be recorded/);

  const quiet = fakeDeps({ outcome: "applied", order_id: ORDER, buyer_id: "b", seller_id: "s", amount_cents: 100 }, { notifyFails: true });
  assert.equal(await applyShopRefundFailure(refundEvent(), quiet.deps), "handled");
  assert.equal(quiet.calls.alerts.length, 1);

  // Once recorded, a failed alert must not throw: a resend would alert nobody.
  const noDiscord = fakeDeps({ outcome: "applied", order_id: ORDER, buyer_id: "b", seller_id: "s", amount_cents: 100 });
  noDiscord.deps.alert = async () => { throw new Error("no webhook"); };
  assert.equal(await applyShopRefundFailure(refundEvent(), noDiscord.deps), "handled");
  assert.deepEqual(noDiscord.calls.notified.map((n) => n.userId), ["b", "s"], "both people are still told");

  const other = fakeDeps({});
  assert.equal(await applyShopRefundFailure({ id: "evt", type: "invoice.paid", data: { object: {} } }, other.deps), "not_shop");
  assert.equal(other.calls.marked.length, 0);
});

test("the webhook checks for refund failures before other shop events", () => {
  const route = readFileSync(resolve(__dirname, "../src/app/api/stripe/webhook/route.ts"), "utf8");
  assert.match(route, /applyShopRefundFailure[\s\S]*applyShopStripeEvent\(event, deps\)/);
  assert.match(route, /nexgigs_shop_order_refund_failed/);
});
