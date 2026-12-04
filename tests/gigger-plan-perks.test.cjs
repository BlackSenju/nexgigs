// Pro and Elite placement is real (owner: "Yes, go with it", Dec 4): applicants
// on those plans are listed first by default, a "Best rated" sort ignores
// plans, and Instant Match gives a small lift that the match reason names.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");
function load(path) {
  const { outputText } = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(require, exports);
  return exports;
}
const order = load("src/lib/applicant-order.ts");

const app = (id, plan, averageRating, totalRatings, createdAt) => ({ id, plan, averageRating, totalRatings, createdAt });
const apps = [
  app("free-5star", null, 5, 20, "2026-12-01"),
  app("pro-new", "pro", 0, 0, "2026-12-03"),
  app("elite-4star", "elite", 4, 3, "2026-11-20"),
  app("free-newest", "free", 0, 0, "2026-12-04"),
  app("business", "business_growth", 4.5, 2, "2026-12-02"),
  app("pro-old", "pro", 4.9, 40, "2026-11-01"),
];

test("by default Elite, then Pro, then everyone else, newest first within each", () => {
  const ids = order.sortApplicants(apps, "recommended").map((a) => a.id);
  assert.deepEqual(ids, ["elite-4star", "pro-new", "pro-old", "free-newest", "business", "free-5star"]);
});

test("Best rated ignores plans and puts unreviewed giggers last", () => {
  const ids = order.sortApplicants(apps, "best_rated").map((a) => a.id);
  assert.deepEqual(ids, ["free-5star", "pro-old", "business", "elite-4star", "free-newest", "pro-new"]);
});

test("sorting returns a new list and leaves the original alone", () => {
  const before = apps.map((a) => a.id);
  const sorted = order.sortApplicants(apps, "recommended");
  assert.notEqual(sorted, apps);
  assert.deepEqual(apps.map((a) => a.id), before);
});

test("only gigger plans buy placement; business plans are for hiring", () => {
  assert.equal(order.giggerPlanRank("elite"), 0);
  assert.equal(order.giggerPlanRank("pro"), 1);
  for (const plan of [null, undefined, "free", "business_starter", "enterprise"]) assert.equal(order.giggerPlanRank(plan), 2);
  assert.deepEqual([order.giggerPlanPoints("elite"), order.giggerPlanPoints("pro"), order.giggerPlanPoints("enterprise")], [10, 5, 0]);
  assert.deepEqual([order.giggerPlanLabel("elite"), order.giggerPlanLabel("pro"), order.giggerPlanLabel(null)], ["Elite", "Pro", null]);
});

test("the applicant page sorts, labels the plan and shows reviews", () => {
  const page = source("src/app/(app)/gigs/applicants/page.tsx");
  assert.match(page, /sortApplicants\(/);
  assert.match(page, /"Best rated"/);
  assert.match(page, /Pro and Elite giggers are listed first, then the newest\. Choose Best rated to sort by reviews\./);
  assert.match(page, /giggerPlanLabel\(app\.plan\)/);
  assert.match(page, /No reviews yet/);
});

test("Instant Match adds the plan lift and says so in the reason", () => {
  const match = source("src/lib/actions/instant-match.ts");
  assert.match(match, /score \+= giggerPlanPoints\(plan\)/);
  assert.match(match, /reasons\.push\(`\$\{planLabel\} gigger`\)/);
});

test("the plan page promises only what's built, and marks the rest Soon", () => {
  const page = source("src/app/(app)/subscription/page.tsx");
  assert.doesNotMatch(page, /search placement/i);
  for (const built of ["Listed ahead of free giggers when you apply", "Listed first when you apply", "A lift in Instant Match", "A bigger lift in Instant Match"]) {
    assert.match(page, new RegExp(`text: "${built}", built: true`));
  }
  for (const soon of ["Open Today posts \\(1 a day\\)", "Unlimited Open Today posts", "3 slow-day boosts a month", "Free instant payouts", "Yearly tax summary"]) {
    assert.match(page, new RegExp(`text: "${soon}", built: false`));
  }
  assert.doesNotMatch(source("src/lib/subscription-config.ts"), /placement in|boosts? per month/);
  // Giggers keep 100% on every plan, so no plan can promise to keep more.
  assert.doesNotMatch(page, /keep more of what you make/);
});
