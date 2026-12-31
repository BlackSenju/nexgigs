// The gig payment loop: fee math and button rules (pure TypeScript), the
// Stripe event mapper with fake dependencies, and the real migration in
// PGlite with Supabase's default grants, so its own revokes are what keep
// members from writing hires and reviews directly.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test, before } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const loaded = new Map();
function load(relativePath) {
  if (loaded.has(relativePath)) return loaded.get(relativePath);
  const { outputText } = ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  loaded.set(relativePath, exports);
  const localRequire = (name) => name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`) : require(name);
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

const pay = load("src/lib/gig-payments.ts");
const events = load("src/lib/gig-hire-events.ts");

// ── Fees ────────────────────────────────────────────────────────────────────
test("hirer fees come from the best matching plan, defaulting to 10%; giggers pay nothing", () => {
  assert.equal(pay.posterFeeRate([]), 0.10);
  assert.equal(pay.posterFeeRate([{ tier: "business_starter" }]), 0.07);
  assert.equal(pay.giggerCommissionRate(), 0, "giggers keep 100% (docs/plans/fees.md)");
  assert.equal(pay.GIGGER_COMMISSION, 0);
  assert.equal(pay.posterFeeRate([{ tier: "business_growth" }]), 0.05);
  assert.equal(pay.posterFeeRate([{ tier: "enterprise" }]), 0.03);
  // A gigger plan says nothing about hiring fees, and the reverse.
  assert.equal(pay.posterFeeRate([{ tier: "elite" }]), 0.10);
  assert.equal(pay.posterFeeRate([{ tier: "made_up" }, { tier: null }]), 0.10);
  // With no commission, the gigger gets the whole price and NexGigs only the hirer's fee.
  const q = pay.quoteGigHire(6000, 0.10, pay.giggerCommissionRate());
  assert.deepEqual([q.giggerPayoutCents, q.commissionCents, q.platformFeeCents, q.hirerTotalCents], [6000, 0, 600, 6600]);
});

test("the hirer's fee is at least $3, on every plan (owner: Yes, $3 minimum)", () => {
  assert.equal(pay.MIN_POSTER_FEE_CENTS, 300);
  const small = pay.quoteGigHire(1000, 0.10, 0);
  assert.deepEqual([small.posterFeeCents, small.hirerTotalCents, small.giggerPayoutCents], [300, 1300, 1000]);
  assert.equal(pay.quoteGigHire(3000, 0.10, 0).posterFeeCents, 300, "at $30 the two are equal");
  assert.equal(pay.quoteGigHire(3010, 0.10, 0).posterFeeCents, 301, "above $30 the 10% takes over");
  assert.equal(pay.quoteGigHire(5000, 0.03, 0).posterFeeCents, 300, "a business plan's lower rate keeps the minimum");
  assert.equal(pay.quoteGigHire(50, 0.10, 0).hirerTotalCents, 350);
  assert.equal(small.hirerTotalCents, small.giggerPayoutCents + small.platformFeeCents, "every cent is accounted for");

  assert.equal(pay.serviceFeeLabel(1000, 0.10, 300), "Service fee ($3.00 minimum)");
  assert.equal(pay.serviceFeeLabel(6000, 0.10, 600), "Service fee (10%)");
  assert.equal(pay.serviceFeeLabel(3000, 0.10, 300), "Service fee (10%)");
  // Hires made before the minimum, at 7%, still read as 7%.
  assert.equal(pay.serviceFeeLabel(1000, 0.07, 70), "Service fee (7%)");
});

test("a quote adds the hirer's fee on top and takes the commission out of the gigger's share", () => {
  const q = pay.quoteGigHire(10000, 0.07, 0.05);
  assert.deepEqual(
    [q.posterFeeCents, q.hirerTotalCents, q.commissionCents, q.giggerPayoutCents, q.platformFeeCents],
    [700, 10700, 500, 9500, 1200],
  );
  assert.equal(q.hirerTotalCents, q.giggerPayoutCents + q.platformFeeCents, "every cent is accounted for");
  const odd = pay.quoteGigHire(12345, 0.07, 0.03);
  assert.equal(odd.posterFeeCents, 864, "864.15 rounds to 864");
  assert.equal(odd.commissionCents, 370, "370.35 rounds to 370");
  assert.equal(odd.hirerTotalCents, odd.giggerPayoutCents + odd.platformFeeCents);
  assert.throws(() => pay.quoteGigHire(49, 0.07, 0.05), RangeError);
  assert.throws(() => pay.quoteGigHire(10.5, 0.07, 0.05), RangeError);
  assert.throws(() => pay.quoteGigHire(1000, 1, 0.05), RangeError);
});

test("earnings use what the gigger was actually paid, else the rate recorded when hired", () => {
  // Paid through Stripe: the payout is exact.
  assert.deepEqual(pay.giggerEarnings({ agreed_price: 40, gigger_commission_rate: 0.05, gigger_payout_cents: 3800 }),
    { gross: 40, fee: 2, net: 38 });
  assert.deepEqual(pay.giggerEarnings({ agreed_price: "12.35", gigger_commission_rate: "0.03", gigger_payout_cents: 1198 }),
    { gross: 12.35, fee: 0.37, net: 11.98 });
  // No payout recorded: the rate saved on the hire.
  assert.deepEqual(pay.giggerEarnings({ agreed_price: 100, gigger_commission_rate: 0.01, gigger_payout_cents: null }),
    { gross: 100, fee: 1, net: 99 });
  // Older hires saved neither: no money went through NexGigs, so no fee.
  assert.deepEqual(pay.giggerEarnings({ agreed_price: 20, gigger_commission_rate: null, gigger_payout_cents: null }),
    { gross: 20, fee: 0, net: 20 });
  assert.deepEqual(pay.giggerEarnings({ agreed_price: null, gigger_commission_rate: null, gigger_payout_cents: null }),
    { gross: 0, fee: 0, net: 0 });
});

test("the agreed price is the bid, else the gig's fixed price", () => {
  assert.equal(pay.agreedPriceCents("45.50", 60), 4550);
  assert.equal(pay.agreedPriceCents(null, 60), 6000);
  assert.equal(pay.agreedPriceCents(0, 60), 6000, "a zero bid is no bid");
  assert.equal(pay.agreedPriceCents(null, null), null);
  assert.equal(pay.agreedPriceCents("abc", undefined), null);
  assert.equal(pay.toCents(19.999), 2000);
});

test("each side sees only its own buttons", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  const hours = (n) => new Date(now.getTime() + n * 3600000).toISOString();
  const active = { status: "active" };
  assert.deepEqual(pay.gigActionsFor("gigger", active, now), { markDone: true, confirm: false, reportProblem: false, cancel: true, review: false });
  assert.deepEqual(pay.gigActionsFor("hirer", active, now), { markDone: false, confirm: true, reportProblem: false, cancel: true, review: false });
  const done = { status: "done", confirm_by: hours(10) };
  assert.equal(pay.gigActionsFor("hirer", done, now).reportProblem, true);
  assert.equal(pay.gigActionsFor("hirer", done, now).cancel, false, "after Mark done it's a problem, not a cancel");
  assert.equal(pay.gigActionsFor("hirer", { ...done, confirm_by: hours(-1) }, now).reportProblem, false);
  assert.equal(pay.gigActionsFor("gigger", done, now).markDone, false);
  const completed = { status: "completed", confirmed_at: hours(-24 * 13) };
  assert.equal(pay.gigActionsFor("gigger", completed, now).review, true);
  assert.equal(pay.gigActionsFor("hirer", { ...completed, confirmed_at: hours(-24 * 15) }, now).review, false, "closes when one-sided reviews show");
  assert.equal(pay.gigStatusLabel("payment_released"), "Completed");
  assert.equal(pay.gigStatusLabel("nonsense"), "Unknown");
});

// ── Stripe events ───────────────────────────────────────────────────────────
const HIRE = "a1000000-0000-4000-8000-000000000001";

const sessionEvent = (type, session = {}) => ({
  id: `evt_${type}`, type,
  data: { object: {
    id: "cs_test_1", payment_status: "paid", amount_total: 10700, payment_intent: "pi_1",
    metadata: { nexgigs_type: "gig_hire", nexgigs_hired_job_id: HIRE }, ...session,
  } },
});

test("only gig hire checkouts are read as hires", () => {
  assert.equal(events.gigActionFromEvent(sessionEvent("checkout.session.completed", { metadata: { nexgigs_type: "shop_purchase", nexgigs_order_id: HIRE } })), null);
  assert.equal(events.gigActionFromEvent(sessionEvent("checkout.session.completed", { metadata: { nexgigs_type: "gig_hire", nexgigs_hired_job_id: "nope" } })), null);
  assert.equal(events.gigActionFromEvent(sessionEvent("checkout.session.completed", { payment_status: "unpaid" })), null);
  assert.equal(events.gigActionFromEvent(sessionEvent("checkout.session.completed")).action, "paid");
  assert.equal(events.gigActionFromEvent(sessionEvent("checkout.session.async_payment_failed")).action, "expired");
  assert.equal(events.gigActionFromEvent({ id: "evt_x", type: "customer.created", data: { object: {} } }), null);
});

function fakeDeps(result, overrides = {}) {
  const calls = { apply: [], notify: [], alert: [], refund: [] };
  return {
    calls,
    deps: {
      applyEvent: async (args) => { calls.apply.push(args); return { data: result, error: null }; },
      retrievePaymentIntent: async () => ({ metadata: { nexgigs_type: "gig_hire", nexgigs_hired_job_id: HIRE }, chargeId: "ch_1" }),
      gigTitle: async () => "Mow the lawn",
      notify: async (n) => { calls.notify.push(n); },
      alert: async (m) => { calls.alert.push(m); },
      refundPayment: async (pi, key) => { calls.refund.push({ pi, key }); return "re_1"; },
      ...overrides,
    },
  };
}

test("a paid hire passes the charge to the database and tells both sides", async () => {
  const { deps, calls } = fakeDeps({ outcome: "applied", hired_job_id: HIRE, job_id: "j", poster_id: "p", gigger_id: "g", from_status: "awaiting_payment", to_status: "active" });
  assert.equal(await events.applyGigStripeEvent(sessionEvent("checkout.session.completed"), deps), "handled");
  assert.equal(calls.apply[0].p_charge_id, "ch_1");
  assert.equal(calls.apply[0].p_amount_cents, 10700);
  assert.deepEqual(calls.notify.map((n) => n.userId).sort(), ["g", "p"]);
  assert.ok(calls.notify.every((n) => n.link === `/gigs/hired/${HIRE}` && n.type === "hired"));
  assert.ok(calls.notify.every((n) => !/escrow/i.test(n.body)), "never says escrow");
  assert.equal(calls.alert.length, 0);
});

test("a mismatch alerts, a failed notification doesn't make Stripe resend, and a database error does", async () => {
  const mismatch = fakeDeps({ outcome: "mismatch", hired_job_id: HIRE, from_status: "cancelled", payment_intent_id: null });
  assert.equal(await events.applyGigStripeEvent(sessionEvent("checkout.session.completed"), mismatch.deps), "handled");
  assert.deepEqual(mismatch.calls.refund, [{ pi: "pi_1", key: "nexgigs-gig-stray-refund-pi_1" }], "a payment nobody was hired on goes back");
  assert.match(mismatch.calls.alert[0], /Refunded in full: re_1/);

  const own = fakeDeps({ outcome: "mismatch", hired_job_id: HIRE, from_status: "active", payment_intent_id: "pi_1" });
  await events.applyGigStripeEvent(sessionEvent("checkout.session.completed", { amount_total: 1 }), own.deps);
  assert.equal(own.calls.refund.length, 0, "the hire's own payment is never refunded here");
  assert.match(own.calls.alert[0], /did not match/);

  const refundDown = fakeDeps({ outcome: "mismatch", hired_job_id: HIRE, from_status: "cancelled", payment_intent_id: null },
    { refundPayment: async () => { throw new Error("stripe down"); } });
  assert.equal(await events.applyGigStripeEvent(sessionEvent("checkout.session.completed"), refundDown.deps), "handled");
  assert.match(refundDown.calls.alert[0], /Refund it by hand/);

  const flaky = fakeDeps({ outcome: "applied", hired_job_id: HIRE, job_id: "j", poster_id: "p", gigger_id: "g", to_status: "active" },
    { notify: async () => { throw new Error("push down"); } });
  assert.equal(await events.applyGigStripeEvent(sessionEvent("checkout.session.completed"), flaky.deps), "handled");

  const broken = fakeDeps(null, { applyEvent: async () => ({ data: null, error: { message: "db down" } }) });
  await assert.rejects(events.applyGigStripeEvent(sessionEvent("checkout.session.completed"), broken.deps), /db down/);
});

test("a dispute is only a gig's when the payment says so", async () => {
  const dispute = { id: "evt_d", type: "charge.dispute.created", data: { object: { payment_intent: "pi_9" } } };
  const notGig = fakeDeps({}, { retrievePaymentIntent: async () => ({ metadata: { nexgigs_type: "shop_purchase" }, chargeId: null }) });
  assert.equal(await events.applyGigStripeEvent(dispute, notGig.deps), "not_gig");
  assert.equal(notGig.calls.apply.length, 0);
  const gig = fakeDeps({ outcome: "applied", hired_job_id: HIRE, from_status: "done", to_status: "problem" });
  assert.equal(await events.applyGigStripeEvent(dispute, gig.deps), "handled");
  assert.match(gig.calls.alert[0], /on hold/);
});

test("only a clear no from Stripe frees a payout or refund for another try", () => {
  assert.equal(pay.stripeRefusedOutright({ type: "StripeInvalidRequestError" }), true);
  assert.equal(pay.stripeRefusedOutright({ type: "StripeCardError" }), true);
  assert.equal(pay.stripeRefusedOutright({ type: "StripeConnectionError" }), false, "the money may have moved");
  assert.equal(pay.stripeRefusedOutright({ type: "StripeAPIError" }), false);
  assert.equal(pay.stripeRefusedOutright(new Error("timeout")), false);
  assert.equal(pay.stripeRefusedOutright(null), false);
});

test("the old hire, pay and review actions refuse to run", () => {
  assert.match(pay.legacyGigStepClosed().error, /Hire button/);
  for (const [file, names] of [["applications", ["acceptApplication"]], ["payments", ["hireGigger", "completeJob", "cancelJob"]], ["ratings", ["submitRating"]]]) {
    const source = readFileSync(resolve(__dirname, `../src/lib/actions/${file}.ts`), "utf8");
    for (const name of names) {
      const body = source.slice(source.indexOf(`export async function ${name}(`));
      const firstLines = body.slice(body.indexOf(") {"), body.indexOf(") {") + 120);
      assert.match(firstLines, /legacyGigStepClosed\(\);\s+if \(closed\) return closed;/, `${name} is closed`);
    }
  }
});

// ── Database ────────────────────────────────────────────────────────────────
const POSTER = "b0000000-0000-4000-8000-000000000001";
const GIGGER = "c0000000-0000-4000-8000-000000000002";
const OTHER = "d0000000-0000-4000-8000-000000000003";
const ADMIN = "e0000000-0000-4000-8000-000000000004";

const SETUP = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

  create table public.nexgigs_profiles (id uuid primary key, first_name text, suspended_at timestamptz, verification_tier text);
  create table public.nexgigs_blocks (blocker_id uuid, blocked_id uuid);
  create function public.nexgigs_is_suspended(p_user_id uuid) returns boolean language sql stable as $$
    select coalesce((select suspended_at is not null from public.nexgigs_profiles where id = p_user_id), false) $$;
  create function public.nexgigs_users_blocked(p_a uuid, p_b uuid) returns boolean language sql stable as $$
    select exists (select 1 from public.nexgigs_blocks where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a)) $$;
  create table public.nexgigs_jobs (id uuid primary key default gen_random_uuid(), poster_id uuid, title text, status text default 'open', price numeric);
  create table public.nexgigs_applications (
    id uuid primary key default gen_random_uuid(), job_id uuid references public.nexgigs_jobs(id), gigger_id uuid,
    bid_amount numeric, status text default 'pending', unique (job_id, gigger_id));
  create table public.nexgigs_hired_jobs (
    id uuid primary key default gen_random_uuid(), job_id uuid references public.nexgigs_jobs(id),
    poster_id uuid references public.nexgigs_profiles(id), gigger_id uuid references public.nexgigs_profiles(id),
    agreed_price numeric not null, escrow_payment_intent_id text, escrow_amount numeric, status text default 'active',
    started_at timestamptz, completed_at timestamptz, payment_released_at timestamptz, created_at timestamptz default now());
  alter table public.nexgigs_hired_jobs enable row level security;
  create policy "Hired jobs visible to participants" on public.nexgigs_hired_jobs for select
    using (auth.uid() = poster_id or auth.uid() = gigger_id);
  create table public.nexgigs_ratings (
    id uuid primary key default gen_random_uuid(), job_id uuid references public.nexgigs_hired_jobs(id),
    rater_id uuid, ratee_id uuid, rater_type text not null,
    quality_score integer check (quality_score between 1 and 5), punctuality_score integer check (punctuality_score between 1 and 5),
    communication_score integer check (communication_score between 1 and 5), would_hire_again boolean, review_text text,
    -- Generated, as in production: inserts must leave it out.
    overall_score numeric generated always as ((quality_score + punctuality_score + communication_score)::numeric / 3.0) stored,
    created_at timestamptz default now(), unique (job_id, rater_id));
  alter table public.nexgigs_ratings enable row level security;
  create policy "Ratings publicly readable" on public.nexgigs_ratings for select using (true);
  create policy "Users submit own ratings" on public.nexgigs_ratings for insert with check (auth.uid() = rater_id);
  create table public.nexgigs_user_ratings (
    user_id uuid primary key references public.nexgigs_profiles(id), average_rating numeric default 0, total_ratings integer default 0,
    five_star_count integer default 0, one_star_count integer default 0, would_hire_again_percentage numeric default 0,
    badge_tier text default 'new', last_updated timestamptz default now());
  alter table public.nexgigs_user_ratings enable row level security;
  create policy "User ratings publicly readable" on public.nexgigs_user_ratings for select using (true);

  insert into public.nexgigs_profiles (id, first_name) values
    ('${POSTER}', 'Pat'), ('${GIGGER}', 'Gil'), ('${OTHER}', 'Oz'), ('${ADMIN}', 'Ada');
`;

let db;
let eventSeq = 0;
const newEvent = () => `evt_gig_${++eventSeq}`;

async function as(role, userId, sql, params) {
  const claims = JSON.stringify(userId ? { role, sub: userId } : { role });
  await db.exec(`reset role; select set_config('request.jwt.claims', '${claims}', false); set role ${role};`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
  }
}
const service = (sql, params) => as("service_role", null, sql, params);
const member = (userId, sql, params) => as("authenticated", userId, sql, params);
async function rejects(promise, pattern) {
  await assert.rejects(promise, (error) => { assert.match(String(error.message), pattern); return true; });
}

async function gigWithApplicants(price = 100, applicants = [GIGGER, OTHER]) {
  const { rows: [job] } = await db.query(
    `insert into public.nexgigs_jobs (poster_id, title, price) values ($1, 'Mow the lawn', $2) returning id`, [POSTER, price]);
  const apps = [];
  for (const gigger of applicants) {
    const { rows: [app] } = await db.query(
      `insert into public.nexgigs_applications (job_id, gigger_id) values ($1, $2) returning id`, [job.id, gigger]);
    apps.push(app.id);
  }
  return { jobId: job.id, apps };
}

async function startHire(appId, { poster = POSTER, supersede = null, total = 10700 } = {}) {
  const { rows: [{ r }] } = await service(
    `select public.nexgigs_gig_start_hire($1, $2, 10000, $3, 9500, $4, 0.07, 0.05, now() + interval '1 hour', $5) as r`,
    [poster, appId, total, total - 9500, supersede]);
  return r;
}

async function paidHire() {
  const gig = await gigWithApplicants();
  const started = await startHire(gig.apps[0]);
  const session = `cs_${started.hired_job_id.slice(0, 8)}`;
  await service(`select public.nexgigs_gig_set_checkout_session($1, $2)`, [started.hired_job_id, session]);
  const r = await applyEvent({ action: "paid", hire: started.hired_job_id, session, pi: `pi_${session}`, charge: `ch_${session}`, amount: 10700 });
  assert.equal(r.outcome, "applied");
  return { ...gig, hire: started.hired_job_id, session };
}

async function applyEvent({ action, hire = null, session = null, pi = null, charge = null, amount = null, id = newEvent() }) {
  const { rows: [{ r }] } = await service(
    `select public.nexgigs_gig_apply_stripe_event($1, 'test', $2, $3, $4, $5, $6, $7) as r`,
    [id, action, hire, session, pi, charge, amount]);
  return r;
}

const hireRow = async (id) => (await db.query(`select * from public.nexgigs_hired_jobs where id = $1`, [id])).rows[0];
const jobStatus = async (id) => (await db.query(`select status from public.nexgigs_jobs where id = $1`, [id])).rows[0].status;
const appStatuses = async (jobId) => (await db.query(
  `select gigger_id, status from public.nexgigs_applications where job_id = $1 order by gigger_id`, [jobId])).rows.map((r) => r.status);

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  await db.exec(readFileSync(resolve(__dirname, "../supabase/migrations/20261216000000_gig_payment_loop.sql"), "utf8"));
  await db.exec(readFileSync(resolve(__dirname, "../supabase/migrations/20261231020000_recheck_gig_quote.sql"), "utf8"));
});

test("a higher posted price invalidates a stale checkout unless the applicant bid the quoted price", async () => {
  const gig = await gigWithApplicants();
  await db.query("update public.nexgigs_jobs set price=110 where id=$1", [gig.jobId]);
  await rejects(startHire(gig.apps[0]), /Review the price/);
  assert.equal((await db.query("select id from public.nexgigs_hired_jobs where job_id=$1", [gig.jobId])).rows.length, 0);
  await db.query("update public.nexgigs_applications set bid_amount=105 where id=$1", [gig.apps[0]]);
  await rejects(startHire(gig.apps[0]), /Review the price/);
  await db.query("update public.nexgigs_applications set bid_amount=100 where id=$1", [gig.apps[0]]);
  assert.equal((await startHire(gig.apps[0])).outcome, "created");
});

test("members can't write hires or reviews directly, or call the money steps", async () => {
  const { hire } = await paidHire();
  await rejects(member(POSTER, `update public.nexgigs_hired_jobs set status = 'completed' where id = $1`, [hire]), /permission denied/);
  await rejects(member(GIGGER, `insert into public.nexgigs_ratings (job_id, rater_id, ratee_id, rater_type) values ($1, $2, $3, 'gigger')`,
    [hire, GIGGER, POSTER]), /permission denied/);
  await rejects(member(POSTER, `select public.nexgigs_gig_claim_release($1, 'hirer', $2)`, [hire, POSTER]), /permission denied/);
  await rejects(member(POSTER, `select public.nexgigs_gig_start_hire($1, $1, 1, 1, 1, 0, 0, 0, now())`, [POSTER]), /permission denied/);
  await rejects(as("anon", null, `select * from public.nexgigs_hired_jobs`), /permission denied/);
  const { rows } = await member(OTHER, `select id from public.nexgigs_hired_jobs where id = $1`, [hire]);
  assert.equal(rows.length, 0, "outsiders can't see a hire");
  assert.equal((await member(GIGGER, `select id from public.nexgigs_hired_jobs where id = $1`, [hire])).rows.length, 1);
});

test("starting a hire checks the gig, the amounts, safety, and keeps one hire per gig", async () => {
  const gig = await gigWithApplicants();
  await rejects(startHire(gig.apps[0], { poster: OTHER }), /own gigs/);
  await rejects(service(`select public.nexgigs_gig_start_hire($1, $2, 10000, 10700, 9500, 1000, 0.07, 0.05, now())`, [POSTER, gig.apps[0]]), /add up/);

  await db.query(`insert into public.nexgigs_blocks values ($1, $2)`, [GIGGER, POSTER]);
  await rejects(startHire(gig.apps[0]), /can't hire this member/);
  await db.query(`delete from public.nexgigs_blocks`);

  const first = await startHire(gig.apps[0]);
  assert.equal(first.outcome, "created");
  const row = await hireRow(first.hired_job_id);
  assert.equal(row.status, "awaiting_payment");
  assert.equal(row.hirer_total_cents, 10700);
  assert.equal(Number(row.agreed_price), 100);

  await service(`select public.nexgigs_gig_set_checkout_session($1, 'cs_first')`, [first.hired_job_id]);
  const again = await startHire(gig.apps[0]);
  assert.deepEqual([again.outcome, again.session_id], ["existing", "cs_first"], "the same applicant reuses the open checkout");

  const other = await startHire(gig.apps[1]);
  assert.deepEqual([other.outcome, other.session_id], ["busy", "cs_first"], "another applicant waits for that checkout to be closed");
  const replaced = await startHire(gig.apps[1], { supersede: "cs_first" });
  assert.equal(replaced.outcome, "created");
  assert.equal((await hireRow(first.hired_job_id)).status, "cancelled");
  await rejects(db.query(`insert into public.nexgigs_hired_jobs (job_id, poster_id, gigger_id, agreed_price, status)
    values ($1, $2, $3, 1, 'active')`, [gig.jobId, POSTER, GIGGER]), /duplicate key/);
});

test("payment makes the hire active, hires the gig, and closes the other applications", async () => {
  const { hire, jobId, session } = await paidHire();
  const row = await hireRow(hire);
  assert.equal(row.status, "active");
  assert.equal(row.charge_id, `ch_${session}`);
  assert.ok(row.paid_at);
  assert.equal(await jobStatus(jobId), "hired");
  assert.deepEqual(await appStatuses(jobId), ["accepted", "closed"]);

  const replay = await applyEvent({ action: "paid", hire, session, pi: "pi_x", charge: "ch_x", amount: 10700, id: `evt_gig_${eventSeq}` });
  assert.equal(replay.outcome, "duplicate");
  const wrongAmount = await applyEvent({ action: "paid", hire, session, pi: `pi_${session}`, charge: "ch_w", amount: 1 });
  assert.equal(wrongAmount.outcome, "mismatch");
  assert.equal(wrongAmount.payment_intent_id, `pi_${session}`, "the server compares this before refunding anything");
  await rejects(applyEvent({ action: "paid", hire, session, pi: "pi_nocharge", amount: 10700 }), /no payment or charge yet/);
});

test("an expired checkout cancels the hire; a late payment on it is flagged", async () => {
  const gig = await gigWithApplicants();
  const { hired_job_id: hire } = await startHire(gig.apps[0]);
  await service(`select public.nexgigs_gig_set_checkout_session($1, 'cs_exp')`, [hire]);
  assert.equal((await applyEvent({ action: "expired", hire, session: "cs_other" })).outcome, "ignored", "only its own session closes it");
  assert.equal((await applyEvent({ action: "expired", hire, session: "cs_exp" })).outcome, "applied");
  const row = await hireRow(hire);
  assert.deepEqual([row.status, row.cancel_reason], ["cancelled", "checkout_expired"]);
  assert.equal(await jobStatus(gig.jobId), "open");
  const late = await applyEvent({ action: "paid", hire, session: "cs_exp", pi: "pi_late", charge: "ch_late", amount: 10700 });
  assert.deepEqual([late.outcome, late.payment_intent_id], ["mismatch", null], "nothing recorded, so the server refunds pi_late");
  assert.equal((await startHire(gig.apps[1])).outcome, "created", "the gig can be hired again");
});

test("only the gigger marks done; then the hirer has 3 days to report a problem", async () => {
  const { hire } = await paidHire();
  await rejects(member(POSTER, `select public.nexgigs_gig_mark_done($1)`, [hire]), /Only the gigger/);
  await rejects(member(POSTER, `select public.nexgigs_gig_report_problem($1, 'late')`, [hire]), /3 days after/);
  await member(GIGGER, `select public.nexgigs_gig_mark_done($1)`, [hire]);
  const row = await hireRow(hire);
  assert.equal(row.status, "done");
  const days = (Date.parse(row.confirm_by) - Date.parse(row.done_at)) / 86400000;
  assert.ok(Math.abs(days - 3) < 0.001);
  await rejects(member(GIGGER, `select public.nexgigs_gig_report_problem($1, 'x')`, [hire]), /Only the hirer/);
  await rejects(member(POSTER, `select public.nexgigs_gig_report_problem($1, '   ')`, [hire]), /what went wrong/);
  await member(POSTER, `select public.nexgigs_gig_report_problem($1, 'Half the lawn')`, [hire]);
  assert.equal((await hireRow(hire)).status, "problem");
  await rejects(service(`select public.nexgigs_gig_claim_release($1, 'hirer', $2)`, [hire, POSTER]), /can't be confirmed/);
  await rejects(service(`select public.nexgigs_gig_claim_cancel($1, 'member', $2)`, [hire, POSTER]), /Report a problem/);
});

test("a payout is claimed once, can be put back after a Stripe failure, and finishes the gig", async () => {
  const { hire, jobId } = await paidHire();
  await rejects(service(`select public.nexgigs_gig_claim_release($1, 'hirer', $2)`, [hire, GIGGER]), /Only the hirer/);
  await rejects(service(`select public.nexgigs_gig_claim_release($1, 'auto', null)`, [hire]), /Not due/);
  const { rows: [{ c }] } = await service(`select public.nexgigs_gig_claim_release($1, 'hirer', $2) as c`, [hire, POSTER]);
  assert.equal(c.payout_cents, 9500);
  await rejects(service(`select public.nexgigs_gig_claim_release($1, 'hirer', $2)`, [hire, POSTER]), /can't be confirmed/, "a second tap can't claim it again");
  await rejects(service(`select public.nexgigs_gig_claim_cancel($1, 'member', $2)`, [hire, GIGGER]), /marked done|can't be cancelled/);

  await service(`select public.nexgigs_gig_unclaim($1)`, [hire]);
  assert.equal((await hireRow(hire)).status, "active");

  await service(`select public.nexgigs_gig_claim_release($1, 'hirer', $2)`, [hire, POSTER]);
  await service(`select public.nexgigs_gig_finish_release($1, 'tr_1', 'hirer')`, [hire]);
  const row = await hireRow(hire);
  assert.deepEqual([row.status, row.payout_transfer_id, row.confirmed_by], ["completed", "tr_1", "hirer"]);
  assert.equal(await jobStatus(jobId), "completed");
  await rejects(service(`select public.nexgigs_gig_finish_release($1, 'tr_2', 'hirer')`, [hire]), /wasn't claimed/);
});

test("the daily job pays out only gigs past their 3 days", async () => {
  const { hire } = await paidHire();
  await member(GIGGER, `select public.nexgigs_gig_mark_done($1)`, [hire]);
  await rejects(service(`select public.nexgigs_gig_claim_release($1, 'auto', null)`, [hire]), /Not due/);
  await db.query(`update public.nexgigs_hired_jobs set confirm_by = now() - interval '1 minute' where id = $1`, [hire]);
  await service(`select public.nexgigs_gig_claim_release($1, 'auto', null)`, [hire]);
  await service(`select public.nexgigs_gig_finish_release($1, 'tr_auto', 'auto')`, [hire]);
  assert.equal((await hireRow(hire)).confirmed_by, "auto");
});

test("cancelling before Mark done refunds in full and reopens the gig to the other applicants", async () => {
  const { hire, jobId } = await paidHire();
  await rejects(service(`select public.nexgigs_gig_claim_cancel($1, 'member', $2)`, [hire, OTHER]), /Only the hirer or the gigger/);
  const { rows: [{ c }] } = await service(`select public.nexgigs_gig_claim_cancel($1, 'member', $2) as c`, [hire, GIGGER]);
  assert.equal(c.refund_cents, 10700, "fees included");
  await service(`select public.nexgigs_gig_finish_cancel($1, 're_1', $2, 'cancelled_by_member')`, [hire, GIGGER]);
  const row = await hireRow(hire);
  assert.deepEqual([row.status, row.refund_id, row.cancelled_by], ["cancelled", "re_1", GIGGER]);
  assert.equal(await jobStatus(jobId), "open");
  assert.deepEqual(await appStatuses(jobId), ["cancelled", "pending"]);
});

test("an admin settles a problem either way, and can retry a stuck payout", async () => {
  const a = await paidHire();
  await member(GIGGER, `select public.nexgigs_gig_mark_done($1)`, [a.hire]);
  await member(POSTER, `select public.nexgigs_gig_report_problem($1, 'Not done')`, [a.hire]);
  await service(`select public.nexgigs_gig_claim_release($1, 'admin', $2)`, [a.hire, ADMIN]);
  // The Stripe call died before finishing. A retry right away is refused,
  // since the first try may still be going through; after 5 minutes it's allowed.
  await rejects(service(`select public.nexgigs_gig_claim_release($1, 'admin', $2)`, [a.hire, ADMIN]), /still going through/);
  await db.query(`update public.nexgigs_hired_jobs set claimed_at = now() - interval '6 minutes' where id = $1`, [a.hire]);
  const { rows: [{ c: retry }] } = await service(`select public.nexgigs_gig_claim_release($1, 'admin', $2) as c`, [a.hire, ADMIN]);
  assert.equal(retry.attempt, 2, "a new try gets a new Stripe key");
  assert.equal((await hireRow(a.hire)).status_before, "problem", "a retry keeps where it came from");
  await rejects(service(`select public.nexgigs_gig_claim_cancel($1, 'admin', $2)`, [a.hire, ADMIN]), /can't be refunded/);
  await service(`select public.nexgigs_gig_finish_release($1, 'tr_admin', 'admin')`, [a.hire]);
  assert.equal((await hireRow(a.hire)).status, "completed");

  const b = await paidHire();
  await member(GIGGER, `select public.nexgigs_gig_mark_done($1)`, [b.hire]);
  await member(POSTER, `select public.nexgigs_gig_report_problem($1, 'Not done')`, [b.hire]);
  await service(`select public.nexgigs_gig_claim_cancel($1, 'admin', $2)`, [b.hire, ADMIN]);
  await service(`select public.nexgigs_gig_finish_cancel($1, 're_admin', $2, 'settled_by_admin')`, [b.hire, ADMIN]);
  assert.equal((await hireRow(b.hire)).status, "cancelled");
});

test("a dispute holds the payout as a problem", async () => {
  const { hire, session } = await paidHire();
  const r = await applyEvent({ action: "dispute", pi: `pi_${session}` });
  assert.deepEqual([r.outcome, r.to_status], ["applied", "problem"]);
  assert.match((await hireRow(hire)).problem_note, /disputed/);
});

async function completedHire() {
  const { hire } = await paidHire();
  await service(`select public.nexgigs_gig_claim_release($1, 'hirer', $2)`, [hire, POSTER]);
  await service(`select public.nexgigs_gig_finish_release($1, 'tr', 'hirer')`, [hire]);
  return hire;
}
const rate = (userId, hire, score = 5, review = "Great work") => member(userId,
  `select public.nexgigs_gig_submit_rating($1, $2, $2, $2, true, $3) as r`, [hire, score, review]);

test("reviews stay hidden until both sides review, then both show and the scores update", async () => {
  const early = await paidHire();
  await rejects(rate(POSTER, early.hire), /once the job is done/);

  const hire = await completedHire();
  await rejects(rate(OTHER, hire), /Only the hirer and the gigger/);
  const { rows: [{ r: first }] } = await rate(POSTER, hire, 4);
  assert.equal(first.visible, false);
  await rejects(rate(POSTER, hire), /already reviewed/);

  assert.equal((await member(OTHER, `select id from public.nexgigs_ratings where job_id = $1`, [hire])).rows.length, 0, "hidden from everyone else");
  assert.equal((await member(POSTER, `select id from public.nexgigs_ratings where job_id = $1`, [hire])).rows.length, 1, "the writer sees their own");
  assert.equal((await member(GIGGER, `select id from public.nexgigs_ratings where job_id = $1`, [hire])).rows.length, 0,
    "the other side can't peek before writing theirs");

  const { rows: [{ r: second }] } = await rate(GIGGER, hire, 2);
  assert.equal(second.visible, true);
  assert.equal((await member(OTHER, `select id from public.nexgigs_ratings where job_id = $1`, [hire])).rows.length, 2);
  const { rows: [gigger] } = await db.query(`select * from public.nexgigs_user_ratings where user_id = $1`, [GIGGER]);
  assert.equal(gigger.total_ratings, 1);
  assert.equal(Number(gigger.average_rating), 4);
});

test("a one-sided review shows 14 days after the job was confirmed", async () => {
  const hire = await completedHire();
  await rate(GIGGER, hire, 5);
  const { rows: [{ n: none }] } = await service(`select public.nexgigs_gig_reveal_due_ratings() as n`);
  assert.equal(none, 0);
  await rate(POSTER, await completedHire(), 3); // a fresh job is still open for reviews
  await db.query(`update public.nexgigs_hired_jobs set confirmed_at = now() - interval '15 days' where id = $1`, [hire]);
  const { rows: [{ n }] } = await service(`select public.nexgigs_gig_reveal_due_ratings() as n`);
  assert.equal(n, 1);
  assert.equal((await member(OTHER, `select id from public.nexgigs_ratings where job_id = $1`, [hire])).rows.length, 1);
  const { rows: [poster] } = await db.query(`select * from public.nexgigs_user_ratings where user_id = $1`, [POSTER]);
  assert.ok(poster.total_ratings >= 1);
  // Closed once the one-sided review is public, so nobody answers it after reading it.
  await rejects(rate(POSTER, hire, 3), /close 14 days/);
});
