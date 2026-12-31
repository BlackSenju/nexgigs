// Paid plans: which Stripe subscription counts, the 7 days to fix a late
// payment, and what Stripe is asked to do. Stripe is a stand-in throughout.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8").replace(/\r\n/g, "\n");
function load(path, modules = {}) {
  const { outputText } = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  const localRequire = (name) => {
    if (modules[name]) return modules[name];
    if (name === "server-only") return {};
    if (name === "./base") return load("src/lib/emails/base.ts", modules);
    return name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`, modules) : require(name);
  };
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}
async function quietly(run) {
  const original = console.error;
  console.error = () => {};
  try { return await run(); } finally { console.error = original; }
}

const billing = load("src/lib/plan-billing.ts");
const { syncPlan } = load("src/lib/plan-sync.ts");
const NOW = new Date("2027-01-10T15:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

const plan = (overrides = {}) => ({
  id: "sub_1", status: "active", created: 100, itemId: "si_1", priceId: "price_pro", price: 7.99, tier: "pro",
  userId: "u1", periodEnd: new Date("2027-01-20T00:00:00Z"), cancelAtPeriodEnd: false, nextTier: null, ...overrides,
});
const row = (overrides = {}) => ({
  tier: "pro", status: "active", stripe_subscription_id: "sub_1", founder_perk: false,
  current_period_end: "2027-01-20T00:00:00.000Z", stripe_status: "active", cancel_at_period_end: false,
  grace_ends_at: null, next_tier: null, ...overrides,
});

/** Stand-in Stripe and database, holding one member's row. */
function world({ plans, saved = null, now = NOW, syncedAt = new Date(0) }) {
  const state = { row: saved, told: [], ended: [], syncedAt };
  const deps = {
    listPlans: async () => plans,
    readRow: async () => state.row,
    saveRow: async (_id, next, startedAt) => {
      if (state.syncedAt > startedAt) return false;
      state.row = { ...row({ grace_ends_at: null }), ...state.row, ...next };
      state.syncedAt = startedAt;
      return true;
    },
    startGrace: async (_id, sub, endsAt, startedAt) => {
      state.beforeGrace?.();
      if (state.syncedAt.getTime() !== startedAt.getTime()) return false;
      if (state.row.stripe_subscription_id !== sub || state.row.grace_ends_at) return false;
      state.row = { ...state.row, grace_ends_at: endsAt };
      return true;
    },
    endRow: async (_id, sub, stripeStatus, startedAt) => {
      if (state.row?.stripe_subscription_id !== sub || state.syncedAt > startedAt) return false;
      state.ended.push(sub);
      state.row = { ...state.row, status: "cancelled", stripe_status: stripeStatus };
      return true;
    },
    tell: async (_id, message) => { state.told.push(message); },
    now: () => now,
  };
  return { state, sync: () => syncPlan(deps, "cus_1", "u1") };
}

// ── Late payments ───────────────────────────────────────────────

test("a failed payment keeps the plan on for 7 days and tells the member once", async () => {
  const { state, sync } = world({ plans: [plan({ status: "past_due" })], saved: row() });
  await sync();
  assert.equal(state.row.status, "active", "features stay on");
  assert.equal(state.row.stripe_status, "past_due");
  assert.equal(state.row.grace_ends_at, new Date(NOW.getTime() + 7 * DAY).toISOString());
  assert.deepEqual(state.told, [{ kind: "late", tier: "pro", until: state.row.grace_ends_at }]);
  const until = state.row.grace_ends_at;
  await sync();
  assert.equal(state.row.grace_ends_at, until, "each retry of the card doesn't add more days");
  assert.equal(state.told.length, 1);
});

test("features pause when the 7 days are up, once, and the days don't start again", async () => {
  for (const status of ["past_due", "unpaid"]) {
    const { state, sync } = world({ plans: [plan({ status })], saved: row({ stripe_status: "past_due", grace_ends_at: "2027-01-10T14:59:59Z" }) });
    assert.equal((await sync()).change, "paused");
    assert.equal(state.row.status, "past_due");
    assert.deepEqual(state.told, [{ kind: "paused", tier: "pro", until: null }]);
    assert.equal((await sync()).change, null);
    assert.equal(state.row.status, "past_due");
    assert.equal(state.told.length, 1);
  }
});

test("Stripe giving up on the card early doesn't cut the 7 days short", async () => {
  const { state, sync } = world({ plans: [plan({ status: "unpaid" })], saved: row({ stripe_status: "past_due", grace_ends_at: "2027-01-12T00:00:00Z" }) });
  await sync();
  assert.equal(state.row.status, "active");
});

test("paying turns the plan back on and clears the deadline", async () => {
  const { state, sync } = world({ plans: [plan()], saved: row({ status: "past_due", stripe_status: "past_due", grace_ends_at: "2027-01-01T00:00:00Z" }) });
  await sync();
  assert.equal(state.row.status, "active");
  assert.equal(state.row.grace_ends_at, null);
  assert.equal(state.told.length, 0);
});

// ── Which plan counts ───────────────────────────────────────────

test("an old plan ending never switches off the one that replaced it", async () => {
  const { state, sync } = world({
    plans: [plan({ id: "sub_old", status: "canceled", created: 1 }), plan({ id: "sub_new", tier: "elite", created: 2 })],
    saved: row({ stripe_subscription_id: "sub_new", tier: "elite" }),
  });
  await sync();
  assert.equal(state.row.status, "active");
  assert.equal(state.row.tier, "elite");
  assert.equal(state.ended.length, 0);
});

test("the plan's own ending ends it; free, admin-given and Founding plans are left alone", async () => {
  const over = world({ plans: [plan({ status: "canceled" })], saved: row() });
  assert.equal((await over.sync()).change, "ended");
  assert.equal(over.state.row.status, "cancelled");
  for (const saved of [
    null,
    row({ stripe_subscription_id: "admin_granted_1" }),
    row({ stripe_subscription_id: null, founder_perk: true }),
  ]) {
    const kept = world({ plans: [plan({ status: "canceled" })], saved });
    assert.equal((await kept.sync()).change, null);
    assert.deepEqual(kept.state.row, saved);
  }
});

test("a first payment that never went through doesn't replace a plan that works", async () => {
  const { state, sync } = world({ plans: [plan(), plan({ id: "sub_2", status: "incomplete", tier: "elite", created: 200 })], saved: row() });
  assert.deepEqual((await sync()).duplicates, []);
  assert.equal(state.row.tier, "pro");
});

test("two billing plans are reported, and the paid-up one is kept", async () => {
  const { state, sync } = world({ plans: [plan({ id: "sub_late", status: "past_due", created: 300 }), plan({ id: "sub_ok" })] });
  assert.deepEqual((await sync()).duplicates, ["sub_late", "sub_ok"]);
  assert.equal(state.row.stripe_subscription_id, "sub_ok");
});

test("changes the owner hears about: a new plan and a switch, not every renewal", async () => {
  assert.equal((await world({ plans: [plan()] }).sync()).change, "started");
  assert.equal((await world({ plans: [plan({ tier: "elite" })], saved: row() }).sync()).change, "changed");
  assert.equal((await world({ plans: [plan()], saved: row() }).sync()).change, null);
});

test("a slow check can't undo a newer one: it saves nothing and tells nobody", async () => {
  const newer = new Date(NOW.getTime() + 1000);
  const cancelled = row({ status: "cancelled" });
  const stale = world({ plans: [plan({ status: "past_due" })], saved: cancelled, syncedAt: newer });
  assert.equal((await stale.sync()).change, null);
  assert.deepEqual(stale.state.row, cancelled);
  assert.equal(stale.state.told.length, 0);
  const staleEnd = world({ plans: [plan({ status: "canceled" })], saved: row(), syncedAt: newer });
  assert.equal((await staleEnd.sync()).change, null);
  assert.equal(staleEnd.state.row.status, "active");
});

test("someone who pays while a late payment is being noted gets no deadline and no warning", async () => {
  const { state, sync } = world({ plans: [plan({ status: "past_due" })], saved: row() });
  state.beforeGrace = () => { state.row = row(); state.syncedAt = new Date(NOW.getTime() + 500); };
  await sync();
  assert.equal(state.row.grace_ends_at, null);
  assert.equal(state.told.length, 0);
  assert.match(source("src/lib/plan-store.ts"), /\.is\("grace_ends_at", null\)[^;]*\.eq\("plan_synced_at", startedAt\.toISOString\(\)\)/);
});

// ── Switching: up now, down later ───────────────────────────────

test("a pricier plan starts now and a cheaper one when the paid month ends", () => {
  const from = (tier) => ({ tier, stripeStatus: "active", cancelAtPeriodEnd: false, nextTier: null });
  assert.deepEqual(billing.planSwitch(from("pro"), "elite"), { ok: true, when: "now" });
  assert.deepEqual(billing.planSwitch(from("elite"), "pro"), { ok: true, when: "period_end" });
  assert.deepEqual(billing.planSwitch(from("elite"), "business_starter"), { ok: true, when: "now" });
  assert.deepEqual(billing.planSwitch(from("enterprise"), "elite"), { ok: true, when: "period_end" });
});

function portalWith({ existing = [] } = {}) {
  const calls = { created: [], sessions: [], listed: 0 };
  const stripe = {
    prices: { retrieve: async (id) => ({ id, product: `prod_${id}` }) },
    billingPortal: {
      configurations: {
        list: async () => { calls.listed += 1; return { data: existing }; },
        create: async (params) => { calls.created.push(params); return { id: "bpc_new" }; },
      },
      sessions: { create: async (params) => { calls.sessions.push(params); return { url: "https://billing.stripe.com/x" }; } },
    },
  };
  return { calls, portal: load("src/lib/billing-portal.ts", { "@/lib/stripe": { stripe } }) };
}

test("the billing page charges the difference now, delays downgrades and cancels at the month's end", async () => {
  const { calls, portal } = portalWith({ existing: [{ id: "bpc_other_product", metadata: {} }] });
  await portal.billingPortalUrl("cus_1", "https://nexgigs.com/subscription?billing=done");
  await portal.billingPortalUrl("cus_1", "https://nexgigs.com/subscription?billing=done", { type: "subscription_cancel", subscription_cancel: { subscription: "sub_1" } });
  assert.equal(calls.created.length, 1, "another product's settings are never used, and ours are made once");
  const { features, metadata } = calls.created[0];
  assert.equal(features.subscription_update.proration_behavior, "always_invoice");
  assert.deepEqual(features.subscription_update.schedule_at_period_end, { conditions: [{ type: "decreasing_item_amount" }] });
  assert.equal(features.subscription_update.products.length, 5);
  assert.equal(features.subscription_cancel.mode, "at_period_end");
  for (const value of Object.values(metadata)) assert.ok(value.length <= 500, "fits in a Stripe label");
  assert.equal(calls.sessions[0].configuration, "bpc_new");
  assert.equal(calls.sessions[0].flow_data, undefined);
  assert.equal(calls.sessions[1].flow_data.after_completion.redirect.return_url, "https://nexgigs.com/subscription?billing=done");

  const again = portalWith({ existing: [{ id: "bpc_ours", metadata }] });
  await again.portal.billingPortalUrl("cus_1", "https://nexgigs.com/x");
  assert.equal(again.calls.created.length, 0, "the next server finds ours by its label");
  assert.equal(again.calls.sessions[0].configuration, "bpc_ours");
});

// ── Reading Stripe ──────────────────────────────────────────────

const config = load("src/lib/subscription-config.ts");
const priceOf = (tier) => config.SUBSCRIPTION_TIERS[tier].stripePriceId;
const stripeSub = (overrides = {}) => ({
  id: "sub_1", status: "active", created: 5, customer: "cus_1", cancel_at_period_end: false, cancel_at: null, schedule: null,
  metadata: { nexgigs_user_id: "u1", nexgigs_tier: "pro" },
  items: { data: [{ id: "si_1", current_period_end: 1800000000, price: { id: priceOf("pro"), unit_amount: 799 } }] }, ...overrides,
});
const stripePlans = (stripe = {}) => load("src/lib/stripe-plans.ts", {
  "@/lib/stripe": { stripe, isMissingStripeObject: (e) => e?.code === "resource_missing" },
});

test("after a switch the plan comes from the price, not the label it started with", () => {
  const { toStripePlan } = stripePlans();
  const item = { id: "si_1", current_period_end: 1800000000, price: { id: priceOf("elite"), unit_amount: 1499 } };
  const read = toStripePlan(stripeSub({ items: { data: [item] } }));
  assert.equal(read.tier, "elite");
  assert.equal(read.price, 14.99);
  assert.equal(read.periodEnd.toISOString(), new Date(1800000000 * 1000).toISOString(), "the date is on the item in this Stripe version");
  assert.equal(toStripePlan(stripeSub({ metadata: {}, items: { data: [{ id: "x", price: { id: "price_nexpaths" } }] } })).tier, null,
    "another product's subscription isn't one of our plans");
});

test("a coming downgrade and both kinds of cancellation are read from Stripe", () => {
  const { toStripePlan } = stripePlans();
  const schedule = {
    status: "active", current_phase: { start_date: 1, end_date: 10 },
    phases: [{ start_date: 1, items: [{ price: priceOf("elite") }] }, { start_date: 10, items: [{ price: priceOf("pro") }] }],
  };
  const items = { data: [{ id: "si_1", price: { id: priceOf("elite"), unit_amount: 1499 } }] };
  assert.equal(toStripePlan(stripeSub({ schedule, items })).nextTier, "pro");
  assert.equal(toStripePlan(stripeSub({ schedule: { ...schedule, status: "released" }, items })).nextTier, null);
  assert.equal(toStripePlan(stripeSub()).cancelAtPeriodEnd, false);
  assert.equal(toStripePlan(stripeSub({ cancel_at_period_end: true })).cancelAtPeriodEnd, true);
  assert.equal(toStripePlan(stripeSub({ cancel_at: 1800000000 })).cancelAtPeriodEnd, true);
});

test("only open plan checkouts are closed, never a shop or gig payment", async () => {
  const expired = [];
  const { closeOpenPlanCheckouts } = stripePlans({ checkout: { sessions: {
    list: async () => ({ data: [{ id: "cs_plan", mode: "subscription" }, { id: "cs_shop", mode: "payment" }] }),
    expire: async (id) => { expired.push(id); },
  } } });
  await closeOpenPlanCheckouts("cus_1");
  assert.deepEqual(expired, ["cs_plan"]);
});

test("when two tabs open a checkout at once, both keep the same one", async () => {
  const open = [{ id: "cs_b", mode: "subscription" }, { id: "cs_a", mode: "subscription" }, { id: "cs_shop", mode: "payment" }];
  for (const [mine, kept] of [["cs_a", true], ["cs_b", false]]) {
    const expired = [];
    const { keepOneCheckout } = stripePlans({ checkout: { sessions: { list: async () => ({ data: open }), expire: async (id) => { expired.push(id); } } } });
    assert.equal(await keepOneCheckout("cus_1", mine), kept);
    assert.deepEqual(expired, ["cs_b"]);
  }
});

// ── Cancelling ──────────────────────────────────────────────────

function cancelStripe(calls) {
  return {
    subscriptions: { update: async (id, params) => { calls.push(["update", id, params]); }, cancel: async (id) => { calls.push(["cancel", id]); } },
    subscriptionSchedules: { release: async (id) => { calls.push(["release", id]); } },
    invoices: {
      list: async (params) => { calls.push(["unpaid", params.subscription, params.status]); return { data: [{ id: "in_1" }] }; },
      voidInvoice: async (id) => { calls.push(["void", id]); },
    },
  };
}

test("cancelling keeps the paid month, and drops a switch that was coming up first", async () => {
  const calls = [];
  const { endStripePlan } = stripePlans(cancelStripe(calls));
  assert.equal(await endStripePlan(stripeSub({ schedule: "sub_sched_1" })), "period_end");
  assert.deepEqual(calls, [["release", "sub_sched_1"], ["update", "sub_1", { cancel_at_period_end: true }]]);
});

test("cancelling while a payment is late ends the plan now and drops the unpaid bill", async () => {
  for (const status of ["past_due", "unpaid"]) {
    const calls = [];
    const { endStripePlan } = stripePlans(cancelStripe(calls));
    assert.equal(await endStripePlan(stripeSub({ status })), "now");
    assert.deepEqual(calls, [["unpaid", "sub_1", "open"], ["void", "in_1"], ["cancel", "sub_1"]]);
  }
});

function planActions({ user = { id: "u1" }, plans = [plan()], allowed = true, calls = [], fail = false } = {}) {
  return load("src/lib/actions/plan.ts", {
    "@/lib/supabase/server": { createClient: () => ({
      auth: { getUser: async () => ({ data: { user } }) },
      rpc: () => ({ maybeSingle: async () => ({ data: { stripe_customer_id: "cus_1" }, error: null }) }),
    }) },
    "@/lib/supabase/admin": { createAdminClient: () => ({}) },
    "@/lib/audit": { logAuditEvent: async (...args) => { calls.push(["audit", args[1], args[4]]); } },
    "@/lib/request-limits": { withinLimit: async () => allowed },
    "@/lib/stripe": { stripe: { subscriptions: { retrieve: async (id) => ({ id }) } } },
    "@/lib/plan-store": {
      readPlanRow: async () => row({ cancel_at_period_end: true }), planCustomer: async (_row, saved) => saved,
      syncPlanFromStripe: async (_admin, customer, id) => { calls.push(["sync", customer, id]); },
    },
    "@/lib/stripe-plans": {
      listStripePlans: async () => plans,
      endStripePlan: async (sub) => { if (fail) throw new Error("No such subscription: sub_1"); calls.push(["end", sub.id]); return "period_end"; },
    },
  });
}

test("a member cancels only their own plan, and sees the result straight away", async () => {
  const calls = [];
  const result = await planActions({ calls }).cancelMyPlan();
  assert.equal(result.plan.state, "ending");
  assert.deepEqual(calls, [["end", "sub_1"], ["audit", "subscription.cancelled", { ends: "period_end" }], ["sync", "cus_1", "u1"]]);
  assert.equal(planActions().cancelMyPlan.length, 0, "it takes no plan or member id from the browser");

  for (const options of [{ user: null }, { allowed: false }, { plans: [] }]) {
    const none = [];
    assert.equal((await planActions({ ...options, calls: none }).cancelMyPlan()).ok, false);
    assert.deepEqual(none, []);
  }
  const failed = await quietly(() => planActions({ fail: true }).cancelMyPlan());
  assert.match(failed.error, /couldn't cancel your plan/);
  assert.doesNotMatch(failed.error, /sub_1/, "Stripe's own words stay in the log");
});

test("cancelling a plan already set to end changes nothing, unless a payment is late", async () => {
  const again = [];
  await planActions({ calls: again, plans: [plan({ cancelAtPeriodEnd: true })] }).cancelMyPlan();
  assert.deepEqual(again.map(([name]) => name), ["sync"]);
  const late = [];
  await planActions({ calls: late, plans: [plan({ cancelAtPeriodEnd: true, status: "past_due" })] }).cancelMyPlan();
  assert.equal(late[0][0], "end");
});

test("the plan's own customer is used before the one saved on the profile", async () => {
  const store = (find) => load("src/lib/plan-store.ts", {
    "@/lib/supabase/admin": {}, "@/lib/discord": {}, "@/lib/email": {}, "@/lib/notifications": {},
    "@/lib/stripe": { customerExists: async (id) => id !== "cus_gone" },
    "@/lib/stripe-plans": { stripePlanCustomer: async () => find, listStripePlans: async () => [] },
  }).planCustomer;
  assert.equal(await store("cus_paying")(row(), "cus_newer"), "cus_paying");
  assert.equal(await store(null)(row(), "cus_newer"), "cus_newer");
  assert.equal(await store("x")(row({ stripe_subscription_id: "admin_granted_1" }), "cus_saved"), "cus_saved");
  assert.equal(await store("x")(null, "cus_gone"), null);
});

// ── What the page says ──────────────────────────────────────────

test("the page's picture of a plan matches what is saved", () => {
  const see = (overrides) => billing.toMyPlan(row(overrides));
  assert.equal(billing.toMyPlan(null).kind, "free");
  assert.equal(see({ status: "cancelled" }).kind, "free");
  assert.deepEqual(see({}), { kind: "paid", tier: "pro", state: "on", date: "2027-01-20T00:00:00.000Z", nextTier: null });
  assert.equal(see({ cancel_at_period_end: true }).state, "ending");
  assert.equal(see({ next_tier: "pro", tier: "elite" }).nextTier, "pro");
  assert.deepEqual([see({ grace_ends_at: "2027-01-17T00:00:00Z" }).state, see({ grace_ends_at: "2027-01-17T00:00:00Z" }).date], ["late", "2027-01-17T00:00:00Z"]);
  assert.equal(see({ status: "past_due", grace_ends_at: "2027-01-01T00:00:00Z" }).state, "paused");
  assert.equal(billing.switchBlockedReason(see({})), null);
  for (const blocked of [{ cancel_at_period_end: true }, { next_tier: "elite" }, { grace_ends_at: "2027-01-17T00:00:00Z" }, { status: "past_due" }]) {
    assert.ok(billing.switchBlockedReason(see(blocked)), `the page doesn't offer a switch the server refuses: ${JSON.stringify(blocked)}`);
  }
  assert.equal(see({ stripe_subscription_id: null, founder_perk: true }).kind, "founder");
  assert.equal(see({ stripe_subscription_id: "admin_granted_1" }).kind, "granted");
});

test("each state says what happens next, and only paid plans can be managed", () => {
  const card = source("src/components/subscription/your-plan-card.tsx");
  assert.match(card, /plan\.kind === "paid" && \(/);
  for (const text of [/Cancel plan/, /Manage billing/, /Fix my payment/]) assert.match(card, text);
  assert.doesNotMatch(card, /escrow/i);
  const page = source("src/app/(app)/subscription/page.tsx");
  assert.match(page, /You pay only the difference for the rest of this month\./);
  assert.doesNotMatch(page, /Subscription activated/, "success shows only once the plan is really on");
  assert.match(source("src/app/(app)/terms/page.tsx"), new RegExp(`your plan stays on for ${billing.PAYMENT_GRACE_DAYS} days`));
});

test("the emails give the date to fix it by, and link to the plan page", () => {
  const { planPaymentFailedEmail, planPausedEmail } = load("src/lib/emails/plan.ts");
  const failed = planPaymentFailedEmail({ tier: "business_starter", until: "2027-01-17T15:00:00Z" });
  assert.match(failed.html, /Business Starter/);
  assert.match(failed.html, /January 17, 2027/);
  assert.match(failed.html, /stays on\s+for 7 days/);
  for (const { html, subject } of [failed, planPausedEmail({ tier: "pro" })]) {
    assert.match(html, /href="https:\/\/nexgigs\.com\/subscription"/);
    assert.doesNotMatch(html + subject, /escrow/i);
  }
});

// ── The routes ──────────────────────────────────────────────────

const fakeResponse = { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } };

function portalRoute({ user = { id: "u1" }, customer = "cus_1", allowed = true, opened = [], plan = {}, keepCard = async () => {} } = {}) {
  return load("src/app/api/stripe/portal/route.ts", {
    "next/server": fakeResponse,
    "@/lib/supabase/server": { createClient: () => ({
      auth: { getUser: async () => ({ data: { user } }) },
      rpc: () => ({ maybeSingle: async () => ({ data: { stripe_customer_id: "cus_1" }, error: null }) }),
    }) },
    "@/lib/supabase/admin": { createAdminClient: () => ({}) },
    "@/lib/request-limits": { withinLimits: async () => allowed },
    "@/lib/plan-store": { readPlanRow: async () => row(plan), planCustomer: async () => customer },
    "@/lib/stripe-plans": { keepPayingCard: keepCard },
    "@/lib/billing-portal": { billingPortalUrl: async (...args) => { opened.push(args); return "https://billing.stripe.com/x"; } },
  });
}
const ask = (body) => ({ url: "https://nexgigs.com/api/stripe/portal", json: async () => body });

test("the billing page opens for the signed-in member's own customer only", async () => {
  const opened = [];
  assert.equal((await portalRoute({ opened }).POST(ask({ customer: "cus_someone_else" }))).status, 200);
  assert.deepEqual(opened[0], ["cus_1", "https://nexgigs.com/subscription?billing=done"]);
  assert.equal((await portalRoute({ user: null, opened }).POST(ask({}))).status, 401);
  assert.equal((await portalRoute({ allowed: false, opened }).POST(ask({}))).status, 429);
  assert.equal((await portalRoute({ customer: null, opened }).POST(ask({}))).status, 404);
  assert.equal(opened.length, 1);
});

test("someone fixing a late payment keeps the card they pay with for next month", async () => {
  const updates = [];
  await stripePlans({ subscriptions: { update: async (...args) => { updates.push(args); } } }).keepPayingCard("sub_1");
  assert.deepEqual(updates, [["sub_1", { payment_settings: { save_default_payment_method: "on_subscription" } }]]);

  const steps = [];
  const opened = { push: () => steps.push("open") };
  const keepCard = async (id) => { steps.push(id); };
  await portalRoute({ plan: { stripe_status: "past_due" }, opened, keepCard }).POST(ask({}));
  assert.deepEqual(steps, ["sub_1", "open"], "set before they can pay");
  await portalRoute({ plan: { stripe_status: "active" }, opened, keepCard }).POST(ask({}));
  await portalRoute({ customer: null, plan: { stripe_status: "past_due" }, opened, keepCard }).POST(ask({}));
  assert.deepEqual(steps, ["sub_1", "open", "open"], "only for a late plan that has a billing page");

  const broken = portalRoute({ plan: { stripe_status: "unpaid" }, keepCard: async () => { throw new Error("Stripe is down"); } });
  assert.equal((await broken.POST(ask({}))).status, 200, "paying matters more than remembering the card");
});

test("every plan event asks Stripe for the plan as it is now, and other products' are ignored", () => {
  const route = source("src/app/api/stripe/webhook/route.ts");
  for (const type of ["created", "updated", "deleted", "paused", "resumed"]) assert.ok(route.includes(`case "customer.subscription.${type}"`), type);
  assert.match(route, /if \(!userId\) break;\s*await syncPlanFromStripe\(/);
  assert.doesNotMatch(route, /from\("nexgigs_subscriptions"\)/, "only the sync writes plan rows");
});

function cronRoute({ rows, sync, filters = [] }) {
  const query = new Proxy({}, { get: (_, name) => name === "then"
    ? (done) => done({ data: rows, error: null })
    : (...args) => { filters.push([name, ...args]); return query; } });
  return load("src/app/api/cron/plan-payments/route.ts", {
    "next/server": fakeResponse,
    "@/lib/supabase/admin": { createAdminClient: () => ({ from: () => query }) },
    "@/lib/plan-store": { syncPlanFromStripe: sync },
    "@/lib/stripe-plans": { stripePlanCustomer: async (id) => (id === "sub_gone" ? null : `cus_${id}`) },
  });
}

test("the daily job needs its secret, checks each plan with Stripe, and one failure doesn't stop the rest", async () => {
  const before = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "test-secret";
  try {
    const synced = [];
    const filters = [];
    const rows = ["sub_a", "sub_gone", "sub_b", "admin_granted_1"].map((id, i) => ({ user_id: `u${i}`, stripe_subscription_id: id }));
    const route = cronRoute({ rows, filters, sync: async (_a, customer, user) => { synced.push([customer, user]); return { change: "paused" }; } });
    const get = (auth) => route.GET({ headers: { get: () => auth } });
    assert.equal((await get("Bearer wrong")).status, 401);
    assert.equal(synced.length, 0);
    const result = await quietly(() => get("Bearer test-secret"));
    assert.deepEqual(synced, [["cus_sub_a", "u0"], ["cus_sub_b", "u2"]]);
    assert.deepEqual(result.body, { ok: false, checked: 4, paused: 2, failed: 1 });
    assert.deepEqual(filters.filter(([name]) => name === "order").map(([, column]) => column), ["status", "plan_synced_at"],
      "unpaid plans take turns when there are more than one run can check");
    assert.ok(filters.some(([name, value]) => name === "or" && /^grace_ends_at\.lte\."[^"]+",current_period_end\.lte\."[^"]+"$/.test(value)));
  } finally {
    if (before === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = before;
  }
  const crons = JSON.parse(source("vercel.json")).crons.map((cron) => cron.path);
  assert.ok(crons.includes("/api/cron/plan-payments"));
});

// ── Deleting an account, and plans an admin sets ────────────────

function erasureWith(sub, saved = row()) {
  const calls = [];
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: saved }) };
  const stripe = {
    ...cancelStripe([]),
    subscriptions: { retrieve: async () => sub, update: async (_id, params) => { calls.push(params); }, cancel: async (id) => { calls.push(`cancel ${id}`); } },
    subscriptionSchedules: { release: async (id) => { calls.push(`release ${id}`); } },
  };
  const { endPaidPlanWithPeriod } = load("src/lib/account-erasure.ts", {
    "@/lib/notifications": { sendNotification: async (note) => { calls.push(`tell ${note.link}`); } },
    "@/lib/supabase/admin": { createAdminClient: () => ({ from: () => query }) },
    "@/lib/stripe": { stripe, isMissingStripeObject: () => false },
  });
  return { calls, end: endPaidPlanWithPeriod };
}

test("keeping an account restarts only a plan the deletion had ended", async () => {
  const cancelledThemselves = erasureWith(stripeSub({ cancel_at_period_end: true }));
  await cancelledThemselves.end("u1", true);
  await cancelledThemselves.end("u1", false);
  assert.deepEqual(cancelledThemselves.calls, [], "a plan they had cancelled never starts billing again");

  const ended = erasureWith(stripeSub({ schedule: "sub_sched_1" }));
  await ended.end("u1", true);
  assert.equal(ended.calls[0], "release sub_sched_1");
  assert.equal(ended.calls[1].cancel_at_period_end, true);
  const kept = erasureWith(stripeSub({ cancel_at_period_end: true, metadata: ended.calls[1].metadata }));
  await kept.end("u1", false);
  assert.equal(kept.calls[0].cancel_at_period_end, false);
  assert.equal(kept.calls[1], "tell /subscription", "they hear that the cheaper plan they'd picked was dropped");

  const late = erasureWith(stripeSub({ status: "past_due" }), row({ status: "past_due" }));
  await late.end("u1", true);
  assert.deepEqual(late.calls, ["cancel sub_1"], "a plan behind on payment stops right away");
  const granted = erasureWith(stripeSub(), row({ stripe_subscription_id: "admin_granted_1" }));
  await granted.end("u1", true);
  assert.equal(granted.calls.length, 0);
});

test("an admin can't replace a plan someone is paying for", () => {
  const action = source("src/lib/actions/admin.ts").split("export async function adminSetTier")[1];
  assert.ok(action.includes("if (stillBills(current))"));
  assert.ok(action.indexOf("if (stillBills(current))") < action.indexOf('.update({ status: "cancelled" })'), "checked before anything changes");
  assert.equal(billing.stillBills(row({ status: "past_due" })), true);
  assert.equal(billing.stillBills(row({ status: "cancelled" })), false);
  assert.equal(billing.stillBills(row({ stripe_subscription_id: "admin_granted_1" })), false);
  assert.equal(billing.stillBills(null), false);
});

// ── The database change ─────────────────────────────────────────

test("the migration can run twice, keeps existing plans, and members can't read the new columns", async () => {
  const { PGlite } = require("@electric-sql/pglite");
  const db = new PGlite();
  try {
    await db.exec(`create role authenticated; create table public.nexgigs_subscriptions
      (user_id uuid unique, tier text not null, status text, stripe_subscription_id text, current_period_end timestamptz);
      grant select (user_id, tier, status, current_period_end) on public.nexgigs_subscriptions to authenticated;
      insert into public.nexgigs_subscriptions (tier, status) values ('enterprise', 'active');`);
    const migration = source("supabase/migrations/20261224000000_plan_billing_state.sql");
    await db.exec(migration);
    await db.exec(migration);
    const { rows } = await db.query("select tier, status, cancel_at_period_end, grace_ends_at, next_tier, stripe_status from public.nexgigs_subscriptions");
    assert.deepEqual(rows, [{ tier: "enterprise", status: "active", cancel_at_period_end: false, grace_ends_at: null, next_tier: null, stripe_status: null }]);
    await db.exec("set role authenticated");
    await db.query("select tier, status from public.nexgigs_subscriptions");
    for (const column of ["stripe_status", "cancel_at_period_end", "grace_ends_at", "next_tier", "plan_synced_at"]) {
      await assert.rejects(db.query(`select ${column} from public.nexgigs_subscriptions`), /permission denied/);
    }
  } finally {
    await db.close();
  }
});
