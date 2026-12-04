// Runs the order-ledger, fulfillment and seller-actions migrations in PGlite
// with Supabase's default grants, then checks marking orders fulfilled,
// refunds and cancellations through the same SQL functions the app calls.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test, before } = require("node:test");

const BUYER = "b0000000-0000-4000-8000-000000000001";
const SELLER = "c0000000-0000-4000-8000-000000000002";
const OTHER = "d0000000-0000-4000-8000-000000000003";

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

  create table public.nexgigs_profiles (
    id uuid primary key, first_name text, last_initial text, city text, state text
  );
  create table public.nexgigs_shop_items (
    id uuid primary key default gen_random_uuid(),
    seller_id uuid references public.nexgigs_profiles(id),
    title text not null, description text, price numeric not null, image_url text,
    listing_type text, category text, total_sold integer default 0,
    created_at timestamptz not null default now(),
    shipping_type text, shipping_price numeric, meetup_enabled boolean, session_format text,
    is_active boolean not null default true
  );
  alter table public.nexgigs_profiles enable row level security;
  alter table public.nexgigs_shop_items enable row level security;
  create policy profiles_read on public.nexgigs_profiles for select using (true);
  create policy items_read on public.nexgigs_shop_items for select using (is_active);
  grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;

  insert into public.nexgigs_profiles values
    ('${BUYER}', 'Bea', 'B', 'Milwaukee', 'WI'),
    ('${SELLER}', 'Sal', 'S', 'Oak Creek', 'WI'),
    ('${OTHER}', 'Oz', 'O', 'Milwaukee', 'WI');
`;

const MIGRATIONS = [
  "20261201000000_shop_city_search.sql",
  "20261202000000_shop_order_ledger.sql",
  "20261203000000_shop_fulfillment.sql",
];
const SELLER_ACTIONS = "20261207000000_shop_order_seller_actions.sql";
const migration = (name) => readFileSync(resolve(__dirname, "../supabase/migrations", name), "utf8");

let db;
let seq = 0;
const nextId = (prefix) => `${prefix}0000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
const newEvent = () => `evt_test_${++seq}`;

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

async function rejects(promise, pattern) {
  await assert.rejects(promise, (error) => { assert.match(String(error.message), pattern); return true; });
}

async function product(fields = {}) {
  const row = {
    id: nextId("e"), seller_id: SELLER, title: "Detail kit", price: 20, listing_type: "product",
    pickup_enabled: true, local_delivery_enabled: false, delivery_radius_miles: null, delivery_fee_cents: 0,
    shipping_enabled: false, shipping_fee_cents: 0, stock_quantity: null, ...fields,
  };
  const cols = Object.keys(row);
  await service(
    `insert into public.nexgigs_shop_items (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
    cols.map((c) => row[c]));
  return row;
}

async function apply(args) {
  const a = { event: newEvent(), type: "checkout.session.completed", action: "paid", session: null, pi: null,
    amount: null, currency: "usd", refunded: null, dispute: null, ...args };
  const { rows: [{ r }] } = await service(
    "select public.nexgigs_shop_order_apply_stripe_event($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) as r",
    [a.event, a.type, a.action, a.order, a.session, a.pi, a.amount, a.currency, a.refunded, a.dispute]);
  return r;
}

/** A paid pickup order for 2000 cents (or quantity × 2000). */
async function paidOrder({ quantity = 1, stock = null } = {}) {
  const listing = await product({ stock_quantity: stock });
  const lines = [{ item_id: listing.id, title: listing.title, listing_type: "product", tier: null, unit_price_cents: 2000, quantity }];
  const { rows: [{ r: created }] } = await service(
    "select public.nexgigs_shop_order_create($1, $2, $3, $4, $5, $6::jsonb, null) as r",
    [BUYER, SELLER, nextId("f"), "pickup", 1000, JSON.stringify(lines)]);
  const pi = `pi_${created.order_id.slice(0, 8)}${seq}`;
  const paid = await apply({ order: created.order_id, pi, amount: created.total_cents });
  assert.equal(paid.outcome, "applied");
  return { orderId: created.order_id, listing, pi, total: created.total_cents };
}

const orderRow = async (id) => (await service("select * from public.nexgigs_shop_orders where id = $1", [id])).rows[0];
const events = async (id) => (await service(
  "select event, actor from public.nexgigs_shop_order_events where order_id = $1 order by id", [id])).rows;

const markFulfilled = async (userId, orderId) =>
  (await as("authenticated", userId, "select public.nexgigs_shop_order_mark_fulfilled($1) as r", [orderId])).rows[0].r;

async function requestRefund({ orderId, amount = null, cancel = false, key = nextId("a"), actor = "seller", actorId = SELLER, reason = null }) {
  const { rows: [{ r }] } = await service(
    "select public.nexgigs_shop_order_refund_request($1, $2, $3, $4, $5, $6, $7) as r",
    [actorId, actor, orderId, key, amount, reason, cancel]);
  return r;
}

async function refundResult(refundId, status, stripeId = `re_${seq}`, failure = null) {
  const { rows: [{ r }] } = await service(
    "select public.nexgigs_shop_order_refund_result($1, $2, $3, $4) as r", [refundId, status, stripeId, failure]);
  return r;
}

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  for (const name of MIGRATIONS) await db.exec(migration(name));
  await service(
    `insert into public.nexgigs_seller_pickup_spots (seller_id, line1, city, state, postal_code)
     values ($1, '12 Hidden Ln', 'Oak Creek', 'WI', '53154')`, [SELLER]);
  await db.exec(migration(SELLER_ACTIONS));
  // Safe to run twice.
  await db.exec(migration(SELLER_ACTIONS));
});

test("the seller marks a paid order fulfilled once, and the trail records it", async () => {
  const { orderId } = await paidOrder();
  const first = await markFulfilled(SELLER, orderId);
  assert.equal(first.outcome, "applied");
  assert.equal(first.buyer_id, BUYER);

  const row = await orderRow(orderId);
  assert.equal(row.fulfillment_status, "fulfilled");
  assert.ok(row.fulfilled_at, "fulfilled_at is set");

  assert.equal((await markFulfilled(SELLER, orderId)).outcome, "unchanged");
  assert.equal((await events(orderId)).filter((e) => e.event === "fulfilled").length, 1);
});

test("only the seller can mark an order fulfilled, and only once it is paid", async () => {
  const { orderId } = await paidOrder();
  await rejects(markFulfilled(BUYER, orderId), /Order not found/);
  await rejects(markFulfilled(OTHER, orderId), /Order not found/);
  await rejects(as("anon", null, "select public.nexgigs_shop_order_mark_fulfilled($1)", [orderId]), /permission denied/);

  const listing = await product();
  const lines = [{ item_id: listing.id, title: listing.title, listing_type: "product", tier: null, unit_price_cents: 2000, quantity: 1 }];
  const { rows: [{ r: unpaid }] } = await service(
    "select public.nexgigs_shop_order_create($1, $2, $3, $4, $5, $6::jsonb, null) as r",
    [BUYER, SELLER, nextId("f"), "pickup", 1000, JSON.stringify(lines)]);
  await rejects(markFulfilled(SELLER, unpaid.order_id), /Order not found/);
});

test("disputed or flagged orders can't be fulfilled by the seller", async () => {
  const disputed = await paidOrder();
  await apply({ type: "charge.dispute.created", action: "dispute", pi: disputed.pi, dispute: "open" });
  await rejects(markFulfilled(SELLER, disputed.orderId), /disputed/);
  await rejects(requestRefund({ orderId: disputed.orderId }), /disputed/);

  const flagged = await paidOrder();
  await service("update public.nexgigs_shop_orders set needs_review = true where id = $1", [flagged.orderId]);
  await rejects(markFulfilled(SELLER, flagged.orderId), /checking this payment/);
  await rejects(requestRefund({ orderId: flagged.orderId }), /checking this payment/);
  // Support can still refund it.
  const admin = await requestRefund({ orderId: flagged.orderId, actor: "admin", actorId: OTHER });
  assert.equal(admin.outcome, "created");
});

test("partial refunds can't add up to more than the order, even while Stripe is still answering", async () => {
  const { orderId, pi, total } = await paidOrder({ quantity: 2 });
  assert.equal(total, 4000);

  const first = await requestRefund({ orderId, amount: 1500, reason: "  One scratched  " });
  assert.equal(first.outcome, "created");
  assert.equal(first.amount_cents, 1500);
  assert.equal(first.payment_intent_id, pi);

  // 1500 is still on its way, so only 2500 is left.
  await rejects(requestRefund({ orderId, amount: 2600 }), /up to \$25\.00/);
  const second = await requestRefund({ orderId, amount: 2500 });
  assert.equal(second.outcome, "created");
  await rejects(requestRefund({ orderId, amount: 1 }), /already on its way/);

  const stored = (await service("select reason from public.nexgigs_shop_order_refunds where id = $1", [first.refund_id])).rows[0];
  assert.equal(stored.reason, "One scratched", "reason is trimmed");
});

test("a retried request returns the first refund instead of making another", async () => {
  const { orderId } = await paidOrder();
  const key = nextId("a");
  const first = await requestRefund({ orderId, amount: 500, key });
  const again = await requestRefund({ orderId, amount: 900, key });
  assert.equal(again.outcome, "existing");
  assert.equal(again.refund_id, first.refund_id);
  assert.equal(again.amount_cents, 500);
  const { rows } = await service("select count(*)::int as n from public.nexgigs_shop_order_refunds where order_id = $1", [orderId]);
  assert.equal(rows[0].n, 1);
});

test("a refund Stripe declines frees its amount again", async () => {
  const { orderId } = await paidOrder();
  const first = await requestRefund({ orderId });
  assert.equal(first.amount_cents, 2000, "no amount means everything left");
  await rejects(requestRefund({ orderId, amount: 100 }), /already on its way/);

  const failed = await refundResult(first.refund_id, "failed", null, "insufficient_funds");
  assert.equal(failed.status, "failed");
  assert.equal((await refundResult(first.refund_id, "succeeded")).outcome, "unchanged", "a final result is final");

  const retry = await requestRefund({ orderId, amount: 2000 });
  assert.equal(retry.outcome, "created");
  assert.deepEqual((await events(orderId)).map((e) => e.event).slice(-3), ["refund_requested", "refund_failed", "refund_requested"]);
});

test("Stripe's refund event and our own record don't count the same money twice", async () => {
  const { orderId, pi } = await paidOrder({ quantity: 2 });
  const first = await requestRefund({ orderId, amount: 1000 });
  await refundResult(first.refund_id, "succeeded", "re_first");
  // charge.refunded reports the cumulative amount.
  await apply({ type: "charge.refunded", action: "refund", pi, refunded: 1000 });

  const row = await orderRow(orderId);
  assert.equal(row.payment_status, "partially_refunded");
  assert.equal(row.refunded_cents, 1000);

  await rejects(requestRefund({ orderId, amount: 3001 }), /up to \$30\.00/);
  assert.equal((await requestRefund({ orderId, amount: 3000 })).outcome, "created");
});

test("a fully refunded order can't be refunded or fulfilled again", async () => {
  const { orderId, pi } = await paidOrder();
  const refund = await requestRefund({ orderId });
  await refundResult(refund.refund_id, "succeeded", "re_full");
  await apply({ type: "charge.refunded", action: "refund", pi, refunded: 2000 });
  assert.equal((await orderRow(orderId)).payment_status, "refunded");

  await rejects(requestRefund({ orderId, amount: 100 }), /fully refunded/);
  await rejects(markFulfilled(SELLER, orderId), /refunded/);
});

test("cancelling refunds what is left, marks the order cancelled and puts stock back", async () => {
  const { orderId, listing } = await paidOrder({ quantity: 2, stock: 5 });
  const stockAfterSale = (await service("select stock_quantity from public.nexgigs_shop_items where id = $1", [listing.id])).rows[0];
  assert.equal(stockAfterSale.stock_quantity, 3);

  const partial = await requestRefund({ orderId, amount: 500 });
  await refundResult(partial.refund_id, "succeeded", "re_part");

  const cancel = await requestRefund({ orderId, cancel: true, amount: 1, reason: "Out of stock" });
  assert.equal(cancel.amount_cents, 3500, "a cancellation always refunds the rest");
  // The seller can't fulfill it while the cancellation is pending.
  await rejects(markFulfilled(SELLER, orderId), /cancelling this order/);

  const result = await refundResult(cancel.refund_id, "succeeded", "re_cancel");
  assert.equal(result.cancelled, true);
  const row = await orderRow(orderId);
  assert.equal(row.fulfillment_status, "cancelled");
  const stock = (await service("select stock_quantity from public.nexgigs_shop_items where id = $1", [listing.id])).rows[0];
  assert.equal(stock.stock_quantity, 5);
  const lines = (await service("select stock_taken from public.nexgigs_shop_order_lines where order_id = $1", [orderId])).rows;
  assert.deepEqual(lines.map((l) => l.stock_taken), [0]);
  assert.ok((await events(orderId)).some((e) => e.event === "cancelled" && e.actor === "seller"));
  await rejects(markFulfilled(SELLER, orderId), /cancelled/);
});

test("fulfilled orders can be refunded but not cancelled", async () => {
  const { orderId } = await paidOrder();
  await markFulfilled(SELLER, orderId);
  await rejects(requestRefund({ orderId, cancel: true }), /haven't fulfilled/);
  assert.equal((await requestRefund({ orderId, amount: 700 })).outcome, "created");
});

test("only the seller of the order can ask for a refund", async () => {
  const { orderId } = await paidOrder();
  await rejects(requestRefund({ orderId, actorId: OTHER }), /Order not found/);
  await rejects(requestRefund({ orderId, actorId: BUYER }), /Order not found/);
  await rejects(requestRefund({ orderId, actor: "buyer", actorId: BUYER }), /Unknown refund actor/);
  await rejects(requestRefund({ orderId, amount: 0 }), /above \$0/);
});

test("signed-in users can't call the refund functions or read Stripe refund ids", async () => {
  const { orderId } = await paidOrder();
  const refund = await requestRefund({ orderId, amount: 300, reason: "Late" });
  await refundResult(refund.refund_id, "succeeded", "re_secret");

  await rejects(as("authenticated", SELLER,
    "select public.nexgigs_shop_order_refund_request($1, 'seller', $2, $3, 100, null, false)", [SELLER, orderId, nextId("a")]),
    /permission denied/);
  await rejects(as("authenticated", SELLER,
    "select public.nexgigs_shop_order_refund_result($1, 'succeeded', 're_x', null)", [refund.refund_id]), /permission denied/);
  await rejects(as("authenticated", SELLER, "select stripe_refund_id from public.nexgigs_shop_order_refunds"), /permission denied/);
  await rejects(as("authenticated", SELLER,
    "insert into public.nexgigs_shop_order_refunds (order_id, requested_by, actor, idempotency_key, amount_cents) values ($1, $2, 'seller', $3, 1)",
    [orderId, SELLER, nextId("a")]), /permission denied/);

  const buyerView = await as("authenticated", BUYER,
    "select amount_cents, reason, status from public.nexgigs_shop_order_refunds where order_id = $1", [orderId]);
  assert.deepEqual(buyerView.rows, [{ amount_cents: 300, reason: "Late", status: "succeeded" }]);
  const otherView = await as("authenticated", OTHER,
    "select id from public.nexgigs_shop_order_refunds where order_id = $1", [orderId]);
  assert.equal(otherView.rows.length, 0);
});

test("a successful refund result needs a Stripe refund id", async () => {
  const { orderId } = await paidOrder();
  const refund = await requestRefund({ orderId, amount: 100 });
  await rejects(refundResult(refund.refund_id, "succeeded", null), /needs its Stripe refund id/);
  await rejects(refundResult(refund.refund_id, "pending"), /Unknown refund result/);
});
