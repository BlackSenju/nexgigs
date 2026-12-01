// Runs the real shop order ledger migration in PGlite with Supabase's default
// grants (every new table and function granted to anon and authenticated), so
// the migration's own revokes are what keep orders private.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test, before } = require("node:test");

const BUYER = "b0000000-0000-4000-8000-000000000001";
const SELLER = "c0000000-0000-4000-8000-000000000002";
const OTHER = "d0000000-0000-4000-8000-000000000003";
const ITEM = "e0000000-0000-4000-8000-000000000004";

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
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

  create table public.nexgigs_profiles (id uuid primary key, first_name text, last_initial text);
  create table public.nexgigs_shop_items (
    id uuid primary key, seller_id uuid references public.nexgigs_profiles(id), title text, is_active boolean default true
  );
  insert into public.nexgigs_profiles values
    ('${BUYER}', 'Bea', 'B'), ('${SELLER}', 'Sal', 'S'), ('${OTHER}', 'Oz', 'O');
  insert into public.nexgigs_shop_items values ('${ITEM}', '${SELLER}', 'Woodworking lesson');
`;

let db;
let keySeq = 0;
let eventSeq = 0;
const newKey = () => `f0000000-0000-4000-8000-${String(++keySeq).padStart(12, "0")}`;
const newEvent = () => `evt_test_${++eventSeq}`;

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

const line = (overrides = {}) => ({
  item_id: ITEM, title: "Woodworking lesson", listing_type: "service", tier: "basic",
  unit_price_cents: 1235, quantity: 1, ...overrides,
});

async function createOrder({ key = newKey(), buyer = BUYER, seller = SELLER, feeBps = 750, lines = [line()] } = {}) {
  const { rows: [{ r }] } = await service(
    "select public.nexgigs_shop_order_create($1, $2, $3, 'service', $4, $5::jsonb) as r",
    [buyer, seller, key, feeBps, JSON.stringify(lines)]);
  return r;
}

async function apply(args) {
  const a = {
    event: newEvent(), type: "checkout.session.completed", action: "paid", order: null, session: null,
    pi: null, amount: null, currency: null, refunded: null, dispute: null, ...args,
  };
  const { rows: [{ r }] } = await service(
    "select public.nexgigs_shop_order_apply_stripe_event($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) as r",
    [a.event, a.type, a.action, a.order, a.session, a.pi, a.amount, a.currency, a.refunded, a.dispute]);
  return r;
}

async function order(id) {
  return (await service("select * from public.nexgigs_shop_orders where id = $1", [id])).rows[0];
}

async function events(id) {
  return (await service("select event, actor, from_status, to_status, stripe_event_id, detail from public.nexgigs_shop_order_events where order_id = $1 order by id", [id])).rows;
}

/** A started checkout: order + attached session, as the route leaves it. */
async function startedOrder(options) {
  const created = await createOrder(options);
  const session = `cs_test_${created.order_id.slice(0, 8)}`;
  await service("select public.nexgigs_shop_order_attach_checkout($1, $2)", [created.order_id, session]);
  return { id: created.order_id, session, total: created.total_cents };
}

async function paidOrder() {
  const o = await startedOrder();
  const pi = `pi_${o.id.slice(0, 8)}`;
  const result = await apply({ order: o.id, session: o.session, pi, amount: o.total, currency: "usd" });
  assert.equal(result.outcome, "applied");
  return { ...o, pi };
}

async function rejects(promise, pattern) {
  await assert.rejects(promise, (error) => { assert.match(String(error.message), pattern); return true; });
}

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  await db.exec(readFileSync(resolve(__dirname, "../supabase/migrations/20261202000000_shop_order_ledger.sql"), "utf8"));
});

test("creating an order stores the line snapshot and computes totals and fee in cents", async () => {
  const created = await createOrder();
  assert.equal(created.created, true);
  assert.equal(created.matches, true);
  assert.equal(created.payment_status, "awaiting_payment");
  assert.equal(created.total_cents, 1235);
  assert.equal(created.platform_fee_cents, 93, "7.5% of $12.35 is 92.625 cents, rounded half up");
  assert.deepEqual(created.lines, [{ title: "Woodworking lesson", tier: "basic", unit_price_cents: 1235, quantity: 1 }]);

  const row = await order(created.order_id);
  assert.equal(row.subtotal_cents, 1235);
  assert.equal(row.fee_bps, 750);
  assert.equal(row.currency, "usd");
  assert.equal(row.paid_at, null);
  assert.deepEqual((await events(created.order_id)).map((e) => [e.event, e.actor, e.to_status]),
    [["created", "buyer", "awaiting_payment"]]);

  for (const [bps, cents, fee] of [[1000, 1000, 100], [1000, 1005, 101], [1000, 1004, 100], [0, 500, 0], [10000, 500, 500]]) {
    const r = await createOrder({ feeBps: bps, lines: [line({ unit_price_cents: cents })] });
    assert.equal(r.platform_fee_cents, fee, `${bps} bps of ${cents}`);
  }
});

test("a repeated request key returns the same order, and only for the same purchase", async () => {
  const key = newKey();
  const first = await createOrder({ key });
  const again = await createOrder({ key });
  assert.equal(again.order_id, first.order_id);
  assert.equal(again.created, false);
  assert.equal(again.matches, true);

  const otherTier = await createOrder({ key, lines: [line({ tier: "premium", unit_price_cents: 5000 })] });
  assert.equal(otherTier.order_id, first.order_id);
  assert.equal(otherTier.matches, false, "a reused key for a different package is refused by the route");

  const otherBuyer = await createOrder({ key, buyer: OTHER });
  assert.notEqual(otherBuyer.order_id, first.order_id, "keys are scoped to the buyer");
  assert.equal((await service("select count(*)::int n from public.nexgigs_shop_order_lines where order_id = $1", [first.order_id])).rows[0].n, 1);
});

test("orders refuse self-purchase, several lines and impossible money", async () => {
  await rejects(createOrder({ seller: BUYER }), /nexgigs_shop_orders_not_own/);
  await rejects(createOrder({ lines: [line(), line()] }), /exactly one line/);
  await rejects(createOrder({ lines: [] }), /exactly one line/);
  await rejects(createOrder({ lines: [line({ unit_price_cents: 0 })] }), /check/);
  await rejects(createOrder({ lines: [line({ quantity: 100 })] }), /check/);
  await rejects(createOrder({ lines: [line({ unit_price_cents: 99999999, quantity: 2 })] }), /check|out of range/);
  await rejects(createOrder({ feeBps: 10001 }), /check/);
  await rejects(createOrder({ lines: [line({ tier: "gold" })] }), /check/);
});

test("browsers can't write orders or call the ledger functions", async () => {
  const created = await createOrder();
  for (const [role, user] of [["anon", null], ["authenticated", BUYER]]) {
    await rejects(as(role, user, "select public.nexgigs_shop_order_create($1, $2, $3, 'service', 0, $4::jsonb)",
      [BUYER, SELLER, newKey(), JSON.stringify([line()])]), /permission denied/);
    await rejects(as(role, user, "select public.nexgigs_shop_order_apply_stripe_event('evt_x', 'x', 'paid', $1)", [created.order_id]),
      /permission denied/);
    await rejects(as(role, user, "select public.nexgigs_shop_order_attach_checkout($1, 'cs_x')", [created.order_id]), /permission denied/);
    await rejects(as(role, user, "select public.nexgigs_shop_order_cancel_unstarted($1, 'x')", [created.order_id]), /permission denied/);
    await rejects(as(role, user, "update public.nexgigs_shop_orders set payment_status = 'paid'"), /permission denied/);
    await rejects(as(role, user, `insert into public.nexgigs_shop_orders (buyer_id, seller_id, idempotency_key, fulfillment_method,
      subtotal_cents, total_cents, fee_bps, platform_fee_cents) values ($1, $2, $3, 'service', 1, 1, 0, 0)`, [BUYER, SELLER, newKey()]),
      /permission denied/);
    await rejects(as(role, user, "select * from public.nexgigs_shop_order_events"), /permission denied/);
    await rejects(as(role, user, "select * from public.nexgigs_shop_stripe_events"), /permission denied/);
  }
  await rejects(as("anon", null, "select * from public.nexgigs_shop_orders"), /permission denied/);
});

test("buyers see their own orders; sellers see an order only once it is paid", async () => {
  const pending = await startedOrder();
  const paid = await paidOrder();
  const visible = async (user) => (await as("authenticated", user,
    "select id from public.nexgigs_shop_orders where id = any($1::uuid[])", [[pending.id, paid.id]])).rows.map((r) => r.id).sort();
  const visibleLines = async (user) => (await as("authenticated", user,
    "select order_id from public.nexgigs_shop_order_lines where order_id = any($1::uuid[])", [[pending.id, paid.id]])).rows.map((r) => r.order_id).sort();

  assert.deepEqual(await visible(BUYER), [pending.id, paid.id].sort());
  assert.deepEqual(await visible(SELLER), [paid.id]);
  assert.deepEqual(await visible(OTHER), []);
  assert.deepEqual(await visibleLines(BUYER), [pending.id, paid.id].sort());
  assert.deepEqual(await visibleLines(SELLER), [paid.id]);
  assert.deepEqual(await visibleLines(OTHER), []);
});

test("a checkout session attaches once, and only unstarted orders can be cancelled", async () => {
  const created = await createOrder();
  const attach = async (session) => (await service(
    "select public.nexgigs_shop_order_attach_checkout($1, $2) as ok", [created.order_id, session])).rows[0].ok;
  assert.equal(await attach("cs_test_one"), true);
  assert.equal(await attach("cs_test_one"), true, "the same session again is fine");
  assert.equal(await attach("cs_test_two"), false, "a second session is refused");
  assert.equal((await order(created.order_id)).stripe_checkout_session_id, "cs_test_one");

  const cancel = async (id) => (await service("select public.nexgigs_shop_order_cancel_unstarted($1, 'stripe_session_failed') as ok", [id])).rows[0].ok;
  assert.equal(await cancel(created.order_id), false, "a started checkout waits for Stripe's own expiry");
  const unstarted = await createOrder();
  assert.equal(await cancel(unstarted.order_id), true);
  assert.equal((await order(unstarted.order_id)).payment_status, "cancelled");
  assert.equal(await cancel(unstarted.order_id), false);
  const lateAttach = await service("select public.nexgigs_shop_order_attach_checkout($1, 'cs_test_late') as ok", [unstarted.order_id]);
  assert.equal(lateAttach.rows[0].ok, false, "a closed order never gets a payable session");
  assert.equal((await order(unstarted.order_id)).stripe_checkout_session_id, null);
});

test("an order fixes its checkout expiry when it is made, so Stripe calls repeat exactly", async () => {
  const key = newKey();
  const first = await createOrder({ key });
  const minutes = (Date.parse(first.checkout_expires_at) - Date.now()) / 60000;
  assert.ok(minutes > 59 && minutes <= 60, `expires in ${minutes} minutes`);
  assert.equal((await createOrder({ key })).checkout_expires_at, first.checkout_expires_at);
});

test("buyers can't read Stripe references or the request key", async () => {
  const o = await paidOrder();
  for (const column of ["stripe_payment_intent_id", "stripe_checkout_session_id", "idempotency_key", "*"]) {
    for (const user of [BUYER, SELLER]) {
      await rejects(as("authenticated", user, `select ${column} from public.nexgigs_shop_orders where id = $1`, [o.id]), /permission denied/);
    }
  }
  const { rows: [row] } = await as("authenticated", BUYER,
    "select payment_status, total_cents, needs_review, checkout_expires_at from public.nexgigs_shop_orders where id = $1", [o.id]);
  assert.equal(row.payment_status, "paid");
});

test("a matching payment marks the order paid once, and duplicate events are skipped", async () => {
  const o = await startedOrder();
  const event = newEvent();
  const paid = { event, order: o.id, session: o.session, pi: "pi_once", amount: o.total, currency: "usd" };
  const first = await apply(paid);
  assert.deepEqual(first, {
    outcome: "applied", order_id: o.id, buyer_id: BUYER, seller_id: SELLER, from_status: "awaiting_payment", to_status: "paid",
  });
  assert.deepEqual(await apply(paid), { outcome: "duplicate" });
  assert.equal((await apply({ ...paid, event: newEvent(), type: "checkout.session.async_payment_succeeded" })).outcome, "ignored");

  const row = await order(o.id);
  assert.equal(row.payment_status, "paid");
  assert.equal(row.stripe_payment_intent_id, "pi_once");
  assert.ok(row.paid_at);
  const trail = await events(o.id);
  assert.deepEqual(trail.filter((e) => e.event === "paid").map((e) => [e.actor, e.stripe_event_id, e.detail.after_close]),
    [["stripe", event, false]]);
  assert.equal((await service("select count(*)::int n from public.nexgigs_shop_stripe_events where order_id = $1", [o.id])).rows[0].n, 2);
});

test("a payment that doesn't match the order is recorded for review, not marked paid", async () => {
  const o = await startedOrder();
  for (const [change, event] of [
    [{ amount: o.total - 1 }, "stripe_amount_mismatch"],
    [{ currency: "cad" }, "stripe_amount_mismatch"],
    [{ session: "cs_test_someone_else" }, "stripe_session_mismatch"],
  ]) {
    const result = await apply({ order: o.id, session: o.session, pi: "pi_mismatch", amount: o.total, currency: "usd", ...change });
    assert.equal(result.outcome, "mismatch");
    assert.equal((await events(o.id)).at(-1).event, event);
  }
  const row = await order(o.id);
  assert.equal(row.payment_status, "awaiting_payment");
  assert.equal(row.paid_at, null);
  assert.equal(row.needs_review, true, "flagged so it stops looking like it's waiting");

  // Later refund or dispute events are kept for the reviewer, not retried for days.
  const refund = await apply({ action: "refund", type: "charge.refunded", order: o.id, pi: "pi_mismatch", refunded: 100 });
  assert.equal(refund.outcome, "mismatch");
  assert.equal((await events(o.id)).at(-1).event, "stripe_event_during_review");
  assert.equal((await order(o.id)).refunded_cents, 0);
});

test("expiry and failure only close unpaid orders, and a late payment still counts", async () => {
  const expiring = await startedOrder();
  assert.equal((await apply({ action: "expired", type: "checkout.session.expired", order: expiring.id, session: expiring.session })).to_status, "expired");
  const late = await apply({ order: expiring.id, session: expiring.session, pi: "pi_late", amount: expiring.total, currency: "usd" });
  assert.equal(late.outcome, "applied");
  assert.equal(late.from_status, "expired");
  assert.equal(late.to_status, "paid");
  assert.equal((await events(expiring.id)).at(-1).detail.after_close, true);

  const paid = await paidOrder();
  for (const action of ["expired", "payment_failed"]) {
    assert.equal((await apply({ action, order: paid.id, session: paid.session })).outcome, "ignored");
  }
  assert.equal((await order(paid.id)).payment_status, "paid");

  const failing = await startedOrder();
  assert.equal((await apply({ action: "payment_failed", order: failing.id, session: failing.session })).to_status, "failed");
});

test("refunds follow the payment, only ever increase, and never exceed the total", async () => {
  const unpaid = await startedOrder();
  const early = { action: "refund", type: "charge.refunded", order: unpaid.id, pi: "pi_early", refunded: 100 };
  assert.equal((await apply(early)).outcome, "retry", "a refund before the payment is resent later");
  assert.equal((await service("select count(*)::int n from public.nexgigs_shop_stripe_events where order_id = $1", [unpaid.id])).rows[0].n, 0,
    "a retried event isn't recorded, so Stripe's resend is processed");

  const o = await paidOrder();
  const refund = (refunded, extra) => apply({ action: "refund", type: "charge.refunded", pi: o.pi, refunded, ...extra });
  assert.equal((await refund(500)).to_status, "partially_refunded");
  assert.equal((await order(o.id)).refunded_cents, 500);
  assert.equal((await refund(300)).outcome, "ignored", "an older, smaller cumulative refund is ignored");
  assert.equal((await refund(o.total + 50)).to_status, "refunded");
  assert.equal((await order(o.id)).refunded_cents, o.total);
  assert.equal((await refund(500, { order: o.id, pi: "pi_other" })).outcome, "mismatch");
  assert.equal((await apply({ action: "refund", pi: "pi_never_seen", refunded: 100 })).outcome, "unknown_order");
});

test("disputes open and close, and a late 'created' event can't reopen one", async () => {
  const o = await paidOrder();
  const dispute = (status) => apply({ action: "dispute", type: "charge.dispute.x", pi: o.pi, dispute: status });
  assert.equal((await dispute("open")).outcome, "applied");
  assert.equal((await dispute("open")).outcome, "ignored");
  assert.equal((await dispute("won")).outcome, "applied");
  assert.equal((await dispute("open")).outcome, "ignored");
  const row = await order(o.id);
  assert.equal(row.dispute_status, "won");
  assert.equal(row.payment_status, "paid");
  assert.deepEqual((await events(o.id)).filter((e) => e.event.startsWith("dispute")).map((e) => e.event), ["dispute_open", "dispute_won"]);
  await rejects(dispute("pending"), /Unknown dispute status/);
});

test("the order audit trail is append-only", async () => {
  const o = await paidOrder();
  await rejects(db.query("update public.nexgigs_shop_order_events set event = 'x' where order_id = $1", [o.id]), /append-only/);
  await rejects(db.query("delete from public.nexgigs_shop_order_events where order_id = $1", [o.id]), /append-only/);
  await rejects(apply({ action: "teleport", order: o.id }), /Unknown shop payment action/);
});

test("the migration refuses to run against tables it doesn't recognise", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const bare = new PGlite();
  await bare.exec("create role anon nologin; create role authenticated nologin; create role service_role nologin; create table public.nexgigs_profiles (id uuid primary key);");
  await rejects(bare.exec(readFileSync(resolve(__dirname, "../supabase/migrations/20261202000000_shop_order_ledger.sql"), "utf8")),
    /Shop orders need these columns: nexgigs_shop_items.id, nexgigs_shop_items.seller_id/);
});

test("an older, empty nexgigs_shop_orders is kept aside and contact exchanges follow the ledger", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const legacyDb = new PGlite();
  const LEGACY = `
    create table public.nexgigs_shop_orders (
      id uuid primary key default gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
      amount numeric not null, status text default 'pending', created_at timestamptz default now()
    );
    alter table public.nexgigs_shop_orders enable row level security;
    grant all on public.nexgigs_shop_orders to anon, authenticated;
    create table public.nexgigs_contact_exchanges (
      id uuid primary key default gen_random_uuid(), requester_id uuid,
      order_id uuid references public.nexgigs_shop_orders(id) on delete set null
    );
  `;
  await legacyDb.exec(SETUP + LEGACY);
  const MIGRATION = readFileSync(resolve(__dirname, "../supabase/migrations/20261202000000_shop_order_ledger.sql"), "utf8");

  await legacyDb.exec("insert into public.nexgigs_contact_exchanges (requester_id, order_id) values (gen_random_uuid(), null)");
  await legacyDb.exec(MIGRATION);

  const { rows: tables } = await legacyDb.query(
    "select to_regclass('public.nexgigs_shop_orders_legacy') is not null as kept, " +
    "exists (select 1 from information_schema.columns where table_name = 'nexgigs_shop_orders' and column_name = 'idempotency_key') as ledger");
  assert.deepEqual(tables[0], { kept: true, ledger: true });
  const { rows: [fk] } = await legacyDb.query(
    "select confrelid::regclass::text as target from pg_constraint where conname = 'nexgigs_contact_exchanges_order_id_fkey'");
  assert.equal(fk.target, "nexgigs_shop_orders");
  const { rows: [grants] } = await legacyDb.query(
    "select count(*)::int as n from information_schema.role_table_grants where table_name = 'nexgigs_shop_orders_legacy' and grantee in ('anon', 'authenticated')");
  assert.equal(grants.n, 0, "the old table is closed to browsers");

  const withRows = new PGlite();
  await withRows.exec(SETUP + LEGACY + "insert into public.nexgigs_shop_orders (amount) values (5);");
  await rejects(withRows.exec(MIGRATION), /old nexgigs_shop_orders has rows/);

  const linked = new PGlite();
  await linked.exec(SETUP + LEGACY.replace("references public.nexgigs_shop_orders(id) on delete set null", "") +
    "insert into public.nexgigs_contact_exchanges (order_id) values (gen_random_uuid());");
  await rejects(linked.exec(MIGRATION), /Contact exchanges link to old shop orders/);
});
