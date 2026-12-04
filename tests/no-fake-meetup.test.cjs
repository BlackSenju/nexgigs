// "Meetup" in the sell form was saved as local pickup, so a buyer got the
// seller's private pickup address after paying, not a public meeting place.
// The owner said to fix it in 2.0 (Dec 3): no meetup wording until meetups at
// public places are built. Older listings saved as "meetup" still sell as pickup.
const assert = require("node:assert/strict");
const { readdirSync, readFileSync, statSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const root = resolve(__dirname, "..");
const source = (path) => readFileSync(resolve(root, path), "utf8");

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

test("the sell form offers no meetup choice", () => {
  const config = source("src/app/(app)/shop/sell/sell-config.ts");
  assert.doesNotMatch(config, /value: "meetup"/);
  assert.match(config, /\{ value: "both", label: "Ship or pickup" \}/);
  assert.match(config, /hint: "Sell physical items for local pickup, delivery or shipping\."/);
});

test("shop cards say pickup or local delivery, not meetup", () => {
  assert.match(source("src/lib/shop-card.ts"), /"Pickup or local delivery"/);
});

test("no page or component shows the word meetup to people", () => {
  // Quoted text and JSX text only; column names like meetup_enabled are fine.
  const shown = /["'`>][^"'`<>{}]*\bmeet ?up\b[^"'`<>{}]*["'`<]/i;
  const offenders = [...files(resolve(root, "src/app")), ...files(resolve(root, "src/components"))]
    .filter((path) => shown.test(readFileSync(path, "utf8").replace(/meetup_(enabled|location)/g, "")));
  assert.deepEqual(offenders, []);
});

test("listings saved as meetup before still sell as pickup", () => {
  assert.match(source("src/lib/actions/shop.ts"), /pickupEnabled: \["none", "meetup", "both"\]\.includes\(shippingType\)/);
});
