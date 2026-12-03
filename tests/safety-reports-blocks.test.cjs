// Runs the order and messaging migrations plus 1D safety in PGlite with
// Supabase's default grants, then checks the account guard, suspension,
// blocking and reports as members, signed-out visitors and the server.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test, before } = require("node:test");

const BUYER = "b0000000-0000-4000-8000-000000000001";
const SELLER = "c0000000-0000-4000-8000-000000000002";
const OTHER = "d0000000-0000-4000-8000-000000000003";
const BAD = "a0000000-0000-4000-8000-000000000004";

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

  -- The profile columns the guard covers, as they are on staging.
  create table public.nexgigs_profiles (
    id uuid primary key, first_name text, last_initial text, city text, state text, bio text,
    is_admin boolean default false, verification_tier text default 'basic',
    identity_verified boolean default false, background_checked boolean default false,
    business_verified boolean default false, persona_inquiry_id text, persona_verified_at timestamptz,
    checkr_candidate_id text, checkr_report_id text, checkr_status text, checkr_completed_at timestamptz,
    stripe_connect_account_id text, stripe_customer_id text,
    followers_count integer default 0, following_count integer default 0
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
  create table public.nexgigs_storefronts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.nexgigs_profiles(id),
    slug text not null, status text not null default 'draft'
  );
  create table public.nexgigs_jobs (
    id uuid primary key default gen_random_uuid(),
    poster_id uuid references public.nexgigs_profiles(id),
    title text not null, status text default 'open', views_count integer default 0,
    updated_at timestamptz default now()
  );
  create table public.nexgigs_applications (
    id uuid primary key default gen_random_uuid(),
    job_id uuid references public.nexgigs_jobs(id),
    gigger_id uuid references public.nexgigs_profiles(id),
    message text, status text default 'pending'
  );
  create table public.nexgigs_hired_jobs (
    id uuid primary key default gen_random_uuid(),
    job_id uuid references public.nexgigs_jobs(id),
    poster_id uuid references public.nexgigs_profiles(id),
    gigger_id uuid references public.nexgigs_profiles(id),
    status text default 'active', completed_at timestamptz
  );
  alter table public.nexgigs_hired_jobs enable row level security;
  alter table public.nexgigs_profiles enable row level security;
  alter table public.nexgigs_shop_items enable row level security;
  alter table public.nexgigs_storefronts enable row level security;
  alter table public.nexgigs_jobs enable row level security;
  alter table public.nexgigs_applications enable row level security;
  -- As they are on staging today.
  create policy "Profiles publicly readable" on public.nexgigs_profiles for select using (true);
  create policy "Users manage own profile" on public.nexgigs_profiles for all using (auth.uid() = id);
  create policy "Shop items publicly readable" on public.nexgigs_shop_items for select using (is_active = true);
  create policy "Sellers manage own items" on public.nexgigs_shop_items for all using (auth.uid() = seller_id);
  create policy storefront_public_read on public.nexgigs_storefronts for select using (status = 'published');
  create policy storefront_owner_all on public.nexgigs_storefronts for all
    using (auth.uid() = user_id) with check (auth.uid() = user_id);
  create policy "Jobs publicly readable" on public.nexgigs_jobs for select using (true);
  create policy "Posters manage own jobs" on public.nexgigs_jobs for all using (auth.uid() = poster_id);
  create policy "Giggers manage own applications" on public.nexgigs_applications for all using (auth.uid() = gigger_id);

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

  insert into public.nexgigs_profiles (id, first_name, last_initial, city, state) values
    ('${BUYER}', 'Bea', 'B', 'Milwaukee', 'WI'),
    ('${SELLER}', 'Sal', 'S', 'Oak Creek', 'WI'),
    ('${OTHER}', 'Oz', 'O', 'Milwaukee', 'WI'),
    ('${BAD}', 'Bo', 'D', 'Milwaukee', 'WI');
`;

const MIGRATIONS = [
  "20261201000000_shop_city_search.sql",
  "20261202000000_shop_order_ledger.sql",
  "20261203000000_shop_fulfillment.sql",
];
const LATER = [
  "20261207000000_shop_order_seller_actions.sql",
  "20261208000000_shop_order_messages_reviews.sql",
];
const SAFETY = "20261209000000_safety_reports_blocks_suspension.sql";
// A finished gig ends as "completed" since the gig payment loop; it only holds a block open for 14 days.
const OPEN_WORK_FIX = "20261218000000_finished_gigs_close_open_work.sql";
const migration = (name) => readFileSync(resolve(__dirname, "../supabase/migrations", name), "utf8");

let db;
let seq = 0;
const nextId = (prefix) => `${prefix}0000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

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
const anon = (sql, params) => as("anon", null, sql, params);
const user = (userId, sql, params) => as("authenticated", userId, sql, params);
const one = async (userId, sql, params) => (await user(userId, sql, params)).rows[0]?.r;

async function rejects(promise, pattern) {
  await assert.rejects(promise, (error) => { assert.match(String(error.message), pattern); return true; });
}
const SUSPENDED = /Your account is suspended/;
const CANT_MESSAGE = /You can't message this member/;

async function product(seller = SELLER, fields = {}) {
  const row = {
    id: nextId("e"), seller_id: seller, title: "Detail kit", price: 20, listing_type: "product",
    pickup_enabled: true, local_delivery_enabled: false, delivery_radius_miles: null, delivery_fee_cents: 0,
    shipping_enabled: false, shipping_fee_cents: 0, stock_quantity: null, ...fields,
  };
  const cols = Object.keys(row);
  await service(
    `insert into public.nexgigs_shop_items (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
    cols.map((c) => row[c]));
  return row;
}

async function createOrder(listing, buyer = BUYER) {
  const lines = [{ item_id: listing.id, title: listing.title, listing_type: "product", tier: null, unit_price_cents: 2000, quantity: 1 }];
  const { rows: [{ r }] } = await service(
    "select public.nexgigs_shop_order_create($1, $2, $3, $4, $5, $6::jsonb, null) as r",
    [buyer, listing.seller_id, nextId("f"), "pickup", 1000, JSON.stringify(lines)]);
  return r;
}

async function paidOrder(listing, buyer = BUYER) {
  const created = await createOrder(listing, buyer);
  const pi = `pi_${created.order_id.slice(0, 8)}${++seq}`;
  const { rows: [{ r }] } = await service(
    "select public.nexgigs_shop_order_apply_stripe_event($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) as r",
    [`evt_${seq}`, "checkout.session.completed", "paid", created.order_id, null, pi, created.total_cents, "usd", null, null]);
  assert.equal(r.outcome, "applied");
  return created.order_id;
}

const openWith = (me, other) => one(me, "select public.nexgigs_open_conversation($1) as r", [other]);
const send = (me, conversationId, content = "hi") => user(me,
  "insert into public.nexgigs_messages (conversation_id, sender_id, content) values ($1, $2, $3) returning id",
  [conversationId, me, content]);
const block = (me, other) => user(me, "select public.nexgigs_block_member($1)", [other]);
const unblock = (me, other) => user(me, "select public.nexgigs_unblock_member($1)", [other]);
const report = (me, type, id, reason = "scam", details = null) => one(me,
  "select public.nexgigs_report_submit($1, $2, $3, $4) as r", [type, id, reason, details]);
const suspend = (id) => service("update public.nexgigs_profiles set suspended_at = now() where id = $1", [id]);
const restore = (id) => service("update public.nexgigs_profiles set suspended_at = null, verification_tier = 'basic' where id = $1", [id]);
// A new member, for tests that need a pair with no history.
async function member(name, { pickup = false } = {}) {
  const id = nextId("7");
  await service("insert into public.nexgigs_profiles (id, first_name, last_initial) values ($1, $2, 'X')", [id, name]);
  if (pickup) {
    await service(`insert into public.nexgigs_seller_pickup_spots (seller_id, line1, city, state, postal_code)
      values ($1, '1 Main St', 'Milwaukee', 'WI', '53202')`, [id]);
  }
  return id;
}
const reportedUser = async (r) =>
  (await service("select reported_user_id from public.nexgigs_reports where id = $1", [r.report_id])).rows[0].reported_user_id;
const canSeeJob = async (who, jobId) => {
  const sql = "select count(*)::int as n from public.nexgigs_jobs where id = $1";
  return (who ? await user(who, sql, [jobId]) : await anon(sql, [jobId])).rows[0].n === 1;
};
const visibleItems = async (who, ids) => {
  const sql = "select id from public.nexgigs_shop_items where id = any($1::uuid[])";
  const { rows } = who ? await user(who, sql, [ids]) : await anon(sql, [ids]);
  return rows.map((r) => r.id).sort();
};

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  for (const name of MIGRATIONS) await db.exec(migration(name));
  await service(
    `insert into public.nexgigs_seller_pickup_spots (seller_id, line1, city, state, postal_code)
     values ($1, '12 Hidden Ln', 'Oak Creek', 'WI', '53154'), ($2, '9 Elm St', 'Milwaukee', 'WI', '53202'),
            ($3, '4 Oak Ave', 'Milwaukee', 'WI', '53202')`,
    [SELLER, OTHER, BAD]);
  for (const name of LATER) await db.exec(migration(name));
  await db.exec(migration(SAFETY));
  // Safe to run twice.
  await db.exec(migration(SAFETY));
  await db.exec(migration(OPEN_WORK_FIX));
  await db.exec(migration(OPEN_WORK_FIX));
});

// ── Account guard ──────────────────────────────────────────────────────

test("members edit their own profile, but can't make themselves admin, verified or change payouts", async () => {
  await user(BUYER, "update public.nexgigs_profiles set bio = 'Hi' where id = $1", [BUYER]);
  for (const [column, value] of [
    ["is_admin", true], ["verification_tier", "verified_pro"], ["identity_verified", true],
    ["background_checked", true], ["business_verified", true], ["stripe_connect_account_id", "acct_x"],
    ["persona_verified_at", "2026-01-01"], ["followers_count", 9999], ["suspended_at", "2026-01-01"],
  ]) {
    await rejects(user(BUYER, `update public.nexgigs_profiles set ${column} = $2 where id = $1`, [BUYER, value]),
      /Only NexGigs can change/);
  }
  const { rows: [row] } = await service("select bio, is_admin, verification_tier from public.nexgigs_profiles where id = $1", [BUYER]);
  assert.deepEqual(row, { bio: "Hi", is_admin: false, verification_tier: "basic" });
  // NexGigs itself (webhooks, admin tools) still can.
  await service("update public.nexgigs_profiles set identity_verified = true where id = $1", [BUYER]);
  await service("update public.nexgigs_profiles set identity_verified = false where id = $1", [BUYER]);
});

test("a member creating their own profile row starts with nothing granted", async () => {
  const id = nextId("9");
  await user(id, `insert into public.nexgigs_profiles (id, first_name, is_admin, verification_tier, background_checked, suspended_at)
    values ($1, 'New', true, 'verified_pro', true, null)`, [id]);
  const { rows: [row] } = await service("select is_admin, verification_tier, background_checked from public.nexgigs_profiles where id = $1", [id]);
  assert.deepEqual(row, { is_admin: false, verification_tier: "basic", background_checked: false });
});

// ── Suspension ─────────────────────────────────────────────────────────

test("a suspended member can't list, publish, post gigs, apply or message, and their things are hidden", async () => {
  const item = await product(BAD);
  const { rows: [store] } = await service(
    "insert into public.nexgigs_storefronts (user_id, slug, status) values ($1, 'bo', 'published') returning id", [BAD]);
  const { rows: [gig] } = await service("insert into public.nexgigs_jobs (poster_id, title) values ($1, 'Rake leaves') returning id", [BAD]);
  const { rows: [otherGig] } = await service("insert into public.nexgigs_jobs (poster_id, title) values ($1, 'Wash car') returning id", [OTHER]);
  const chat = await openWith(BAD, OTHER);
  await send(BAD, chat, "before");

  await suspend(BAD);

  await rejects(user(BAD, "insert into public.nexgigs_shop_items (seller_id, title, price) values ($1, 'x', 1)", [BAD]), SUSPENDED);
  await rejects(user(BAD, "update public.nexgigs_shop_items set price = 1 where id = $1", [item.id]), SUSPENDED);
  await rejects(user(BAD, "update public.nexgigs_storefronts set slug = 'bo2' where id = $1", [store.id]), SUSPENDED);
  await rejects(user(BAD, "insert into public.nexgigs_jobs (poster_id, title) values ($1, 'x')", [BAD]), SUSPENDED);
  await rejects(user(BAD, "insert into public.nexgigs_applications (job_id, gigger_id) values ($1, $2)", [otherGig.id, BAD]), SUSPENDED);
  await rejects(send(BAD, chat, "after"), SUSPENDED);
  await rejects(openWith(BAD, SELLER), SUSPENDED);
  // Can't buy, and nobody can buy from them.
  await rejects(createOrder(await product(SELLER), BAD), SUSPENDED);
  await rejects(createOrder(item, BUYER), /This listing isn't available/);

  // Still signed in: their own things and messages are there.
  assert.equal((await user(BAD, "select count(*)::int as n from public.nexgigs_messages where conversation_id = $1", [chat])).rows[0].n, 1);
  assert.deepEqual(await visibleItems(BAD, [item.id]), [item.id]);
  // Hidden from everyone else, signed in or not.
  assert.deepEqual(await visibleItems(BUYER, [item.id]), []);
  assert.deepEqual(await visibleItems(null, [item.id]), []);
  assert.equal((await anon("select count(*)::int as n from public.nexgigs_storefronts where id = $1", [store.id])).rows[0].n, 0);
  assert.equal((await anon("select count(*)::int as n from public.nexgigs_jobs where id = $1", [gig.id])).rows[0].n, 0);
  // The other person isn't blocked, so they can still reply.
  await send(OTHER, chat, "ok");

  await restore(BAD);
  assert.deepEqual(await visibleItems(null, [item.id]), [item.id]);
  await send(BAD, chat, "back");
});

test("the old way of marking suspension still counts", async () => {
  await service("update public.nexgigs_profiles set verification_tier = 'suspended' where id = $1", [BAD]);
  await rejects(user(BAD, "insert into public.nexgigs_jobs (poster_id, title) values ($1, 'x')", [BAD]), SUSPENDED);
  await restore(BAD);
});

// ── Blocking ───────────────────────────────────────────────────────────

test("blocking stops new chats and messages both ways, quietly", async () => {
  const chat = await openWith(BUYER, OTHER);
  await send(BUYER, chat);
  await block(OTHER, BUYER);
  await block(OTHER, BUYER); // twice is fine

  await rejects(send(BUYER, chat), CANT_MESSAGE);
  await rejects(send(OTHER, chat), CANT_MESSAGE);
  await rejects(openWith(BUYER, OTHER), CANT_MESSAGE);
  await rejects(openWith(OTHER, BUYER), CANT_MESSAGE);
  // The old messages are still there to read.
  assert.equal((await user(BUYER, "select count(*)::int as n from public.nexgigs_messages where conversation_id = $1", [chat])).rows[0].n, 1);

  // You see who you blocked; the other person can't see that you did.
  assert.equal((await user(OTHER, "select count(*)::int as n from public.nexgigs_blocks")).rows[0].n, 1);
  assert.equal((await user(BUYER, "select count(*)::int as n from public.nexgigs_blocks")).rows[0].n, 0);
  await rejects(user(BUYER, "select public.nexgigs_users_blocked($1, $2)", [OTHER, BUYER]), /permission denied/);
  await rejects(user(BUYER, "insert into public.nexgigs_blocks values ($1, $2)", [BUYER, SELLER]), /permission denied/);
  await rejects(user(BUYER, "delete from public.nexgigs_blocks"), /permission denied/);

  await unblock(OTHER, BUYER);
  await send(BUYER, chat);
});

test("you can't block yourself or someone who doesn't exist", async () => {
  await rejects(block(BUYER, BUYER), /can't block yourself/);
  await rejects(block(BUYER, nextId("9")), /wasn't found/);
  await rejects(as("anon", null, "select public.nexgigs_block_member($1)", [SELLER]), /permission denied/);
});

test("a block hides each person's listings and storefront from the other, not from anyone else", async () => {
  const sellerItem = await product(SELLER);
  const otherItem = await product(OTHER);
  const { rows: [store] } = await service(
    "insert into public.nexgigs_storefronts (user_id, slug, status) values ($1, 'sal', 'published') returning id", [SELLER]);
  await block(SELLER, OTHER);

  assert.deepEqual(await visibleItems(OTHER, [sellerItem.id]), []);
  assert.deepEqual(await visibleItems(SELLER, [otherItem.id]), []);
  assert.equal((await user(OTHER, "select count(*)::int as n from public.nexgigs_storefronts where id = $1", [store.id])).rows[0].n, 0);
  assert.deepEqual(await visibleItems(BUYER, [sellerItem.id, otherItem.id]), [sellerItem.id, otherItem.id].sort());
  assert.deepEqual(await visibleItems(null, [sellerItem.id]), [sellerItem.id]);
  // Your own listings are always yours.
  assert.deepEqual(await visibleItems(SELLER, [sellerItem.id]), [sellerItem.id]);
  // And no new orders either way.
  await rejects(createOrder(sellerItem, OTHER), /This listing isn't available/);
  await rejects(createOrder(otherItem, SELLER), /This listing isn't available/);

  await unblock(SELLER, OTHER);
  assert.deepEqual(await visibleItems(OTHER, [sellerItem.id]), [sellerItem.id]);
});

test("an order already under way still finishes: the two can message about it until it's done", async () => {
  const orderId = await paidOrder(await product(SELLER));
  const chat = await openWith(BUYER, SELLER);
  await block(SELLER, BUYER);

  await send(BUYER, chat, "Still picking up Saturday?");
  await send(SELLER, chat, "Yes");
  assert.ok(await openWith(BUYER, SELLER), "the order chat opens too");

  // Handed over 20 days ago: nothing left to arrange, so the block applies.
  await service("update public.nexgigs_shop_orders set fulfillment_status = 'fulfilled', fulfilled_at = now() - interval '20 days' where id = $1", [orderId]);
  await rejects(send(BUYER, chat), CANT_MESSAGE);
  // Put on hold for a problem: they can talk again.
  await service("update public.nexgigs_shop_orders set needs_review = true where id = $1", [orderId]);
  await send(BUYER, chat, "The kit was missing a part");
  await service("update public.nexgigs_shop_orders set needs_review = false where id = $1", [orderId]);
  await unblock(SELLER, BUYER);
});

test("a refunded or long-forgotten order doesn't hold a block open; a dispute does", async () => {
  const seller = await member("Sky", { pickup: true });
  const buyer = await member("Ray");
  const orderId = await paidOrder(await product(seller), buyer);
  const chat = await openWith(buyer, seller);
  await block(seller, buyer);
  await send(buyer, chat, "About my order");

  await service("update public.nexgigs_shop_orders set payment_status = 'refunded' where id = $1", [orderId]);
  await rejects(send(buyer, chat), CANT_MESSAGE);
  await service("update public.nexgigs_shop_orders set payment_status = 'paid', paid_at = now() - interval '61 days' where id = $1", [orderId]);
  await rejects(send(buyer, chat), CANT_MESSAGE);
  await service("update public.nexgigs_shop_orders set dispute_status = 'open' where id = $1", [orderId]);
  await send(buyer, chat, "About the dispute");
});

test("a suspended member can still finish work under way, and the gigger can still open the gig", async () => {
  const seller = await member("Kit", { pickup: true });
  const buyer = await member("Lu");
  const gigger = await member("Gus");
  const stranger = await member("Ivy");
  await paidOrder(await product(seller), buyer);
  const chat = await openWith(buyer, seller);
  const { rows: [gig] } = await service(
    "insert into public.nexgigs_jobs (poster_id, title) values ($1, 'Fix fence') returning id", [seller]);
  await user(gigger, "insert into public.nexgigs_applications (job_id, gigger_id) values ($1, $2)", [gig.id, gigger]);
  await service("insert into public.nexgigs_hired_jobs (job_id, poster_id, gigger_id) values ($1, $2, $3)", [gig.id, seller, gigger]);
  await service("update public.nexgigs_jobs set status = 'hired' where id = $1", [gig.id]);

  await suspend(seller);

  // Messages about the order and the gig still go through; new chats don't.
  await send(seller, chat, "Ready Saturday");
  await send(buyer, chat, "Great");
  const gigChat = await openWith(seller, gigger);
  await send(seller, gigChat, "See you at 9");
  await rejects(openWith(seller, stranger), SUSPENDED);

  // The gig can be closed out, but not edited or reopened.
  await user(seller, "update public.nexgigs_jobs set status = 'completed' where id = $1", [gig.id]);
  await rejects(user(seller, "update public.nexgigs_jobs set title = 'Fix gate' where id = $1", [gig.id]), SUSPENDED);
  await rejects(user(seller, "update public.nexgigs_jobs set status = 'open' where id = $1", [gig.id]), SUSPENDED);

  // The gigger working on it still sees it; nobody else does.
  assert.equal(await canSeeJob(gigger, gig.id), true);
  assert.equal(await canSeeJob(seller, gig.id), true);
  assert.equal(await canSeeJob(stranger, gig.id), false);
  assert.equal(await canSeeJob(null, gig.id), false);

  await restore(seller);
  assert.equal(await canSeeJob(null, gig.id), true);
});

test("a finished gig keeps the chat open past a block for 14 days only", async () => {
  const poster = await member("Pia");
  const gigger = await member("Gil");
  const { rows: [gig] } = await service(
    "insert into public.nexgigs_jobs (poster_id, title) values ($1, 'Paint fence') returning id", [poster]);
  const { rows: [hire] } = await service(
    "insert into public.nexgigs_hired_jobs (job_id, poster_id, gigger_id) values ($1, $2, $3) returning id", [gig.id, poster, gigger]);
  const chat = await openWith(poster, gigger);
  await block(gigger, poster);
  await send(poster, chat, "Still on for Saturday?");

  // The gig payment loop ends every paid gig as "completed".
  await service("update public.nexgigs_hired_jobs set status = 'completed', completed_at = now() - interval '3 days' where id = $1", [hire.id]);
  await send(poster, chat, "Thanks, all paid");
  await service("update public.nexgigs_hired_jobs set completed_at = now() - interval '15 days' where id = $1", [hire.id]);
  await rejects(send(poster, chat), CANT_MESSAGE);
  for (const status of ["cancelled", "payment_released"]) {
    await service("update public.nexgigs_hired_jobs set status = $2 where id = $1", [hire.id, status]);
    await rejects(send(poster, chat), CANT_MESSAGE);
  }
});

// ── Reports ────────────────────────────────────────────────────────────

test("reports name who is behind what was reported and keep what the reporter saw", async () => {
  const item = await product(SELLER, { title: "Fake Jordans" });
  const r = await report(BUYER, "listing", item.id, "prohibited", "  Counterfeit  ");
  assert.equal(r.created, true);
  assert.equal(await reportedUser(r), SELLER);
  assert.equal("reported_user_id" in r, false, "the reporter isn't told who owns it");
  const { rows: [row] } = await service("select * from public.nexgigs_reports where id = $1", [r.report_id]);
  assert.equal(row.status, "open");
  assert.equal(row.details, "Counterfeit");
  assert.deepEqual(row.evidence, { title: "Fake Jordans" });

  // Reporting the same thing again updates the open report.
  const again = await report(BUYER, "listing", item.id, "scam");
  assert.equal(again.created, false);
  assert.equal(again.report_id, r.report_id);
  const { rows: [updated] } = await service("select reason, details from public.nexgigs_reports where id = $1", [r.report_id]);
  assert.deepEqual(updated, { reason: "scam", details: "Counterfeit" });

  assert.equal(await reportedUser(await report(BUYER, "member", SELLER, "harassment")), SELLER);
});

test("a message can only be reported by the person it was sent to, and its text is copied", async () => {
  const chat = await openWith(SELLER, OTHER);
  const { rows: [msg] } = await send(SELLER, chat, "Pay me on Cash App instead");
  const r = await report(OTHER, "message", msg.id, "scam");
  assert.equal(await reportedUser(r), SELLER);
  assert.equal("reported_user_id" in r, false, "the reporter isn't told who owns it");
  const { rows: [row] } = await service("select evidence from public.nexgigs_reports where id = $1", [r.report_id]);
  assert.equal(row.evidence.content, "Pay me on Cash App instead");

  await rejects(report(BUYER, "message", msg.id), /couldn't find what you reported/, "not in that chat");
  await rejects(report(SELLER, "message", msg.id), /can't report yourself/);
});

test("orders are reported by the people on them; the reasons are checked", async () => {
  const orderId = await paidOrder(await product(SELLER));
  assert.equal(await reportedUser(await report(BUYER, "order", orderId, "scam")), SELLER);
  assert.equal(await reportedUser(await report(SELLER, "order", orderId, "harassment")), BUYER);
  await rejects(report(OTHER, "order", orderId), /couldn't find/);
  await rejects(report(BUYER, "member", SELLER, "rude"), /Choose a reason/);
  await rejects(report(BUYER, "member", SELLER, "other"), /Tell us what happened/);
  await rejects(report(BUYER, "member", SELLER, "other", "x".repeat(1001)), /under 1,000/);
  await rejects(report(BUYER, "planet", SELLER), /can't be reported/);
  await rejects(report(BUYER, "member", nextId("9")), /couldn't find/);
});

test("members can't read, change or file reports around the function; signed-out visitors can't report", async () => {
  await rejects(user(SELLER, "select * from public.nexgigs_reports"), /permission denied/);
  await rejects(user(BUYER, "update public.nexgigs_reports set status = 'dismissed'"), /permission denied/);
  await rejects(user(BUYER, `insert into public.nexgigs_reports (reporter_id, target_type, target_id, reason)
    values ($1, 'member', $2, 'spam')`, [BUYER, SELLER]), /permission denied/);
  await rejects(anon("select public.nexgigs_report_submit('member', $1, 'spam', null)", [SELLER]), /permission denied/);
});
