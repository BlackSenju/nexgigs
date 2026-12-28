// A plan billed monthly can also carry a weekly price, and the customer
// picks: which listings offer the choice, what a seller may save, and the
// database check behind both.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const read = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");
function load(path, mocks = {}) {
  const { outputText } = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((id) => mocks[id] ?? require(id), exports);
  return exports;
}
const plans = load("src/lib/plan-prices.ts", { "@/lib/shop-card": load("src/lib/shop-card.ts") });

const SELLER = "c0000000-0000-4000-8000-000000000002";
const ITEM = "a0000000-0000-4000-8000-000000000001";
const plan = { price: 85, price_weekly: "25.00", recurring_interval: "monthly" };

test("customers choose only when a monthly plan has a weekly price", () => {
  assert.deepEqual(plans.billingOptions(plan).map((o) => [o.interval, o.price, o.suffix]), [["monthly", 85, "/mo"], ["weekly", 25, "/wk"]]);
  assert.deepEqual(plans.billingOptions({ ...plan, price_weekly: null }), []);
  // Before the column exists on the database.
  assert.deepEqual(plans.billingOptions({ price: 85, recurring_interval: "monthly" }), []);
  assert.deepEqual(plans.billingOptions({ ...plan, recurring_interval: "weekly" }), []);
  assert.deepEqual(plans.billingOptions({ ...plan, price_basic: 40 }), []);
});

test("the choice reaches the seller as a message with the right price", () => {
  const { readMessagesLink } = load("src/lib/messages-thread.ts");
  const href = plans.planMessageHref(SELLER, ITEM, "weekly");
  assert.deepEqual(readMessagesLink(href.split("/messages")[1]), { to: SELLER, plan: ITEM, billing: "weekly" });
  const weekly = plans.billingOptions(plan)[1];
  assert.equal(plans.planMessage("Yard Cleanup", weekly),
    "Hi, I'm interested in “Yard Cleanup”, billed weekly at $25.00 per week. Is it available?");
});

test("a seller can only save prices that make sense", () => {
  const ok = { title: "Yard Cleanup", price: 85, interval: "monthly", weeklyPrice: 25 };
  const valid = (patch) => plans.planPricesSchema.safeParse({ ...ok, ...patch }).success;
  assert.equal(valid({}), true);
  assert.equal(valid({ weeklyPrice: 24.55 }), true);
  assert.equal(valid({ weeklyPrice: null, interval: "weekly" }), true);
  assert.equal(valid({ interval: "weekly" }), false);
  assert.equal(valid({ interval: "yearly" }), false);
  for (const bad of [0, -5, 10001, 1.234, NaN]) {
    assert.equal(valid({ price: bad }), false, `price ${bad}`);
    assert.equal(valid({ weeklyPrice: bad }), false, `weekly ${bad}`);
  }
  assert.equal(valid({ title: "  " }), false);
});

test("a new listing's weekly price needs monthly billing and no packages", () => {
  const check = (patch) => plans.newListingWeeklyPrice({ weeklyPrice: 25, recurringInterval: "monthly", hasPackages: false, ...patch });
  assert.equal(check({}), 25);
  assert.equal(check({ weeklyPrice: undefined }), null);
  assert.equal(check({ recurringInterval: "weekly" }), undefined);
  assert.equal(check({ hasPackages: true }), undefined);
  assert.equal(check({ weeklyPrice: 0 }), undefined);
});

function action({ user = { id: SELLER }, item, updated = [{ id: ITEM }] } = {}) {
  const calls = [];
  const from = () => {
    let writing = false;
    const query = {
      select: () => query,
      update: (values) => { writing = true; calls.push({ values, filters: {} }); return query; },
      eq: (column, value) => { if (writing) calls.at(-1).filters[column] = value; return query; },
      maybeSingle: async () => ({ data: item ?? null, error: null }),
      then: (done) => done({ data: updated, error: null }),
    };
    return query;
  };
  const { updatePlanPrices } = load("src/lib/actions/plan-prices.ts", {
    "@/lib/supabase/server": { createClient: () => ({ auth: { getUser: async () => ({ data: { user } }) }, from }) },
    "@/lib/audit": { logAuditEvent: async () => {} },
    "@/lib/moderation": { moderateShopItem: ({ title }) => ({ blocked: title === "bad", blockReason: "No" }) },
    "@/lib/plan-prices": plans,
    "@/lib/safe-error": { safeError: (_scope, _error, message) => message },
  });
  return { updatePlanPrices, calls };
}
const input = { title: "Yard Cleanup", price: 85, interval: "monthly", weeklyPrice: 25 };
const row = { description: "", listing_type: "subscription", recurring_interval: "monthly" };

test("saving writes the seller's own listing", async () => {
  const { updatePlanPrices, calls } = action({ item: row });
  assert.deepEqual(await updatePlanPrices(ITEM, input), { ok: true });
  assert.deepEqual(calls, [{
    values: { title: "Yard Cleanup", price: 85, recurring_interval: "monthly", price_weekly: 25 },
    filters: { id: ITEM, seller_id: SELLER },
  }]);
});

test("saving is refused for others, one-time listings, packages and blocked titles", async () => {
  const refused = async (setup, patch = {}) => {
    const { updatePlanPrices, calls } = action(setup);
    assert.equal((await updatePlanPrices(ITEM, { ...input, ...patch })).ok, false);
    assert.deepEqual(calls, []);
  };
  await refused({ item: row, user: null });
  await refused({ item: undefined });
  await refused({ item: { ...row, listing_type: "service", recurring_interval: null } });
  await refused({ item: { ...row, price_basic: 40 } });
  await refused({ item: row }, { title: "bad" });
});

test("the database refuses a weekly price without monthly billing", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  await db.exec("create table public.nexgigs_shop_items (price numeric, recurring_interval text);");
  await db.exec("insert into public.nexgigs_shop_items values (85, 'monthly'), (75, 'weekly'), (89, null);");
  const sql = read("supabase/migrations/20261227000000_plan_weekly_price.sql");
  await db.exec(sql);
  await db.exec(sql);
  const insert = (interval, weekly) => db.query("insert into public.nexgigs_shop_items values (85, $1, $2)", [interval, weekly]);
  await insert("monthly", 25);
  await insert("weekly", null);
  for (const [interval, weekly] of [["weekly", 25], [null, 25], ["monthly", 0], ["monthly", 10001]]) {
    await assert.rejects(insert(interval, weekly), /nexgigs_shop_items_price_weekly/);
  }
  await db.close();
});
