// The plan features the audit found promised but missing or wrong: AI limits,
// Instant Match for free members, invoices, earnings goals, the daily High
// demand job and the Business badge. The database half is in
// plan-features-db.test.cjs.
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
/** A stand-in Supabase: each table answers with one fixed result, and calls are kept. */
function fakeSupabase({ user = { id: "u1" }, tables = {}, rpc = {} } = {}) {
  const calls = [];
  const query = (table) => {
    const chain = new Proxy({}, {
      get(_, name) {
        if (name === "then") {
          const result = { data: null, error: null, ...tables[table] };
          return (ok, bad) => Promise.resolve(result).then(ok, bad);
        }
        return (...args) => { calls.push([table, name, ...args]); return chain; };
      },
    });
    return chain;
  };
  return {
    calls,
    auth: { getUser: async () => ({ data: { user } }) },
    from: query,
    rpc: async (name, args) => { calls.push(["rpc", name, args]); return { data: null, error: null, ...rpc[name] }; },
  };
}
const server = (db) => ({ "@/lib/supabase/server": { createClient: () => db } });
const onPlan = (tier) => ({ nexgigs_subscriptions: { data: tier ? { tier } : null } });

const limits = load("src/lib/ai-limits.ts");
const { GIGGER_PLANS, BUSINESS_PLANS, NOT_AVAILABLE_YET } = load("src/lib/plan-features.ts");

// ── AI limits ──────────────────────────────────────────────────────────

test("the AI limits are the numbers the Plans page promises", () => {
  const says = (list, text) => assert.ok(list.includes(text), text);
  says(GIGGER_PLANS.free, `${limits.aiLimit("free", "tips")} AI assists per day`);
  says(GIGGER_PLANS.free, `${limits.aiLimit("free", "rewrite")} AI rewrite per day`);
  says(GIGGER_PLANS.free, `${limits.aiLimit("free", "instant_match")} AI Instant Match per day`);
  says(GIGGER_PLANS.pro, `${limits.aiLimit("pro", "tips")} AI assists/day + unlimited rewrites`);
  says(GIGGER_PLANS.pro, `AI Pricing Suggestions (${limits.aiLimit("pro", "pricing")}/day)`);
  says(GIGGER_PLANS.pro, `AI Instant Match (${limits.aiLimit("pro", "instant_match")}/day)`);
  says(GIGGER_PLANS.elite, `AI Job Matching (${limits.aiLimit("elite", "matching")}/day)`);
  says(BUSINESS_PLANS.business_starter, "Unlimited AI Instant Match");
  assert.equal(limits.aiLimit("business_starter", "instant_match"), Infinity);
});

test("plans that say Unlimited AI features have no limit on any of them, job matching on Elite aside", () => {
  const features = ["tips", "rewrite", "pricing", "reply", "matching", "instant_match"];
  for (const [tier, plan] of [["elite", GIGGER_PLANS.elite], ["business_growth", BUSINESS_PLANS.business_growth], ["enterprise", BUSINESS_PLANS.business_growth]]) {
    assert.ok(plan.includes("Unlimited AI features"));
    for (const feature of features) {
      if (tier === "elite" && feature === "matching") continue;
      assert.equal(limits.aiLimit(tier, feature), Infinity, `${tier} ${feature}`);
    }
  }
});

test("an unknown or missing plan gets what free members get", () => {
  for (const tier of [null, undefined, "", "founder", "constructor"]) assert.equal(limits.aiLimit(tier, "tips"), 3, String(tier));
  assert.equal(limits.planHasAi(null, "pricing"), false);
});

test("a refusal says whether it's the plan or today's limit", () => {
  assert.equal(limits.aiLimitMessage("pricing", 0), "AI pricing suggestions come with Pro.");
  assert.equal(limits.aiLimitMessage("reply", 0), "AI reply suggestions come with Elite.");
  assert.match(limits.aiLimitMessage("tips", 3), /all your AI assists for today \(3\)/);
});

/** Loads ai-usage.ts over a database that answers the claim with `claim`. */
function usage({ tier, claim = [{ outcome: "claimed", claim_id: "c1", used: 1 }], tables = {}, claimError = null }) {
  const admin = fakeSupabase({ tables: { ...onPlan(tier), ...tables }, rpc: { nexgigs_ai_claim: { data: claim, error: claimError } } });
  const module = load("src/lib/ai-usage.ts", { "@/lib/supabase/admin": { createAdminClient: () => admin } });
  return { ...module, admin, asked: () => admin.calls.find(([kind]) => kind === "rpc")?.[2] };
}

test("a use is counted against the plan's limit in one database step", async () => {
  const pro = usage({ tier: "pro", claim: [{ outcome: "claimed", claim_id: "c1", used: 2 }] });
  assert.deepEqual(await pro.claimAiUse("u1", "pricing"), { allowed: true, limit: 3, remaining: 1, tier: "pro", claimId: "c1" });
  assert.deepEqual(pro.asked(), { p_user_id: "u1", p_feature: "pricing", p_limit: 3 });
  const full = usage({ tier: "pro", claim: [{ outcome: "full", claim_id: null, used: 3 }] });
  assert.deepEqual(await full.claimAiUse("u1", "pricing"), { allowed: false, limit: 3, remaining: 0, tier: "pro", claimId: null });
  const elite = usage({ tier: "elite" });
  assert.deepEqual(await elite.claimAiUse("u1", "tips"), { allowed: true, limit: null, remaining: null, tier: "elite", claimId: "c1" });
  assert.equal(elite.asked().p_limit, null);
});

test("a plan without the feature is refused before anything is counted", async () => {
  const free = usage({ tier: null });
  assert.deepEqual(await free.claimAiUse("u1", "pricing"), { allowed: false, limit: 0, remaining: 0, tier: "free", claimId: null });
  assert.equal(free.asked(), undefined);
});

test("when the count can't be read, nothing runs", async () => {
  await assert.rejects(usage({ tier: "pro", claimError: new Error("down") }).claimAiUse("u1", "tips"), /down/);
  await assert.rejects(usage({ tier: "pro", claim: [] }).claimAiUse("u1", "tips"), /returned nothing/);
  await assert.rejects(usage({ tables: { nexgigs_subscriptions: { error: new Error("down") } } }).claimAiUse("u1", "tips"), /down/);
});

test("giving a use back deletes only the one that was counted", async () => {
  const { releaseAiUse, admin } = usage({ tier: "pro" });
  await releaseAiUse({ claimId: null });
  assert.deepEqual(admin.calls, []);
  await releaseAiUse({ claimId: "c1" });
  assert.deepEqual(admin.calls, [["nexgigs_ai_usage", "delete"], ["nexgigs_ai_usage", "eq", "id", "c1"]]);
});

const USE = { allowed: true, limit: 3, remaining: 2, tier: "pro", claimId: "c1" };
/** The AI route with a stand-in model and allowance. */
function aiRoute({ use = USE, ai = async () => ({ rewrittenTitle: "T", rewrittenDescription: "D" }), blocked = false }) {
  const seen = { claimed: [], released: 0, aiCalls: 0 };
  const model = async () => { seen.aiCalls += 1; return ai(); };
  const { POST } = load("src/app/api/ai/suggest/route.ts", {
    ...server(fakeSupabase()),
    "next/server": { NextResponse: { json: (body, init) => ({ status: init?.status ?? 200, body }) } },
    "@/lib/ai": { RepeatedAnswer: class extends Error {}, buildProfile: model, improveJobDescription: model, professionalRewrite: model, suggestPricing: model, suggestReply: model },
    "@/lib/moderation": { moderateContent: () => ({ blocked, warnings: [] }) },
    "@/lib/request-limits": { withinLimit: async () => true },
    "@/lib/ai-usage": {
      claimAiUse: async (_id, feature) => { seen.claimed.push(feature); if (use instanceof Error) throw use; return use; },
      releaseAiUse: async () => { seen.released += 1; },
    },
  });
  return { seen, ask: (type) => POST({ json: async () => ({ type, title: "Paint", description: "A wall" }) }) };
}

test("each AI request uses its own allowance, and a refusal never reaches the AI", async () => {
  for (const [type, feature] of [["pricing", "pricing"], ["reply", "reply"], ["rewrite", "rewrite"], ["job_description", "tips"], ["profile_builder", "tips"]]) {
    const route = aiRoute({});
    assert.equal((await route.ask(type)).status, 200);
    assert.deepEqual([route.seen.claimed, route.seen.aiCalls, route.seen.released], [[feature], 1, 0], type);
  }
  const locked = aiRoute({ use: { ...USE, allowed: false, limit: 0, claimId: null } });
  const no = await locked.ask("reply");
  assert.deepEqual([no.status, no.body.upgrade, no.body.error, locked.seen.aiCalls], [403, true, "AI reply suggestions come with Elite.", 0]);
  const full = aiRoute({ use: { ...USE, allowed: false, remaining: 0, claimId: null } });
  assert.equal((await full.ask("pricing")).status, 429);
  assert.equal(full.seen.aiCalls, 0);
});

test("a failed AI call or blocked wording doesn't use anything up", async () => {
  for (const type of ["pricing", "reply", "rewrite", "job_description", "profile_builder"]) {
    const route = aiRoute({ ai: async () => { throw new Error("model down"); } });
    await route.ask(type);
    assert.equal(route.seen.released, 1, type);
  }
  const blocked = aiRoute({ blocked: true });
  assert.equal((await blocked.ask("rewrite")).body.blocked, true);
  assert.deepEqual([blocked.seen.claimed, blocked.seen.aiCalls], [[], 0]);
  const down = aiRoute({ use: new Error("db down") });
  assert.equal((await quietly(() => down.ask("rewrite"))).status, 500);
  assert.equal(down.seen.aiCalls, 0);
});

test("the screens and the job matcher go by the shared limits", () => {
  for (const path of ["src/lib/actions/job-matching.ts", "src/app/(app)/jobs/ai-matches/page.tsx", "src/app/(app)/messages/page.tsx", "src/app/api/ai/suggest/route.ts"]) {
    assert.doesNotMatch(source(path), /[!=]== "elite"/, path);
  }
  // Server actions can be called from a browser, so counting must not be one.
  assert.doesNotMatch(source("src/lib/ai-usage.ts"), /^"use server"/m);
  assert.match(source("src/lib/ai-usage.ts"), /^import "server-only"/);
});

test("the sell page shows the server's reason for a pricing refusal, and nothing else from it", () => {
  const { planRefusal } = load("src/app/(app)/shop/sell/sell-config.ts");
  assert.equal(planRefusal({ error: "AI pricing suggestions come with Pro.", upgrade: true }), "AI pricing suggestions come with Pro.");
  for (const other of [null, "oops", {}, { error: "stack trace" }, { error: 5, upgrade: true }]) assert.equal(planRefusal(other), null);
});

// ── Instant Match ──────────────────────────────────────────────────────

function match({ use, skills = [{ user_id: "g1", skill_name: "Mowing" }], poster = "u1", areas }) {
  const seen = { claimed: [], released: [] };
  const db = fakeSupabase({ tables: {
    nexgigs_jobs: { data: { id: "job-1", category: "Home & Yard", city: "Milwaukee", state: "WI", poster_id: poster, title: "Mow" } },
    nexgigs_skills: { data: skills },
    nexgigs_profiles: { data: skills.length ? [{ id: "g1", first_name: "Gia", last_initial: "G", city: "Milwaukee", state: "WI" }] : [] },
  } });
  const { findInstantMatches } = load("src/lib/actions/instant-match.ts", {
    ...server(db),
    "@/lib/request-limits": { withinLimits: async () => true },
    "@/lib/private-location": { gigAreas: areas ?? (async () => new Map()), memberAreas: async () => new Map() },
    "@/lib/ai-usage": {
      claimAiUse: async (...args) => { seen.claimed.push(args); if (use instanceof Error) throw use; return use; },
      releaseAiUse: async (given) => { seen.released.push(given.claimId); },
    },
  });
  return { seen, find: () => findInstantMatches("job-1") };
}
const ONE = { allowed: true, limit: 1, remaining: 0, tier: "free", claimId: "c1" };

test("a match is counted per gig, and only a search that finds someone uses it up", async () => {
  const found = match({ use: ONE });
  assert.equal((await found.find()).matches[0].id, "g1");
  assert.deepEqual(found.seen, { claimed: [["u1", "instant_match", "job-1"]], released: [] });
  const nobody = match({ use: ONE, skills: [] });
  assert.deepEqual((await nobody.find()).matches, []);
  assert.deepEqual(nobody.seen.released, ["c1"]);
  const broken = match({ use: ONE, areas: async () => { throw new Error("down"); } });
  assert.match((await quietly(broken.find)).error, /try again/i);
  assert.deepEqual(broken.seen.released, ["c1"]);
});

test("at the limit there are no matches, just a way to the plans; someone else's gig counts nothing", async () => {
  const full = await match({ use: { ...ONE, allowed: false, claimId: null } }).find();
  assert.deepEqual(full, { matches: [], limitReached: true, error: "You've used today's free match" });
  const pro = await match({ use: { ...ONE, allowed: false, limit: 5, claimId: null } }).find();
  assert.equal(pro.error, "You've used today's 5 matches");
  const theirs = match({ use: ONE, poster: "someone-else" });
  assert.equal((await theirs.find()).error, "Not your job");
  assert.deepEqual(theirs.seen.claimed, []);
  assert.deepEqual((await quietly(match({ use: new Error("down") }).find)).matches, []);
  const page = source("src/app/(app)/jobs/[id]/instant-match/page.tsx");
  assert.match(page, /if \(limitReached\)/);
  assert.match(page, /href="\/subscription"/);
});

// ── Invoices ───────────────────────────────────────────────────────────

const invoices = load("src/lib/invoices.ts");
const hire = (fields = {}) => ({ id: "abcdef12-0000", agreed_price: 100, hirer_total_cents: null, poster_fee_rate: null, paid_at: null, completed_at: null, ...fields });

test("an invoice shows what was saved when the hirer paid: price, plus fee, is the total", () => {
  const free = invoices.invoiceAmounts(hire({ hirer_total_cents: 11000, poster_fee_rate: 0.1 }));
  assert.deepEqual([free.priceCents, free.feeCents, free.totalCents], [10000, 1000, 11000]);
  assert.match(free.feeLabel, /10%/);
  const growth = invoices.invoiceAmounts(hire({ hirer_total_cents: 10500, poster_fee_rate: "0.05" }));
  assert.deepEqual([growth.priceCents, growth.feeCents, growth.totalCents], [10000, 500, 10500]);
  assert.match(growth.feeLabel, /5%/);
});

test("a hire from before the fee was saved shows no made-up fee", () => {
  const old = invoices.invoiceAmounts(hire({ agreed_price: "80.50" }));
  assert.deepEqual([old.priceCents, old.feeCents, old.totalCents, old.feeLabel], [8050, 0, 8050, "Service fee"]);
});

test("a gig title can't run as a formula in the CSV", () => {
  assert.equal(invoices.csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  for (const start of ["+1", "-1", "@x", "\tx"]) assert.ok(invoices.csvCell(start).startsWith(`"'`), start);
  assert.equal(invoices.csvCell('Paint, "blue"'), '"Paint, ""blue"""');
  const csv = invoices.invoicesCsv([{
    number: "INV-1", title: "=1+1", gigger: "Mia X.", ...invoices.invoiceAmounts(hire({ hirer_total_cents: 11000, poster_fee_rate: 0.1 })),
    paidAt: "2026-12-10T12:00:00Z", completedAt: "2026-12-12T12:00:00Z",
  }]);
  assert.deepEqual(csv.split("\n"), [
    "Invoice #,Gig,Gigger,Gig price,Service fee,Total paid,Paid,Completed",
    `INV-1,"'=1+1","Mia X.",100.00,10.00,110.00,2026-12-10,2026-12-12`,
  ]);
});

test("the CSV gives the same day as the invoice, not the UTC day", () => {
  const timeZone = process.env.TZ;
  process.env.TZ = "America/Chicago";
  try {
    // 8:15 in the evening on December 22 in Milwaukee is already the 23rd in UTC.
    const evening = "2026-12-23T02:15:00Z";
    const csv = invoices.invoicesCsv([{
      number: "INV-1", title: "Paint", gigger: "Mia X.", ...invoices.invoiceAmounts(hire({})), paidAt: null, completedAt: evening,
    }]);
    assert.ok(csv.endsWith(",,2026-12-22"), csv);
    assert.equal(invoices.csvDay(evening), "2026-12-22");
  } finally {
    if (timeZone === undefined) delete process.env.TZ; else process.env.TZ = timeZone;
  }
});

test("the server decides who gets invoices, and bills the hirer", async () => {
  const run = (tables, user) => load("src/lib/actions/invoices.ts", server(fakeSupabase({ tables, user }))).getMyInvoices();
  const row = {
    ...hire({ hirer_total_cents: 10500, poster_fee_rate: 0.05 }),
    job: { title: "Paint", category: "Painting" },
    gigger: { first_name: "Mia", last_initial: "X", city: "Milwaukee", state: "WI" },
    poster: { first_name: "Bo", last_initial: "K", city: "Oak Creek", state: "WI", business_name: "Bo's Painting" },
  };
  for (const tier of [null, "pro", "elite", "business_starter"]) {
    assert.deepEqual(await run({ ...onPlan(tier), nexgigs_hired_jobs: { data: [row] } }), { ok: true, included: false }, String(tier));
  }
  const { invoices: [invoice] } = await run({ ...onPlan("business_growth"), nexgigs_hired_jobs: { data: [row] } });
  assert.deepEqual([invoice.hirer, invoice.gigger, invoice.totalCents, invoice.number], ["Bo's Painting", "Mia X.", 10500, "INV-ABCDEF12"]);
  const gone = await run({ ...onPlan("enterprise"), nexgigs_hired_jobs: { data: [{ ...row, job: null, gigger: null }] } });
  assert.deepEqual([gone.invoices[0].title, gone.invoices[0].gigger], ["Gig no longer listed", "Former NexGigs member"]);
  assert.equal((await run({}, null)).ok, false);
  assert.equal((await quietly(() => run({ ...onPlan("enterprise"), nexgigs_hired_jobs: { error: { message: "down" } } }))).ok, false);
});

test("the invoice says who was billed and who did the work", () => {
  const dialog = source("src/components/business/invoice-dialog.tsx");
  assert.match(dialog, /label="Billed to" name=\{invoice\.hirer\}/);
  assert.match(dialog, /label="Work done by" name=\{invoice\.gigger\}/);
  // Printing one invoice must not print the list behind it.
  assert.match(dialog, /createPortal\(\n\s+<div data-print-root/);
  assert.match(source("src/app/globals.css"), /@media print \{\n\s+body:has\(> \[data-print-root\]\) > :not\(\[data-print-root\]\)/);
});

// ── Earnings goals ─────────────────────────────────────────────────────

const goals = load("src/lib/earnings-goals.ts");
const NOW = new Date(2026, 11, 23, 9, 0); // a Wednesday morning
const done = (month, day, hour, price = 40) => ({ agreed_price: price, completed_at: new Date(2026, month - 1, day, hour).toISOString() });

test("money counts on the day the gig was finished, in the member's own day, week and month", () => {
  const starts = goals.periodStarts(NOW);
  const gigs = [done(12, 23, 1, 10), done(12, 22, 23, 20), done(12, 20, 0, 40), done(12, 19, 23, 80), done(11, 30, 23, 160), { agreed_price: 999, completed_at: null }];
  assert.equal(goals.earnedSince(gigs, starts.daily), 10);
  assert.equal(goals.earnedSince(gigs, starts.weekly), 70);
  assert.equal(goals.earnedSince(gigs, starts.monthly), 150);
});

test("a streak counts days in a row, and today isn't missed until it's over", () => {
  assert.equal(goals.streakDays([done(12, 22, 12), done(12, 21, 23), done(12, 20, 1)], NOW), 3);
  assert.equal(goals.streakDays([done(12, 23, 8), done(12, 22, 12), done(12, 22, 15)], NOW), 2);
  assert.equal(goals.streakDays([done(12, 21, 12)], NOW), 0);
  assert.equal(goals.streakDays([], NOW), 0);
});

test("goals are whole dollars in the range the database allows", () => {
  assert.deepEqual(goals.readGoals({ daily: "80", weekly: 400, monthly: "1500" }), { goals: { daily: 80, weekly: 400, monthly: 1500 } });
  for (const daily of ["", "abc", 0, -5, 12.5, 100001, null, undefined, NaN]) {
    assert.ok(goals.readGoals({ daily, weekly: 400, monthly: 1500 }).error, String(daily));
  }
  assert.match(source("supabase/migrations/20261225000000_plan_features.sql"), new RegExp(`daily between 1 and ${goals.MAX_GOAL}\\b`));
});

test("every member can save goals, on any plan, and only their own", async () => {
  const save = async (tier, input = { daily: 80, weekly: 400, monthly: 1500 }, user) => {
    const admin = fakeSupabase();
    const action = load("src/lib/actions/earnings-goals.ts", {
      ...server(fakeSupabase({ tables: onPlan(tier), user })),
      "@/lib/supabase/admin": { createAdminClient: () => admin },
    });
    return { result: await action.saveEarningsGoals(input), saved: admin.calls.find(([, name]) => name === "upsert")?.[2] };
  };
  for (const tier of [null, "pro", "elite", "business_growth"]) {
    const { result, saved } = await save(tier);
    assert.equal(result.ok, true, String(tier));
    assert.deepEqual([saved.user_id, saved.daily, saved.weekly, saved.monthly], ["u1", 80, 400, 1500]);
  }
  for (const attempt of [save(null, { daily: 0, weekly: 1, monthly: 1 }), save("pro", undefined, null)]) {
    const { result, saved } = await attempt;
    assert.equal(result.ok, false);
    assert.equal(saved, undefined);
  }
  // Extra fields from a tampered request never reach the table.
  const { saved } = await save(null, { daily: 1, weekly: 2, monthly: 3, user_id: "someone-else" });
  assert.equal(saved.user_id, "u1");
});

test("own goals are listed as free, not as a reason to buy Pro", () => {
  assert.ok(GIGGER_PLANS.free.includes("Set your own earnings goals"));
  assert.ok(![...GIGGER_PLANS.pro, ...GIGGER_PLANS.elite].some((line) => /goal/i.test(line)));
  assert.doesNotMatch(source("src/components/earnings/earnings-tracker.tsx"), /Pro\b|\/subscription/);
});

// ── High demand alerts ─────────────────────────────────────────────────

const demand = load("src/lib/demand-alerts.ts");

test("one message per member, busiest category first", () => {
  assert.deepEqual(demand.byMember([
    { user_id: "a", category: "Cleaning", gigs: 3 }, { user_id: "a", category: "Moving", gigs: 5 }, { user_id: "b", category: "Moving", gigs: 4 },
  ]), [
    { userId: "a", categories: [{ category: "Moving", gigs: 5 }, { category: "Cleaning", gigs: 3 }] },
    { userId: "b", categories: [{ category: "Moving", gigs: 4 }] },
  ]);
  const one = demand.demandMessage([{ category: "Pet Care & Walks", gigs: 3 }]);
  assert.equal(one.body, "3 Pet Care & Walks gigs near you have fewer than 3 applicants. Get your bid in early.");
  assert.equal(one.link, "/jobs?category=Pet%20Care%20%26%20Walks");
  const many = demand.demandMessage([["A", 6], ["B", 5], ["C", 4], ["D", 3]].map(([category, gigs]) => ({ category, gigs })));
  assert.match(many.body, /^6 A, 5 B and 4 C gigs near you/);
  assert.equal(many.link, "/jobs");
});

function cron({ due = [], claimed, send = async () => {}, listError = null }) {
  const sent = [];
  const admin = fakeSupabase({ rpc: { nexgigs_demand_due: { data: due, error: listError } } });
  const { rpc } = admin;
  admin.rpc = async (name, args) => {
    const result = await rpc(name, args);
    return name === "nexgigs_demand_claim" ? { data: claimed ?? args.p_categories, error: null } : result;
  };
  const { GET } = load("src/app/api/cron/demand-alerts/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => ({ status: init?.status ?? 200, body }) } },
    "@/lib/supabase/admin": { createAdminClient: () => admin },
    "@/lib/notifications": { sendNotification: async (input) => { await send(input); sent.push(input); } },
  });
  return { sent, admin, run: (key) => GET({ headers: new Headers(key ? { authorization: `Bearer ${key}` } : {}) }) };
}
async function withSecret(run) {
  const before = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "test-key";
  try { return await run(); } finally {
    if (before === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = before;
  }
}
const DUE = [{ user_id: "a", category: "Cleaning", gigs: 3 }, { user_id: "a", category: "Moving", gigs: 4 }];

test("the daily job needs its key and runs from vercel.json", () => withSecret(async () => {
  for (const key of [undefined, "wrong"]) {
    const job = cron({ due: DUE });
    assert.equal((await job.run(key)).status, 401);
    assert.deepEqual([job.sent, job.admin.calls], [[], []]);
  }
  assert.ok(JSON.parse(source("vercel.json")).crons.some((entry) => entry.path === "/api/cron/demand-alerts"));
}));

test("each member gets one alert, naming only the categories really claimed", () => withSecret(async () => {
  const all = cron({ due: DUE });
  assert.deepEqual((await all.run("test-key")).body, { ok: true, due: 1, sent: 1, failed: 0 });
  assert.equal(all.sent.length, 1);
  assert.deepEqual([all.sent[0].userId, all.sent[0].type], ["a", "demand"]);
  assert.match(all.sent[0].body, /^4 Moving and 3 Cleaning gigs/);
  const some = cron({ due: DUE, claimed: ["Cleaning"] });
  await some.run("test-key");
  assert.match(some.sent[0].body, /^3 Cleaning gigs/);
  const none = cron({ due: DUE, claimed: [] });
  assert.equal((await none.run("test-key")).body.sent, 0);
  assert.deepEqual(none.sent, []);
}));

test("an alert that fails to send is released for tomorrow, and the others still go", () => withSecret(() => quietly(async () => {
  const job = cron({
    due: [...DUE, { user_id: "b", category: "Moving", gigs: 3 }],
    send: async ({ userId }) => { if (userId === "a") throw new Error("down"); },
  });
  assert.deepEqual((await job.run("test-key")).body, { ok: false, due: 2, sent: 1, failed: 1 });
  assert.deepEqual(job.sent.map((n) => n.userId), ["b"]);
  const release = job.admin.calls.filter(([table]) => table === "nexgigs_demand_alerts");
  assert.deepEqual(release.map(([, name]) => name), ["delete", "eq", "in"]);
  assert.deepEqual(release[1].slice(2), ["user_id", "a"]);
  assert.equal((await cron({ listError: { message: "down" } }).run("test-key")).status, 500);
})));

test("High demand alerts are a Pro feature now, and can reach the phone", () => {
  assert.ok(GIGGER_PLANS.pro.includes("High demand alerts"));
  assert.ok(!NOT_AVAILABLE_YET.gigger.includes("High demand alerts"));
  assert.match(source("src/lib/notifications.ts"), /"demand"\]\.includes\(input\.type\)/);
});

// ── Business badge ─────────────────────────────────────────────────────

test("the Business badge shows on gig cards, gig pages and shop listings, for business plans only", () => {
  for (const path of ["src/components/jobs/gig-card.tsx", "src/components/shop/listing-card.tsx", "src/app/(app)/jobs/[id]/page.tsx", "src/app/(app)/shop/[id]/page.tsx", "src/app/(app)/shop/seller/[id]/page.tsx"]) {
    assert.match(source(path), /<BusinessBadge userId=/, path);
  }
  for (const tier of ["business_starter", "business_growth", "enterprise"]) assert.ok(limits.isBusinessPlan(tier));
  for (const tier of [null, undefined, "free", "pro", "elite"]) assert.ok(!limits.isBusinessPlan(tier));
  assert.doesNotMatch(source("src/components/ui/business-badge.tsx").replace(/\/\*\*[\s\S]*?\*\//g, ""), /verified/i);
});
