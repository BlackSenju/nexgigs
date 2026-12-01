// Runs the order migrations plus 1C-3b in PGlite with Supabase's default
// grants and the live messaging tables, then checks starting chats, unread
// counts, who may post where, order reviews, and refunds Stripe turns down
// after accepting them.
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

  -- As they are on prod and staging today.
  create table public.nexgigs_conversations (
    id uuid primary key default gen_random_uuid(),
    participant_1_id uuid references public.nexgigs_profiles(id),
    participant_2_id uuid references public.nexgigs_profiles(id),
    job_id uuid,
    last_message_preview text,
    last_message_at timestamptz default now(),
    participant_1_unread integer default 0,
    participant_2_unread integer default 0,
    created_at timestamptz default now(),
    unique (participant_1_id, participant_2_id)
  );
  create table public.nexgigs_messages (
    id uuid primary key default gen_random_uuid(),
    conversation_id uuid references public.nexgigs_conversations(id),
    sender_id uuid references public.nexgigs_profiles(id),
    content text not null,
    is_read boolean default false,
    is_hire_proposal boolean default false,
    proposal_job_details jsonb,
    created_at timestamptz default now()
  );
  alter table public.nexgigs_conversations enable row level security;
  alter table public.nexgigs_messages enable row level security;
  create policy "Participants view conversations" on public.nexgigs_conversations for select
    using (auth.uid() = participant_1_id or auth.uid() = participant_2_id);
  create policy "Participants view messages" on public.nexgigs_messages for select
    using (exists (select 1 from public.nexgigs_conversations c where c.id = conversation_id
      and (auth.uid() = c.participant_1_id or auth.uid() = c.participant_2_id)));
  create policy "Users send messages" on public.nexgigs_messages for insert
    with check (auth.uid() = sender_id);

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
const MESSAGES_REVIEWS = "20261208000000_shop_order_messages_reviews.sql";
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
const user = (userId, sql, params) => as("authenticated", userId, sql, params);
const one = async (userId, sql, params) => (await user(userId, sql, params)).rows[0]?.r;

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

async function createOrder(listing) {
  const lines = [{ item_id: listing.id, title: listing.title, listing_type: "product", tier: null, unit_price_cents: 2000, quantity: 1 }];
  const { rows: [{ r }] } = await service(
    "select public.nexgigs_shop_order_create($1, $2, $3, $4, $5, $6::jsonb, null) as r",
    [BUYER, SELLER, nextId("f"), "pickup", 1000, JSON.stringify(lines)]);
  return r;
}

/** A paid pickup order for 2000 cents, optionally for a given listing. */
async function paidOrder(listing) {
  const item = listing ?? await product();
  const created = await createOrder(item);
  const pi = `pi_${created.order_id.slice(0, 8)}${seq}`;
  assert.equal((await apply({ order: created.order_id, pi, amount: created.total_cents })).outcome, "applied");
  return { orderId: created.order_id, listing: item, pi };
}

async function fulfilledOrder(listing) {
  const order = await paidOrder(listing);
  const r = await one(SELLER, "select public.nexgigs_shop_order_mark_fulfilled($1) as r", [order.orderId]);
  assert.equal(r.outcome, "applied");
  return order;
}

const orderRow = async (id) => (await service("select * from public.nexgigs_shop_orders where id = $1", [id])).rows[0];
const events = async (id) => (await service(
  "select event, actor from public.nexgigs_shop_order_events where order_id = $1 order by id", [id])).rows;
const convo = async (id) => (await service("select * from public.nexgigs_conversations where id = $1", [id])).rows[0];

const openWith = (me, other) => one(me, "select public.nexgigs_open_conversation($1) as r", [other]);
const send = (me, conversationId, content) => user(me,
  "insert into public.nexgigs_messages (conversation_id, sender_id, content) values ($1, $2, $3)",
  [conversationId, me, content]);
const review = (me, orderId, rating, comment = null) =>
  one(me, "select public.nexgigs_shop_order_review_submit($1, $2, $3) as r", [orderId, rating, comment]);
const reviews = (args) => as("anon", null,
  "select public.nexgigs_shop_reviews(p_seller_id => $1, p_item_id => $2, p_limit => $3) as r",
  [args.seller ?? null, args.item ?? null, args.limit ?? 5]).then((res) => res.rows[0].r);

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  for (const name of MIGRATIONS) await db.exec(migration(name));
  await service(
    `insert into public.nexgigs_seller_pickup_spots (seller_id, line1, city, state, postal_code)
     values ($1, '12 Hidden Ln', 'Oak Creek', 'WI', '53154')`, [SELLER]);
  await db.exec(migration(SELLER_ACTIONS));
  await db.exec(migration(MESSAGES_REVIEWS));
  // Safe to run twice.
  await db.exec(migration(MESSAGES_REVIEWS));
});

// ── Messaging ──────────────────────────────────────────────────────────

test("starting a chat finds the one conversation between two people, whoever starts it", async () => {
  const first = await openWith(OTHER, SELLER);
  assert.ok(first);
  assert.equal(await openWith(OTHER, SELLER), first);
  assert.equal(await openWith(SELLER, OTHER), first, "the other person gets the same conversation");
  const { rows } = await service(
    "select count(*)::int as n from public.nexgigs_conversations where $1 in (participant_1_id, participant_2_id) and $2 in (participant_1_id, participant_2_id)",
    [OTHER, SELLER]);
  assert.equal(rows[0].n, 1);

  // A conversation made the old way, in the other order, is reused too.
  await service("insert into public.nexgigs_conversations (participant_1_id, participant_2_id) values ($1, $2)", [BUYER, OTHER]);
  const old = (await service("select id from public.nexgigs_conversations where participant_1_id = $1 and participant_2_id = $2", [BUYER, OTHER])).rows[0].id;
  assert.equal(await openWith(OTHER, BUYER), old);
});

test("you can't start a chat with yourself, with nobody, or signed out", async () => {
  await rejects(openWith(BUYER, BUYER), /message yourself/);
  await rejects(openWith(BUYER, nextId("9")), /wasn't found/);
  await rejects(as("anon", null, "select public.nexgigs_open_conversation($1)", [SELLER]), /permission denied/);
  await rejects(user(BUYER, "select public.nexgigs_conversation_between($1, $2)", [BUYER, OTHER]), /permission denied/);
});

test("only people in a conversation can post in it", async () => {
  const id = await openWith(OTHER, SELLER);
  await send(OTHER, id, "Hi, is this still for sale?");
  await rejects(send(BUYER, id, "Sneaking in"), /row-level security/);
  // Pretending to be someone else was already refused; still is.
  await rejects(user(BUYER, "insert into public.nexgigs_messages (conversation_id, sender_id, content) values ($1, $2, 'x')",
    [id, OTHER]), /row-level security/);
  await rejects(send(OTHER, id, "   "), /1 to 5,000 characters/);
  await rejects(send(OTHER, id, "x".repeat(5001)), /1 to 5,000 characters/);
});

test("senders can't backdate messages or mark them read, and old long messages can still be marked read", async () => {
  const id = await openWith(OTHER, BUYER);
  await user(OTHER, "insert into public.nexgigs_messages (conversation_id, sender_id, content, created_at, is_read) values ($1, $2, 'Hi', '2099-01-01', true)", [id, OTHER]);
  const { rows } = await service("select created_at, is_read from public.nexgigs_messages where conversation_id = $1", [id]);
  assert.ok(new Date(rows[0].created_at).getFullYear() < 2099);
  assert.equal(rows[0].is_read, false);
  assert.ok(new Date((await convo(id)).last_message_at).getFullYear() < 2099);

  // A message from before these rules, longer than they allow.
  await service("insert into public.nexgigs_messages (conversation_id, sender_id, content) values ($1, $2, 'ok')", [id, OTHER]);
  await db.exec(`update public.nexgigs_messages set content = repeat('y', 6000) where content = 'ok'`);
  await user(BUYER, "select public.nexgigs_mark_conversation_read($1)", [id]);
  const unread = await service("select count(*)::int as n from public.nexgigs_messages where conversation_id = $1 and not is_read", [id]);
  assert.equal(unread.rows[0].n, 0);
});

test("every old insert policy goes, whatever it was called", async () => {
  const { rows } = await service("select policyname from pg_policies where tablename = 'nexgigs_messages' and cmd = 'INSERT'");
  assert.deepEqual(rows.map((r) => r.policyname), ["Users send messages"]);
});

test("new messages update the preview and the other person's unread count; reading clears it", async () => {
  const id = await openWith(BUYER, SELLER);
  await service("update public.nexgigs_conversations set participant_1_unread = 0, participant_2_unread = 0 where id = $1", [id]);
  const row = await convo(id);
  const sellerSlot = row.participant_1_id === SELLER ? "participant_1_unread" : "participant_2_unread";
  const buyerSlot = sellerSlot === "participant_1_unread" ? "participant_2_unread" : "participant_1_unread";

  await send(BUYER, id, "First");
  await send(BUYER, id, "Second message, which is a bit longer than the first one");
  let after = await convo(id);
  assert.equal(after[sellerSlot], 2);
  assert.equal(after[buyerSlot], 0);
  assert.equal(after.last_message_preview, "Second message, which is a bit longer than the first one");

  await send(SELLER, id, "x".repeat(150));
  after = await convo(id);
  assert.equal(after[buyerSlot], 1);
  assert.equal(after.last_message_preview.length, 100);

  await user(SELLER, "select public.nexgigs_mark_conversation_read($1)", [id]);
  after = await convo(id);
  assert.equal(after[sellerSlot], 0);
  assert.equal(after[buyerSlot], 1, "reading clears only your own count");
  const { rows } = await service(
    "select bool_and(is_read) as read from public.nexgigs_messages where conversation_id = $1 and sender_id = $2", [id, BUYER]);
  assert.equal(rows[0].read, true);

  // Someone outside it changes nothing.
  await user(OTHER, "select public.nexgigs_mark_conversation_read($1)", [id]);
  assert.equal((await convo(id))[buyerSlot], 1);
});

test("the buyer and seller of a paid order can open their chat; nobody else", async () => {
  const { orderId } = await paidOrder();
  const asBuyer = await one(BUYER, "select public.nexgigs_shop_order_conversation($1) as r", [orderId]);
  const asSeller = await one(SELLER, "select public.nexgigs_shop_order_conversation($1) as r", [orderId]);
  assert.equal(asBuyer.role, "buyer");
  assert.equal(asSeller.role, "seller");
  assert.equal(asBuyer.conversation_id, asSeller.conversation_id);
  assert.equal(asBuyer.conversation_id, await openWith(BUYER, SELLER), "same chat as messaging from the profile");

  await rejects(one(OTHER, "select public.nexgigs_shop_order_conversation($1) as r", [orderId]), /Order not found/);
  const unpaid = await createOrder(await product());
  await rejects(one(SELLER, "select public.nexgigs_shop_order_conversation($1) as r", [unpaid.order_id]), /Order not found/);
});

// ── Reviews ────────────────────────────────────────────────────────────

test("the buyer reviews a fulfilled order once, and can change it", async () => {
  const { orderId } = await fulfilledOrder();
  const created = await review(BUYER, orderId, 4, "  Fast pickup, great kit.  ");
  assert.equal(created.outcome, "created");
  assert.equal(created.seller_id, SELLER);

  const updated = await review(BUYER, orderId, 5, "");
  assert.equal(updated.outcome, "updated");
  const { rows } = await service("select rating, comment from public.nexgigs_shop_order_reviews where order_id = $1", [orderId]);
  assert.deepEqual(rows, [{ rating: 5, comment: null }]);
  assert.deepEqual((await events(orderId)).filter((e) => e.event.startsWith("review")).map((e) => e.event), ["reviewed", "review_updated"]);
});

test("reviews need a fulfilled order, the buyer, 1 to 5 stars, and the 90-day window", async () => {
  const paid = await paidOrder();
  await rejects(review(BUYER, paid.orderId, 5), /once the seller marks it fulfilled/);

  const { orderId } = await fulfilledOrder();
  await rejects(review(SELLER, orderId, 5), /Order not found/);
  await rejects(review(OTHER, orderId, 5), /Order not found/);
  await rejects(review(BUYER, orderId, 0), /1 to 5 stars/);
  await rejects(review(BUYER, orderId, 6), /1 to 5 stars/);
  await rejects(review(BUYER, orderId, 3, "x".repeat(1001)), /under 1,000/);
  await rejects(as("anon", null, "select public.nexgigs_shop_order_review_submit($1, 5, null)", [orderId]), /permission denied/);

  await service("update public.nexgigs_shop_orders set fulfilled_at = now() - interval '91 days' where id = $1", [orderId]);
  await rejects(review(BUYER, orderId, 5), /close 90 days/);

  const disputed = await fulfilledOrder();
  await apply({ type: "charge.dispute.created", action: "dispute", pi: disputed.pi, dispute: "open" });
  await rejects(review(BUYER, disputed.orderId, 1), /refunded or disputed/);
  const refunded = await fulfilledOrder();
  await apply({ type: "charge.refunded", action: "refund", pi: refunded.pi, refunded: 3000 });
  await rejects(review(BUYER, refunded.orderId, 1), /refunded or disputed/);
});

test("nobody writes reviews around the function", async () => {
  const { orderId } = await fulfilledOrder();
  await rejects(user(BUYER,
    "insert into public.nexgigs_shop_order_reviews (order_id, buyer_id, seller_id, rating) values ($1, $2, $3, 5)",
    [orderId, BUYER, SELLER]), /permission denied/);
  await review(BUYER, orderId, 2);
  await rejects(user(BUYER, "update public.nexgigs_shop_order_reviews set rating = 5 where order_id = $1", [orderId]), /permission denied/);
  await rejects(user(SELLER, "delete from public.nexgigs_shop_order_reviews where order_id = $1", [orderId]), /permission denied/);
  // Outsiders can't read rows (and order IDs) directly.
  assert.equal((await user(OTHER, "select * from public.nexgigs_shop_order_reviews where order_id = $1", [orderId])).rows.length, 0);
  assert.equal((await user(SELLER, "select rating from public.nexgigs_shop_order_reviews where order_id = $1", [orderId])).rows[0].rating, 2);
});

test("public review summaries count, average and show first names only", async () => {
  const listing = await product({ title: "Ceramic coat" });
  const a = await fulfilledOrder(listing);
  const b = await fulfilledOrder(listing);
  await fulfilledOrder(listing); // fulfilled but not reviewed
  await review(BUYER, a.orderId, 5, "Spotless");
  await review(BUYER, b.orderId, 4);

  const forItem = await reviews({ item: listing.id });
  assert.equal(forItem.count, 2);
  assert.equal(Number(forItem.average), 4.5);
  assert.equal(forItem.reviews.length, 2);
  assert.deepEqual(Object.keys(forItem.reviews[0]).sort(), ["comment", "created_at", "first_name", "last_initial", "rating"]);
  assert.equal(forItem.reviews.find((r) => r.comment === "Spotless").first_name, "Bea");

  const forSeller = await reviews({ seller: SELLER, limit: 1 });
  assert.ok(forSeller.count >= 2);
  assert.equal(forSeller.reviews.length, 1);

  const none = await reviews({ item: (await product()).id });
  assert.deepEqual(none, { count: 0, average: null, reviews: [] });
  await rejects(reviews({}), /one seller or one listing/);
  await rejects(reviews({ seller: SELLER, item: listing.id }), /one seller or one listing/);
});

// ── Refunds Stripe turns down later ────────────────────────────────────

async function acceptedRefund(orderId, { cancel = false } = {}) {
  const { rows: [{ r: request }] } = await service(
    "select public.nexgigs_shop_order_refund_request($1, 'seller', $2, $3, $4, null, $5) as r",
    [SELLER, orderId, nextId("a"), cancel ? null : 500, cancel]);
  const stripeId = `re_${seq}`;
  const { rows: [{ r: result }] } = await service(
    "select public.nexgigs_shop_order_refund_result($1, 'succeeded', $2, null) as r", [request.refund_id, stripeId]);
  assert.equal(result.outcome, "applied");
  return { refundId: request.refund_id, stripeId };
}
const refundFailed = async (refundId, stripeId, reason = "expired_or_canceled_card") =>
  (await service("select public.nexgigs_shop_order_refund_failed($1, $2, $3) as r", [refundId, stripeId, reason])).rows[0].r;

test("a refund Stripe accepted and then failed is marked failed and the order flagged, once", async () => {
  const { orderId } = await paidOrder();
  const { refundId, stripeId } = await acceptedRefund(orderId);

  const first = await refundFailed(refundId, stripeId);
  assert.equal(first.outcome, "applied");
  assert.equal(first.amount_cents, 500);
  assert.equal(first.seller_id, SELLER);
  const { rows } = await service("select status, failure_reason from public.nexgigs_shop_order_refunds where id = $1", [refundId]);
  assert.deepEqual(rows[0], { status: "failed", failure_reason: "expired_or_canceled_card" });
  assert.equal((await orderRow(orderId)).needs_review, true);

  assert.equal((await refundFailed(refundId, stripeId)).outcome, "unchanged");
  // Stripe hadn't reported the refund in its total yet, so the total stays.
  assert.equal((await orderRow(orderId)).refunded_cents, 0);
  assert.equal((await events(orderId)).filter((e) => e.event === "refund_failed").length, 1);

  // While flagged, the seller can't refund or fulfil it; support can.
  await rejects(service("select public.nexgigs_shop_order_refund_request($1, 'seller', $2, $3, 100, null, false)",
    [SELLER, orderId, nextId("a")]), /checking this payment/);
});

test("a bounced refund comes off the refunded total once Stripe had counted it, so support can refund again", async () => {
  const { orderId, pi } = await paidOrder();
  const { refundId, stripeId } = await acceptedRefund(orderId);
  await apply({ type: "charge.refunded", action: "refund", pi, refunded: 500 });
  let row = await orderRow(orderId);
  assert.equal(row.refunded_cents, 500);
  assert.equal(row.payment_status, "partially_refunded");

  assert.equal((await refundFailed(refundId, stripeId)).outcome, "applied");
  row = await orderRow(orderId);
  assert.equal(row.refunded_cents, 0);
  assert.equal(row.payment_status, "paid");
  const again = (await service(
    "select public.nexgigs_shop_order_refund_request($1, 'admin', $2, $3, null, null, false) as r",
    [OTHER, orderId, nextId("a")])).rows[0].r;
  assert.equal(again.amount_cents, row.total_cents, "the whole order can be refunded again");
});

test("refund failures are found by Stripe's ID alone, and mismatched IDs change nothing", async () => {
  const { orderId } = await paidOrder();
  const { refundId, stripeId } = await acceptedRefund(orderId, { cancel: true });
  assert.equal((await orderRow(orderId)).fulfillment_status, "cancelled");

  assert.equal((await refundFailed(refundId, "re_someone_else")).outcome, "mismatch");
  assert.equal((await refundFailed(null, "re_nobody")).outcome, "unknown_refund");

  const byStripe = await refundFailed(null, stripeId);
  assert.equal(byStripe.outcome, "applied");
  assert.equal(byStripe.cancels_order, true);
  assert.equal((await orderRow(orderId)).needs_review, true);

  await rejects(user(SELLER, "select public.nexgigs_shop_order_refund_failed($1, $2, 'x')", [refundId, stripeId]), /permission denied/);
});
