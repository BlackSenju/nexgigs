// Founding 100 perk rules. Run: node --test tests/founder-perks.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const SRC = path.join(__dirname, "..", "src");
const cache = new Map();

/** Loads a TypeScript module from src/, resolving "@/" and relative imports to other src files. */
function load(file) {
  const full = path.resolve(file);
  if (cache.has(full)) return cache.get(full).exports;
  const source = fs.readFileSync(full, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const mod = { exports: {} };
  cache.set(full, mod);
  const localRequire = (spec) => {
    let target = null;
    if (spec.startsWith("@/")) target = path.join(SRC, spec.slice(2));
    else if (spec.startsWith(".")) target = path.join(path.dirname(full), spec);
    if (!target) return require(spec);
    for (const ext of [".ts", ".tsx", "/index.ts"]) {
      if (fs.existsSync(target + ext)) return load(target + ext);
    }
    return require(target);
  };
  new Function("require", "module", "exports", outputText)(localRequire, mod, mod.exports);
  return mod.exports;
}

const perks = load(path.join(SRC, "lib", "founder-perks.ts"));
const DAY = 24 * 60 * 60 * 1000;

test("launch date parses only a real YYYY-MM-DD", () => {
  assert.deepEqual(perks.parseLaunchDate("2027-03-01"), { year: 2027, month: 3, day: 1 });
  assert.deepEqual(perks.parseLaunchDate(" 2027-03-01 "), { year: 2027, month: 3, day: 1 });
  for (const bad of [undefined, "", "soon", "2027-3-1", "2027-02-30", "2027-13-01", "03/01/2027"]) {
    assert.equal(perks.parseLaunchDate(bad), null, String(bad));
  }
});

test("free months run through the day before the six-month mark", () => {
  assert.equal(perks.perkLastDay({ year: 2027, month: 3, day: 1 }), "2027-08-31");
  assert.equal(perks.perkLastDay({ year: 2027, month: 1, day: 15 }), "2027-07-14");
  // Aug 31 + 6 months has no Feb 31: the mark is the last day of February.
  assert.equal(perks.perkLastDay({ year: 2027, month: 8, day: 31 }), "2028-02-28");
  assert.equal(perks.perkLastDay({ year: 2027, month: 9, day: 1 }), "2028-02-29");
  // Crosses a year.
  assert.equal(perks.perkLastDay({ year: 2027, month: 10, day: 10 }), "2028-04-09");
});

test("perks end after the last free day is over in Milwaukee", () => {
  const ends = perks.perkEndsAt({ year: 2027, month: 3, day: 1 });
  // Last free day Aug 31; it ends at 06:00 UTC Sep 1, past midnight Central in summer and winter.
  assert.equal(ends.toISOString(), "2027-09-01T06:00:00.000Z");
});

test("first pick is always allowed while the perk is running", () => {
  const now = new Date("2027-01-10T12:00:00Z");
  assert.deepEqual(perks.planChange({ plan: null, chosenAt: null, switchedAt: null, endsAt: null }, "pro", now), { ok: true, kind: "first" });
});

test("one switch within 30 days, then the choice is locked", () => {
  const chosenAt = new Date("2027-01-01T12:00:00Z");
  const state = { plan: "pro", chosenAt, switchedAt: null, endsAt: null };
  assert.deepEqual(perks.planChange(state, "pro", new Date(chosenAt.getTime() + DAY)), { ok: true, kind: "same" });
  assert.deepEqual(perks.planChange(state, "business_starter", new Date(chosenAt.getTime() + 29 * DAY)), { ok: true, kind: "switch" });
  assert.deepEqual(perks.planChange(state, "business_starter", new Date(chosenAt.getTime() + 31 * DAY)), { ok: false, reason: "too_late" });
  const switched = { ...state, plan: "business_starter", switchedAt: new Date(chosenAt.getTime() + 2 * DAY) };
  assert.deepEqual(perks.planChange(switched, "pro", new Date(chosenAt.getTime() + 3 * DAY)), { ok: false, reason: "already_switched" });
});

test("no picking or switching once the free months are over", () => {
  const endsAt = new Date("2027-09-01T06:00:00Z");
  const after = new Date("2027-09-02T00:00:00Z");
  assert.deepEqual(perks.planChange({ plan: null, chosenAt: null, switchedAt: null, endsAt }, "pro", after), { ok: false, reason: "ended" });
  assert.deepEqual(perks.planChange({ plan: "pro", chosenAt: new Date("2027-08-20T00:00:00Z"), switchedAt: null, endsAt }, "business_starter", after), { ok: false, reason: "ended" });
});

test("only real plans can be picked", () => {
  assert.equal(perks.isFounderPerkPlan("pro"), true);
  assert.equal(perks.isFounderPerkPlan("business_starter"), true);
  for (const bad of ["elite", "enterprise", "free", "", null, undefined]) assert.equal(perks.isFounderPerkPlan(bad), false);
});

test("a free plan never replaces one the member pays for", () => {
  assert.equal(perks.mayGrantPerkPlan(null), true);
  assert.equal(perks.mayGrantPerkPlan({ status: "cancelled", founder_perk: false, stripe_subscription_id: "sub_1", tier: "pro" }), true);
  assert.equal(perks.mayGrantPerkPlan({ status: "active", founder_perk: true, stripe_subscription_id: null, tier: "pro" }), true);
  assert.equal(perks.mayGrantPerkPlan({ status: "active", founder_perk: false, stripe_subscription_id: null, tier: "free" }), true);
  assert.equal(perks.mayGrantPerkPlan({ status: "active", founder_perk: false, stripe_subscription_id: "sub_1", tier: "pro" }), false);
  // An admin-granted plan (no Stripe id) is left alone too.
  assert.equal(perks.mayGrantPerkPlan({ status: "active", founder_perk: false, stripe_subscription_id: null, tier: "elite" }), false);
  // A Stripe plan that may still bill keeps its row, whatever the tier.
  for (const status of ["trialing", "past_due", "incomplete", "unpaid"]) {
    assert.equal(perks.mayGrantPerkPlan({ status, founder_perk: false, stripe_subscription_id: "sub_1", tier: "pro" }), false, status);
  }
  assert.equal(perks.mayGrantPerkPlan({ status: "active", founder_perk: false, stripe_subscription_id: "sub_1", tier: "free" }), false);
});

test("the database filter says the same as mayGrantPerkPlan", () => {
  for (const status of perks.ENDED_PLAN_STATUSES) assert.match(perks.GRANTABLE_PLAN_FILTER, new RegExp(status));
  assert.doesNotMatch(perks.GRANTABLE_PLAN_FILTER, /past_due|trialing|unpaid/);
});

// grantFounderPlan: the one place a free plan is switched on (Settings, the pick, the daily job).
/** Records writes. `matches` is whether the database filter lets an update through. */
function fakePlans({ matches = true } = {}) {
  const upserts = [];
  const filters = [];
  const result = (row) => ({ select: async () => ({ data: row ? [{ user_id: "u1" }] : [], error: null }) });
  const admin = {
    from: () => ({
      upsert: (row, options) => { upserts.push({ ...row, options }); return result(true); },
      update: (row) => ({ eq: () => ({ or: (filter) => { filters.push(filter); if (matches) upserts.push(row); return result(matches); } }) }),
    }),
  };
  return { admin, upserts, filters };
}

test("the free plan goes on, dated to the end of the free months", async () => {
  const link = load(path.join(SRC, "lib", "founder-link.ts"));
  const { admin, upserts } = fakePlans();
  const endsAt = new Date(Date.now() + 30 * DAY);
  assert.deepEqual(await link.grantFounderPlan(admin, "u1", "pro", null, endsAt), { on: true, error: null });
  assert.equal(upserts.length, 1);
  assert.equal(upserts[0].tier, "pro");
  assert.equal(upserts[0].founder_perk, true);
  assert.equal(upserts[0].stripe_subscription_id, null);
  assert.equal(upserts[0].current_period_end, endsAt.toISOString());
  assert.equal(upserts[0].options.ignoreDuplicates, true, "a row that appeared meanwhile is left alone");
});

test("if a paid plan lands between the read and the write, the write changes nothing", async () => {
  const link = load(path.join(SRC, "lib", "founder-link.ts"));
  const { admin, upserts, filters } = fakePlans({ matches: false });
  const cancelled = { tier: "elite", status: "cancelled", founder_perk: false, stripe_subscription_id: "sub_1" };
  assert.deepEqual(await link.grantFounderPlan(admin, "u1", "pro", cancelled, null), { on: false, error: null });
  assert.equal(upserts.length, 0);
  assert.equal(filters[0], load(path.join(SRC, "lib", "founder-perks.ts")).GRANTABLE_PLAN_FILTER);
});

test("a paid plan is never replaced, and an ended or already-on plan writes nothing", async () => {
  const link = load(path.join(SRC, "lib", "founder-link.ts"));
  const paid = { tier: "elite", status: "active", founder_perk: false, stripe_subscription_id: "sub_1" };
  const on = { tier: "pro", status: "active", founder_perk: true, stripe_subscription_id: null };
  for (const [existing, endsAt, expected] of [
    [paid, null, false],
    [on, null, true],
    [null, new Date(Date.now() - DAY), false],
  ]) {
    const { admin, upserts } = fakePlans();
    const result = await link.grantFounderPlan(admin, "u1", "pro", existing, endsAt);
    assert.equal(result.on, expected);
    assert.equal(upserts.length, 0);
  }
});

test("once a paid plan is cancelled, the saved free plan comes back", async () => {
  const link = load(path.join(SRC, "lib", "founder-link.ts"));
  const { admin, upserts } = fakePlans();
  const cancelled = { tier: "elite", status: "cancelled", founder_perk: false, stripe_subscription_id: "sub_1" };
  assert.equal((await link.grantFounderPlan(admin, "u1", "business_starter", cancelled, null)).on, true);
  assert.equal(upserts[0].tier, "business_starter");
  assert.equal(upserts[0].current_period_end, null, "no end date until launch day is set");
});
