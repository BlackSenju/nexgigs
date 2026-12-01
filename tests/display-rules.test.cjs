// Display rules the refreshed UI relies on: distance is only ever shown as a
// band, and the "you get" amount a seller sees matches what the order ledger
// charges (supabase/migrations/20261203000000_shop_fulfillment.sql).
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

function load(relativePath) {
  const file = resolve(__dirname, "..", relativePath);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(require, exports);
  return exports;
}

const { distanceBand } = load("src/lib/distance-band.ts");
const fees = load("src/lib/fees.ts");

// ── Distance bands ──────────────────────────────────────────────────────────

test("distance is shown as a band, never an exact figure", () => {
  assert.equal(distanceBand(0), "Under 1 mi");
  assert.equal(distanceBand(0.04), "Under 1 mi");
  assert.equal(distanceBand(0.99), "Under 1 mi");
  assert.equal(distanceBand(1), "1–3 mi");
  assert.equal(distanceBand(2.7), "1–3 mi");
  assert.equal(distanceBand(3), "3–5 mi");
  assert.equal(distanceBand(7.31), "5–10 mi");
  assert.equal(distanceBand(10), "10–25 mi");
  assert.equal(distanceBand(25), "25–50 mi");
  assert.equal(distanceBand(49.9), "25–50 mi");
  assert.equal(distanceBand(50), "50+ mi");
  assert.equal(distanceBand(1200), "50+ mi");
});

test("no band is invented when the distance is unknown or invalid", () => {
  for (const value of [null, undefined, Number.NaN, -1, Infinity, "3"]) {
    assert.equal(distanceBand(value), null);
  }
});

test("two nearby places in the same band are indistinguishable", () => {
  assert.equal(distanceBand(1.1), distanceBand(2.9));
});

// ── Seller fees ─────────────────────────────────────────────────────────────

test("parseFeeBps accepts 0 to 10000 and rejects anything else", () => {
  assert.equal(fees.parseFeeBps("1000"), 1000);
  assert.equal(fees.parseFeeBps("0"), 0);
  assert.equal(fees.parseFeeBps("10000"), 10000);
  assert.equal(fees.parseFeeBps(undefined), fees.DEFAULT_SHOP_FEE_BPS);
  for (const bad of ["", "10001", "-1", "10.5", "ten", "1e3", "123456"]) {
    assert.equal(fees.parseFeeBps(bad), null);
  }
});

test("sellerNet matches the ledger: fee on items only, rounded half up", () => {
  // 10% of $12.35 is 123.5 cents, which the ledger rounds up to 124.
  assert.deepEqual(fees.sellerNet({ itemsCents: 1235, feeBps: 1000 }), {
    itemsCents: 1235, passThroughCents: 0, feeCents: 124, netCents: 1111,
  });
  // The SQL is ((subtotal * bps + 5000) / 10000) in integer arithmetic.
  for (const [itemsCents, feeBps] of [[100, 1000], [999, 1000], [1235, 750], [99999999, 1000], [1, 1], [505, 990]]) {
    const expected = Math.floor((itemsCents * feeBps + 5000) / 10000);
    assert.equal(fees.sellerNet({ itemsCents, feeBps }).feeCents, expected);
  }
});

test("delivery and shipping charges pass through to the seller without a fee", () => {
  assert.deepEqual(fees.sellerNet({ itemsCents: 2000, passThroughCents: 500, feeBps: 1000 }), {
    itemsCents: 2000, passThroughCents: 500, feeCents: 200, netCents: 2300,
  });
});

test("sellerNet refuses amounts it can't state honestly", () => {
  for (const input of [
    { itemsCents: -1, feeBps: 1000 },
    { itemsCents: 10.5, feeBps: 1000 },
    { itemsCents: 1000, feeBps: 10001 },
    { itemsCents: 1000, feeBps: -1 },
    { itemsCents: 1000, passThroughCents: -5, feeBps: 1000 },
    { itemsCents: Number.NaN, feeBps: 1000 },
  ]) {
    assert.equal(fees.sellerNet(input), null);
  }
});

test("feePercentLabel reads naturally", () => {
  assert.equal(fees.feePercentLabel(1000), "10%");
  assert.equal(fees.feePercentLabel(750), "7.5%");
  assert.equal(fees.feePercentLabel(0), "0%");
  assert.equal(fees.feePercentLabel(1), "0.01%");
});
