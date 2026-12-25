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

test("a plan shows its listing's current price, and goes when the listing does", () => {
  const plans = page.currentPlans([{ id: ONE_TIME, price: 95 }, { id: "another-listing", price: 10 }]);
  assert.deepEqual(plans.map(({ listingId, price }) => [listingId, price]), [[ONE_TIME, 95]]);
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
