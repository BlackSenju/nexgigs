// The app side of product sizes (Warm Rebel's S-XXL hoodies, Dec 3): the
// seller's typed sizes become stored sizes, the buyer's pick reaches the
// order function and the Stripe receipt, and orders show the size.
// tests/shop-sizes.test.cjs covers the database.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");
function load(path, deps = {}) {
  const { outputText } = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => deps[name] ?? require(name), exports);
  return exports;
}

const sizes = load("src/lib/shop-sizes.ts");
const quote = load("src/lib/shop-quote.ts");

test("typed sizes become stored sizes, with a clear sentence for each mistake", () => {
  const rows = (pairs) => pairs.map(([label, stock]) => ({ label, stock }));
  assert.deepEqual(sizes.toSizeOptions(rows([["S", "2"], [" M ", " 3 "]]), false),
    { ok: true, sizes: [{ label: "S", stock: 2 }, { label: "M", stock: 3 }] });
  assert.deepEqual(sizes.toSizeOptions(rows([["S", "2"], ["M", ""]]), true),
    { ok: true, sizes: [{ label: "S", stock: null }, { label: "M", stock: null }] }, "made to order: untracked");
  assert.deepEqual(sizes.toSizeOptions(rows([["S", ""], ["M", ""]]), false),
    { ok: true, sizes: [{ label: "S", stock: null }, { label: "M", stock: null }] }, "no stock typed: untracked");

  for (const [why, input, message] of [
    ["none", [], /at least one size/],
    ["half tracked", [["S", "2"], ["M", ""]], /every size, or for none/],
    ["a repeat", [["M", "1"], ["m", "1"]], /listed twice/],
    ["a fraction", [["M", "1.5"]], /whole number for M/],
    ["a long name", [["Extra extra large", "1"]], /up to 12 characters/],
    ["13 sizes", Array.from({ length: 13 }, (_, i) => [`S${i}`, "1"]), /up to 12 sizes/],
    ["over the listing limit", [["S", "60000"], ["M", "50000"]], /up to 100,000 in stock/],
  ]) {
    const result = sizes.toSizeOptions(rows(input), false);
    assert.equal(result.ok, false, why);
    assert.match(result.error, message, why);
  }
});

test("stored sizes are read safely", () => {
  assert.deepEqual(sizes.parseSizeOptions([{ label: "S", stock: 1 }]), [{ label: "S", stock: 1 }]);
  for (const bad of [null, undefined, "S,M", [], [{ label: "S" }], { label: "S", stock: 1 }]) {
    assert.equal(sizes.parseSizeOptions(bad), null);
  }
  const list = [{ label: "S", stock: 0 }, { label: "M", stock: null }];
  assert.equal(sizes.sizeStock(list, "S"), 0);
  assert.equal(sizes.sizeStock(list, "M"), null);
  assert.equal(sizes.sizeStock(list, "XL"), null);
  assert.equal(sizes.sizeSummary(list), "S, M");
  assert.deepEqual(sizes.toSizeRows(list), [{ label: "S", stock: "0" }, { label: "M", stock: "" }]);
});

test("the picked size goes on the order line and the Stripe receipt", () => {
  const hoodie = { id: "i", title: "Heart on Fire hoodie", listing_type: "product", price: 110 };
  const ok = quote.quoteListing(hoodie, null, { fulfillmentMethod: "shipping", quantity: 1, size: " M " });
  assert.equal(ok.ok, true);
  assert.equal(ok.line.size, "M");
  const plain = quote.quoteListing(hoodie, null, { fulfillmentMethod: "shipping", quantity: 1 });
  assert.equal("size" in plain.line, false, "no size key when none was picked, so earlier lines are unchanged");

  const lesson = { id: "l", title: "Lesson", listing_type: "service", price: 40 };
  assert.equal(quote.quoteListing(lesson, null, { size: "M" }).ok, false, "only products have sizes");
  assert.equal(quote.quoteListing(hoodie, null, { fulfillmentMethod: "shipping", size: "x".repeat(13) }).ok, false);

  assert.equal(quote.lineLabel({ title: "Heart on Fire hoodie", tier: null, size: "M" }), "Heart on Fire hoodie (Size M)");
  assert.equal(quote.lineLabel({ title: "Lesson", tier: "basic" }), "Lesson (Basic)");
  assert.equal(quote.lineLabel({ title: "Tee", tier: "basic", size: "XL" }), "Tee (Basic, Size XL)");
  assert.equal(quote.lineLabel({ title: "Tee", tier: null }), "Tee");
});

test("checkout passes the size through and explains the size errors", () => {
  const route = source("src/app/api/stripe/shop-checkout/route.ts");
  assert.match(route, /size: z\.string\(\)\.trim\(\)/);
  assert.match(route, /quantity: quantity \?\? undefined, size \}/);
  const fulfillment = source("src/lib/shop-fulfillment.ts");
  assert.match(fulfillment, /size_required: \{ status: 400, message: "Choose a size" \}/);
  assert.match(fulfillment, /size_unavailable: \{ status: 409/);
});

test("the listing page asks for a size before checkout and limits quantity to it", () => {
  const page = source("src/app/(app)/shop/[id]/page.tsx");
  assert.match(page, /<SizePicker\s+sizes=\{sizes\}/);
  assert.match(page, /onSelect=\{\(label\) => \{ setSelectedSize\(label\); setBuyError\(null\); \}\}/,
    "picking a size clears \"Choose a size\"");
  assert.match(page, /if \(sizes && !size\) \{\s*setBuyError\("Choose a size\."\)/);
  assert.match(page, /sizeStock\(sizes, size\)/);
  assert.match(page, /s\.label === selectedSize && s\.stock !== 0/, "a size that sold out meanwhile isn't bought");
  assert.match(page, /\.\.\.\(size \? \{ size \} : \{\}\)/, "sent with the checkout");
  const picker = source("src/app/(app)/shop/[id]/size-picker.tsx");
  assert.match(picker, /disabled=\{soldOut\}/);
  assert.match(picker, /\(sold out\)/, "screen readers hear why a size can't be picked");
});

test("sellers set sizes when listing and on the listing's stock page", () => {
  assert.match(source("src/app/(app)/shop/sell/product-fields.tsx"), /This comes in sizes[\s\S]*<SizeEditor/);
  assert.match(source("src/app/(app)/shop/sell/page.tsx"), /sizes: sizes\?\.ok \? sizes\.sizes : null/);
  assert.match(source("src/lib/actions/shop.ts"), /size_options: sizes\.data/);
  const form = source("src/app/(app)/shop/[id]/fulfillment/fulfillment-form.tsx");
  assert.match(form, /updateListingSizes\(itemId, sizesBaseline, newSizes\)[\s\S]*updateListingFulfillment\(/, "sizes saved first");
  assert.match(form, /Sizes come off when you save/, "no stock box whose number would be ignored");
  assert.match(source("src/lib/actions/shop-fulfillment.ts"), /saved === "held"/);
  assert.match(source("src/app/(app)/shop/[id]/fulfillment/page.tsx"), /size_options/);
});

test("orders and order notices say which size was bought", () => {
  assert.match(source("src/app/(app)/orders/[id]/page.tsx"), /nexgigs_shop_order_lines\(id, item_id, title, tier, size_label,/);
  assert.match(source("src/app/(app)/orders/[id]/page.tsx"), /`Size \$\{line\.size_label\}`/);
  assert.match(source("src/app/(app)/orders/page.tsx"), /nexgigs_shop_order_lines\(title, size_label, quantity\)/);
  assert.match(source("src/app/api/stripe/webhook/route.ts"), /\.select\("title, size_label"\)/);
  assert.match(source("src/lib/actions/shop-orders.ts"), /\.select\("title, size_label"\)/);
});

test("sellers can file clothing under its own category, in the shop only", () => {
  const config = source("src/app/(app)/shop/sell/sell-config.ts");
  assert.match(config, /SHOP_GOODS_CATEGORIES = \["Clothing & Apparel"\]/);
  assert.match(source("src/app/(app)/shop/sell/details-step.tsx"), /\[\.\.\.SHOP_GOODS_CATEGORIES, \.\.\.SERVICE_CATEGORIES/);
  // Gigs keep their own list: clothing isn't a kind of gig.
  assert.doesNotMatch(source("src/lib/constants.ts"), /Clothing/);
});

test("the buttons to the listing settings page name sizes, like its title", () => {
  assert.match(source("src/app/(app)/shop/sell/listed-confirmation.tsx"), /Set pickup, delivery, sizes & stock/);
  assert.match(source("src/app/(app)/shop/[id]/page.tsx"), /\/> Pickup, delivery, sizes & stock/);
  assert.match(source("src/app/(app)/shop/[id]/fulfillment/page.tsx"), />Pickup, delivery, sizes & stock</);
});
