// Pure rules behind the seller's order controls: what can still be refunded,
// how typed amounts become cents, what the order says once fulfilled or
// cancelled, and how the refund action calls Stripe.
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
  compileFunction(outputText, ["require", "exports"])(require, exports);
  return exports;
}

const { refundableCents, parseRefundAmount, refundOutcome } = load("src/lib/shop-refunds.ts");
const { orderStatusCopy, sellerCanAct, fulfillmentWords } = load("src/lib/shop-order-status.ts");

const order = (overrides = {}) => ({
  payment_status: "paid", dispute_status: "none", needs_review: false,
  checkout_expires_at: "2026-12-01T00:00:00Z", total_cents: 4000, refunded_cents: 0,
  fulfillment_method: "shipping", fulfillment_status: "unfulfilled", paid_at: "2026-12-01T00:00:00Z",
  ...overrides,
});

test("what is left to refund counts accepted and pending refunds once", () => {
  assert.equal(refundableCents(4000, 0, []), 4000);
  assert.equal(refundableCents(4000, 0, [{ amount_cents: 1000, status: "requested" }]), 3000);
  // Stripe's total already includes the succeeded refund.
  assert.equal(refundableCents(4000, 1000, [{ amount_cents: 1000, status: "succeeded" }]), 3000);
  // Our record arrives before Stripe's webhook.
  assert.equal(refundableCents(4000, 0, [{ amount_cents: 1000, status: "succeeded" }]), 3000);
  assert.equal(refundableCents(4000, 0, [{ amount_cents: 1000, status: "failed" }]), 4000);
  assert.equal(refundableCents(4000, 4000, [{ amount_cents: 500, status: "requested" }]), 0, "never negative");
});

test("typed refund amounts become exact cents", () => {
  assert.deepEqual(parseRefundAmount("12", 4000), { ok: true, cents: 1200 });
  assert.deepEqual(parseRefundAmount(" $12.5 ", 4000), { ok: true, cents: 1250 });
  assert.deepEqual(parseRefundAmount("0.07", 4000), { ok: true, cents: 7 });
  assert.deepEqual(parseRefundAmount("1,000.00", 200000), { ok: true, cents: 100000 });
  assert.equal(parseRefundAmount("12.345", 4000).ok, false);
  assert.equal(parseRefundAmount("abc", 4000).ok, false);
  assert.equal(parseRefundAmount("-5", 4000).ok, false);
  assert.match(parseRefundAmount("0", 4000).error, /above \$0/);
  assert.match(parseRefundAmount("40.01", 4000).error, /up to \$40\.00/);
});

test("only Stripe's accepted statuses count as a refund going through", () => {
  assert.equal(refundOutcome("succeeded"), "succeeded");
  assert.equal(refundOutcome("pending"), "succeeded");
  assert.equal(refundOutcome("failed"), "failed");
  assert.equal(refundOutcome("canceled"), "failed");
  assert.equal(refundOutcome(null), "failed");
});

test("the seller's controls follow the order's state", () => {
  assert.deepEqual(sellerCanAct(order()), { fulfill: true, refund: true, cancel: true });
  assert.deepEqual(sellerCanAct(order({ fulfillment_status: "fulfilled" })), { fulfill: false, refund: true, cancel: false });
  assert.deepEqual(sellerCanAct(order({ fulfillment_status: "cancelled" })), { fulfill: false, refund: false, cancel: false });
  assert.deepEqual(sellerCanAct(order({ payment_status: "refunded" })), { fulfill: false, refund: false, cancel: false });
  assert.deepEqual(sellerCanAct(order({ dispute_status: "open" })), { fulfill: false, refund: false, cancel: false });
  assert.deepEqual(sellerCanAct(order({ needs_review: true })), { fulfill: false, refund: false, cancel: false });
  assert.deepEqual(sellerCanAct(order({ paid_at: null, payment_status: "awaiting_payment" })), { fulfill: false, refund: false, cancel: false });
  assert.equal(sellerCanAct(order({ payment_status: "partially_refunded" })).fulfill, true);
});

test("each fulfillment method gets its own words", () => {
  assert.deepEqual(fulfillmentWords("shipping"), { action: "Mark as shipped", done: "Shipped" });
  assert.deepEqual(fulfillmentWords("pickup"), { action: "Mark as picked up", done: "Picked up" });
  assert.deepEqual(fulfillmentWords("service"), { action: "Mark as done", done: "Done" });
  assert.deepEqual(fulfillmentWords(undefined), { action: "Mark as fulfilled", done: "Fulfilled" });
});

test("fulfilled and cancelled orders say so", () => {
  const shipped = orderStatusCopy(order({ fulfillment_status: "fulfilled" }), "buyer", "Sal S.");
  assert.equal(shipped.label, "Shipped");
  assert.match(shipped.detail, /Sal S\. marked this order shipped/);
  const partly = orderStatusCopy(order({ fulfillment_status: "fulfilled", payment_status: "partially_refunded", refunded_cents: 1000 }), "seller", "Bea B.");
  assert.match(partly.detail, /You marked this order shipped\. \$10\.00 of \$40\.00 was refunded/);

  const waiting = orderStatusCopy(order({ fulfillment_status: "cancelled" }), "buyer", "Sal S.");
  assert.equal(waiting.label, "Cancelled");
  assert.match(waiting.detail, /refund is on its way/);
  const done = orderStatusCopy(order({ fulfillment_status: "cancelled", payment_status: "refunded", refunded_cents: 4000 }), "buyer", "Sal S.");
  assert.match(done.detail, /\$40\.00 was refunded/);

  // Unfulfilled paid orders keep the next-step wording.
  assert.equal(orderStatusCopy(order(), "seller", "Bea B.").label, "Paid");
});

test("refunds reverse the seller's share and return the NexGigs fee, once per request", () => {
  const source = readFileSync(resolve(__dirname, "../src/lib/actions/shop-orders.ts"), "utf8");
  assert.match(source, /reverse_transfer: true/);
  assert.match(source, /refund_application_fee: true/);
  assert.match(source, /idempotencyKey: `nexgigs-shop-refund-\$\{request\.refund_id\}`/);
  // The refund request runs as the service role only after the seller is known.
  assert.match(source, /auth\.getUser\(\)[\s\S]*nexgigs_shop_order_refund_request/);
  assert.match(source, /p_actor: "seller"/);
});

test("a refund retry can't change the amount, and an unsaved result isn't reported as done", () => {
  const source = readFileSync(resolve(__dirname, "../src/lib/actions/shop-orders.ts"), "utf8");
  // The same key replays the first request: a changed amount is refused, not quietly swapped.
  assert.match(source, /!cancel && amountCents !== null && request\.amount_cents !== amountCents/);
  assert.match(source, /refund is already in progress/);
  // Stripe accepted but the order wasn't updated: retry once, then ask the seller to tap again.
  assert.match(source, /if \(resultError\) \(\{ data: resultData, error: resultError \} = await recordResult\(\)\);/);
  assert.match(source, /if \(resultError && outcome !== "failed"\) \{[\s\S]*?return \{ ok: false/);
});
