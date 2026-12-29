// The pet waste removal page: prices and plans come from the live listings,
// and it repeats no claim about the seller that NexGigs hasn't checked.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");
const { outputText } = ts.transpileModule(source("src/lib/pet-waste-page.ts"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const page = {};
compileFunction(outputText, ["require", "exports"])(require, page);

const ONE_TIME = "568a9232-9b9f-4b46-a605-934d37fbda89";

const WEEKLY = "9227f576-e240-4466-bceb-094f39e81bce";

test("a plan shows its listing's current price and billing, and goes when the listing does", () => {
  const plans = page.currentPlans([
    { id: ONE_TIME, price: 95, recurring_interval: null },
    { id: WEEKLY, price: 25, recurring_interval: "weekly" },
    { id: "another-listing", price: 10, recurring_interval: null },
  ]);
  assert.deepEqual(plans.map(({ listingId, price, per }) => [listingId, price, per]), [[ONE_TIME, 95, undefined], [WEEKLY, 25, "a week"]]);
  assert.deepEqual(page.currentPlans([]), []);
});

test("places read as a sentence", () => {
  assert.equal(page.listPlaces(["Oak Creek", "Franklin", "Cudahy"]), "Oak Creek, Franklin and Cudahy");
  assert.equal(page.listPlaces(["Oak Creek"]), "Oak Creek");
});

test("the page makes no unchecked claim about the seller", () => {
  const copy = source("src/app/(app)/services/pet-waste-removal/page.tsx") + source("src/lib/pet-waste-page.ts");
  assert.doesNotMatch(copy, /insured|licensed|most popular|guarantee/i);
});
