// Runs the order, safety and account-deletion migrations in PGlite with
// Supabase's default grants, then checks closing a shop, what blocks
// deleting an account, the 30-day grace period and the erase step.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test, before } = require("node:test");

const BUYER = "b0000000-0000-4000-8000-000000000001";
const SELLER = "c0000000-0000-4000-8000-000000000002";

const SETUP = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  grant select on auth.users to service_role;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

  create table public.nexgigs_profiles (
    id uuid primary key, first_name text not null, last_initial text not null,
    city text not null default '', state text not null default '', zip_code text not null default '',
    bio text, avatar_url text, contact_phone text, business_name text,
    is_gigger boolean default true, share_phone_enabled boolean default true,
    is_admin boolean default false, verification_tier text default 'basic',
    identity_verified boolean default false, background_checked boolean default false,
    business_verified boolean default false, persona_inquiry_id text, persona_verified_at timestamptz,
    checkr_candidate_id text, checkr_report_id text, checkr_status text, checkr_completed_at timestamptz,
    stripe_connect_account_id text, stripe_customer_id text,
    followers_count integer default 0, following_count integer default 0
  );
  create table public.nexgigs_skills (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references public.nexgigs_profiles(id) on delete cascade, skill_name text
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
    status text default 'active', completed_at timestamptz,
    escrow_payment_intent_id text, payment_released_at timestamptz
  );
  create table public.nexgigs_conversations (
    id uuid primary key default gen_random_uuid(),
    participant_1_id uuid references public.nexgigs_profiles(id),
    participant_2_id uuid references public.nexgigs_profiles(id),
    job_id uuid, last_message_preview text, last_message_at timestamptz default now(),
    participant_1_unread integer default 0, participant_2_unread integer default 0,
    created_at timestamptz default now(), unique (participant_1_id, participant_2_id)
  );
  create table public.nexgigs_messages (
    id uuid primary key default gen_random_uuid(),
    conversation_id uuid references public.nexgigs_conversations(id),
    sender_id uuid references public.nexgigs_profiles(id),
    content text not null, is_read boolean default false, is_hire_proposal boolean default false,
    proposal_job_details jsonb, created_at timestamptz default now()
  );
  alter table public.nexgigs_profiles enable row level security;
  alter table public.nexgigs_shop_items enable row level security;
  alter table public.nexgigs_storefronts enable row level security;
  alter table public.nexgigs_jobs enable row level security;
  alter table public.nexgigs_applications enable row level security;
  alter table public.nexgigs_hired_jobs enable row level security;
  alter table public.nexgigs_conversations enable row level security;
  alter table public.nexgigs_messages enable row level security;
  create policy "Profiles publicly readable" on public.nexgigs_profiles for select using (true);
  create policy "Users manage own profile" on public.nexgigs_profiles for all using (auth.uid() = id);
  create policy "Shop items publicly readable" on public.nexgigs_shop_items for select using (is_active = true);
  create policy "Sellers manage own items" on public.nexgigs_shop_items for all using (auth.uid() = seller_id);
  create policy storefront_public_read on public.nexgigs_storefronts for select using (status = 'published');
  create policy storefront_owner_all on public.nexgigs_storefronts for all
    using (auth.uid() = user_id) with check (auth.uid() = user_id);
  create policy "Jobs publicly readable" on public.nexgigs_jobs for select using (true);
  create policy "Posters manage own jobs" on public.nexgigs_jobs for all using (auth.uid() = poster_id);
  create policy "Users send messages" on public.nexgigs_messages for insert with check (auth.uid() = sender_id);

  grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;

  insert into public.nexgigs_profiles (id, first_name, last_initial, city, state) values
    ('${BUYER}', 'Bea', 'B', 'Milwaukee', 'WI'),
    ('${SELLER}', 'Sal', 'S', 'Oak Creek', 'WI');
`;

const MIGRATIONS = [
  "20261201000000_shop_city_search.sql",
  "20261202000000_shop_order_ledger.sql",
  "20261203000000_shop_fulfillment.sql",
  "20261207000000_shop_order_seller_actions.sql",
  "20261208000000_shop_order_messages_reviews.sql",
  "20261209000000_safety_reports_blocks_suspension.sql",
];
const DELETION = "20261212000000_close_shop_and_account_deletion.sql";
const ADMIN = "20261213000000_admin_account_deletions.sql";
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
const serviceOne = async (sql, params) => (await service(sql, params)).rows[0]?.r;

async function rejects(promise, pattern) {
  await assert.rejects(promise, (error) => { assert.match(String(error.message), pattern); return true; });
}

async function member(name) {
  const id = nextId("7");
  await service("insert into public.nexgigs_profiles (id, first_name, last_initial, city, state) values ($1, $2, 'X', 'Milwaukee', 'WI')", [id, name]);
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${name.toLowerCase()}@example.test`]);
  await service(`insert into public.nexgigs_seller_pickup_spots (seller_id, line1, city, state, postal_code)
    values ($1, '1 Main St', 'Milwaukee', 'WI', '53202')`, [id]);
  return id;
}

async function product(seller) {
  const row = {
    id: nextId("e"), seller_id: seller, title: "Detail kit", price: 20, listing_type: "product",
    pickup_enabled: true, local_delivery_enabled: false, delivery_radius_miles: null, delivery_fee_cents: 0,
    shipping_enabled: false, shipping_fee_cents: 0, stock_quantity: null,
  };
  const cols = Object.keys(row);
  await service(
    `insert into public.nexgigs_shop_items (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
    cols.map((c) => row[c]));
  return row;
}

async function createOrder(listing, buyer) {
  const lines = [{ item_id: listing.id, title: listing.title, listing_type: "product", tier: null, unit_price_cents: 2000, quantity: 1 }];
  return serviceOne(
    "select public.nexgigs_shop_order_create($1, $2, $3, $4, $5, $6::jsonb, null) as r",
    [buyer, listing.seller_id, nextId("f"), "pickup", 1000, JSON.stringify(lines)]);
}

async function paidOrder(listing, buyer) {
  const created = await createOrder(listing, buyer);
  const pi = `pi_${created.order_id.slice(0, 8)}${++seq}`;
  const r = await serviceOne(
    "select public.nexgigs_shop_order_apply_stripe_event($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) as r",
    [`evt_${seq}`, "checkout.session.completed", "paid", created.order_id, null, pi, created.total_cents, "usd", null, null]);
  assert.equal(r.outcome, "applied");
  return created.order_id;
}

const handOver = (orderId) =>
  service("update public.nexgigs_shop_orders set fulfillment_status = 'fulfilled', fulfilled_at = now() where id = $1", [orderId]);
const blockers = async (who) => (await one(who, "select public.nexgigs_my_deletion_blockers() as r")).map((b) => b.kind).sort();
const requestDeletion = (who) => one(who, "select public.nexgigs_request_account_deletion() as r");
const keepAccount = (who) => one(who, "select public.nexgigs_cancel_account_deletion() as r");
const setClosed = (who, closed) => one(who, "select public.nexgigs_set_shop_closed($1) as r", [closed]);
const erase = (id) => serviceOne("select public.nexgigs_erase_account($1) as r", [id]);
const makeDue = (id) => service("update public.nexgigs_profiles set deletion_scheduled_for = now() - interval '1 minute' where id = $1", [id]);
const profile = async (id) => (await service("select * from public.nexgigs_profiles where id = $1", [id])).rows[0];
const anonSeesItem = async (id) =>
  (await anon("select count(*)::int as n from public.nexgigs_shop_items where id = $1", [id])).rows[0].n === 1;

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  for (const name of MIGRATIONS) await db.exec(migration(name));
  await db.exec(migration(DELETION));
  // Safe to run twice.
  await db.exec(migration(DELETION));
  await db.exec(migration(ADMIN));
  await db.exec(migration(ADMIN));
});

// ── Close shop ─────────────────────────────────────────────────────────

test("closing a shop stops new orders and hides its listings; reopening brings them back", async () => {
  const seller = await member("Cal");
  const listing = await product(seller);
  await service("insert into public.nexgigs_storefronts (user_id, slug, status) values ($1, 'cals-shop', 'published')", [seller]);
  const openOrder = await paidOrder(listing, BUYER);

  const closedAt = await setClosed(seller, true);
  assert.ok(closedAt);
  assert.equal(await anonSeesItem(listing.id), false);
  // The shop page itself stays up, saying it's closed.
  const { rows } = await anon("select s.slug, p.shop_closed_at from public.nexgigs_storefronts s join public.nexgigs_profiles p on p.id = s.user_id where s.user_id = $1", [seller]);
  assert.equal(rows.length, 1);
  assert.ok(rows[0].shop_closed_at);
  await rejects(createOrder(listing, BUYER), /This shop is closed right now/);
  // Closing again keeps the first time; an order already placed carries on.
  assert.equal(String(await setClosed(seller, true)), String(closedAt));
  await handOver(openOrder);

  assert.equal(await setClosed(seller, false), null);
  assert.equal(await anonSeesItem(listing.id), true);
  assert.ok(await createOrder(listing, BUYER));
});

test("members can't change the shop or deletion dates directly, and signed-out visitors can't call the functions", async () => {
  for (const column of ["shop_closed_at", "deletion_requested_at", "deletion_scheduled_for", "erased_at"]) {
    await rejects(user(BUYER, `update public.nexgigs_profiles set ${column} = now() where id = $1`, [BUYER]),
      /Only NexGigs can change/);
  }
  await rejects(anon("select public.nexgigs_request_account_deletion()"), /permission denied/);
  await rejects(anon("select public.nexgigs_set_shop_closed(true)"), /permission denied/);
  await rejects(user(BUYER, "select public.nexgigs_erase_account($1)", [BUYER]), /permission denied/);
  await rejects(user(BUYER, "select public.nexgigs_deletion_blockers($1)", [SELLER]), /permission denied/);
  await rejects(user(BUYER, "select * from public.nexgigs_accounts_due_for_erasure(10)"), /permission denied/);
});

// ── What blocks deletion ───────────────────────────────────────────────

test("an order still to hand over blocks both the seller and the buyer until it's done", async () => {
  const seller = await member("Dee");
  const buyer = await member("Eli");
  const orderId = await paidOrder(await product(seller), buyer);
  assert.deepEqual(await blockers(seller), ["sell"]);
  assert.deepEqual(await blockers(buyer), ["buy"]);
  await rejects(requestDeletion(seller), /Finish your open orders and gigs/);

  await handOver(orderId);
  assert.deepEqual(await blockers(seller), []);
  // A dispute or a refund still going through blocks it again.
  await service("update public.nexgigs_shop_orders set dispute_status = 'open' where id = $1", [orderId]);
  assert.deepEqual(await blockers(buyer), ["dispute"]);
  await service("update public.nexgigs_shop_orders set dispute_status = 'won' where id = $1", [orderId]);
  await service(`insert into public.nexgigs_shop_order_refunds (order_id, requested_by, actor, idempotency_key, amount_cents, status)
    values ($1, $2, 'seller', gen_random_uuid(), 500, 'failed')`, [orderId, seller]);
  assert.deepEqual(await blockers(seller), ["refund"]);
  await service(`insert into public.nexgigs_shop_order_refunds (order_id, requested_by, actor, idempotency_key, amount_cents, status, stripe_refund_id, created_at)
    values ($1, $2, 'seller', gen_random_uuid(), 500, 'succeeded', 're_ok', now() + interval '1 second')`, [orderId, seller]);
  assert.deepEqual(await blockers(seller), []);
});

test("a hired gig blocks until it's finished and paid out; an admin can't delete here", async () => {
  const poster = await member("Flo");
  const gigger = await member("Gus");
  const jobId = (await service("insert into public.nexgigs_jobs (poster_id, title) values ($1, 'Rake leaves') returning id", [poster])).rows[0].id;
  const hiredId = (await service(`insert into public.nexgigs_hired_jobs (job_id, poster_id, gigger_id, escrow_payment_intent_id)
    values ($1, $2, $3, 'pi_gig') returning id`, [jobId, poster, gigger])).rows[0].id;
  assert.deepEqual(await blockers(gigger), ["gig"]);
  await service("update public.nexgigs_hired_jobs set status = 'completed' where id = $1", [hiredId]);
  assert.deepEqual(await blockers(poster), ["gig"]);
  await service("update public.nexgigs_hired_jobs set payment_released_at = now() where id = $1", [hiredId]);
  assert.deepEqual(await blockers(poster), []);

  await service("update public.nexgigs_profiles set is_admin = true where id = $1", [poster]);
  assert.deepEqual(await blockers(poster), ["admin"]);
});

// ── Asking, the grace period and keeping the account ───────────────────

test("asking to delete starts 30 days, closes the shop and hides the member; keeping the account undoes it", async () => {
  const seller = await member("Hal");
  const listing = await product(seller);
  const jobId = (await service("insert into public.nexgigs_jobs (poster_id, title) values ($1, 'Paint fence') returning id", [seller])).rows[0].id;

  const scheduled = new Date(await requestDeletion(seller));
  const days = (scheduled.getTime() - Date.now()) / 86_400_000;
  assert.ok(days > 29.9 && days <= 30, `about 30 days, got ${days}`);
  // Asking twice keeps the first date.
  assert.equal(new Date(await requestDeletion(seller)).getTime(), scheduled.getTime());

  const p = await profile(seller);
  assert.ok(p.deletion_requested_at && p.shop_closed_at);
  assert.equal(p.shop_closed_for_deletion, true);
  assert.equal(await anonSeesItem(listing.id), false);
  assert.equal((await anon("select count(*)::int as n from public.nexgigs_jobs where id = $1", [jobId])).rows[0].n, 0);
  await rejects(createOrder(listing, BUYER), /This listing isn't available/);
  // Can't reopen the shop while leaving.
  await rejects(setClosed(seller, false), /Keep your account first/);

  assert.equal(await keepAccount(seller), true);
  const kept = await profile(seller);
  assert.equal(kept.deletion_requested_at, null);
  assert.equal(kept.deletion_scheduled_for, null);
  assert.equal(kept.shop_closed_at, null);
  assert.equal(await anonSeesItem(listing.id), true);
  assert.equal(await keepAccount(seller), false);
});

test("keeping the account leaves a shop closed if it was closed before asking", async () => {
  const seller = await member("Ivy");
  await setClosed(seller, true);
  await requestDeletion(seller);
  await keepAccount(seller);
  assert.ok((await profile(seller)).shop_closed_at);
});

// ── Erasing ────────────────────────────────────────────────────────────

test("after 30 days the account is wiped, but orders and the reviews they wrote stay", async () => {
  const seller = await member("Jo");
  const leaver = await member("Kit");
  await service(`update public.nexgigs_profiles set bio = 'Hi', avatar_url = 'https://x/a.png', contact_phone = '555',
    business_name = 'Kit Co', zip_code = '53202' where id = $1`, [leaver]);
  await service("insert into public.nexgigs_skills (user_id, skill_name) values ($1, 'Mowing')", [leaver]);
  const ownListing = await product(leaver);
  const openJob = (await service("insert into public.nexgigs_jobs (poster_id, title) values ($1, 'Haul junk') returning id", [leaver])).rows[0].id;
  // Kit bought from Jo, got it, and left a review.
  const orderId = await paidOrder(await product(seller), leaver);
  await handOver(orderId);
  await one(leaver, "select public.nexgigs_shop_order_review_submit($1, 5, 'Great') as r", [orderId]);

  const dueIds = async () => (await service("select * from public.nexgigs_accounts_due_for_erasure(50) as id")).rows.map((r) => r.id);
  await requestDeletion(leaver);
  assert.deepEqual(await erase(leaver), { outcome: "not_due" });
  assert.equal((await dueIds()).includes(leaver), false);

  await makeDue(leaver);
  assert.ok((await dueIds()).includes(leaver));
  assert.deepEqual(await erase(leaver), { outcome: "erased" });

  const wiped = await profile(leaver);
  assert.equal(wiped.first_name, "Former NexGigs member");
  for (const column of ["last_initial", "city", "state", "zip_code"]) assert.equal(wiped[column], "");
  for (const column of ["bio", "avatar_url", "contact_phone", "business_name", "deletion_scheduled_for"]) assert.equal(wiped[column], null);
  assert.equal(wiped.share_phone_enabled, false);
  assert.ok(wiped.erased_at);
  assert.equal((await service("select count(*)::int as n from public.nexgigs_skills where user_id = $1", [leaver])).rows[0].n, 0);
  assert.equal((await service("select count(*)::int as n from public.nexgigs_seller_pickup_spots where seller_id = $1", [leaver])).rows[0].n, 0);
  assert.equal((await service("select is_active from public.nexgigs_shop_items where id = $1", [ownListing.id])).rows[0].is_active, false);
  assert.equal((await service("select status from public.nexgigs_jobs where id = $1", [openJob])).rows[0].status, "cancelled");
  assert.equal((await service("select count(*)::int as n from public.nexgigs_shop_orders where id = $1", [orderId])).rows[0].n, 1);
  assert.equal((await service("select rating from public.nexgigs_shop_order_reviews where order_id = $1", [orderId])).rows[0].rating, 5);

  // Done once: a second run, and keeping the account, change nothing.
  assert.deepEqual(await erase(leaver), { outcome: "not_due" });
  await rejects(keepAccount(leaver), /already deleted/);
  await rejects(requestDeletion(leaver), /already deleted/);
});

test("something opened during the 30 days postpones the erase by a week", async () => {
  const seller = await member("Lou");
  const buyer = await member("Max");
  const orderId = await paidOrder(await product(seller), buyer);
  await handOver(orderId);
  await requestDeletion(buyer);
  await service("update public.nexgigs_shop_orders set dispute_status = 'open' where id = $1", [orderId]);
  await makeDue(buyer);

  const result = await erase(buyer);
  assert.equal(result.outcome, "postponed");
  assert.deepEqual(result.blockers.map((b) => b.kind), ["dispute"]);
  const p = await profile(buyer);
  assert.equal(p.erased_at, null);
  const days = (new Date(p.deletion_scheduled_for).getTime() - Date.now()) / 86_400_000;
  assert.ok(days > 6.9 && days <= 7);
});

// ── Admin tools (20261213000000) ───────────────────────────────────────

const ADMIN_ID = SELLER;
const queue = async () => (await service("select * from public.nexgigs_admin_deletion_queue()")).rows;
const findMember = async (email) => (await service("select * from public.nexgigs_admin_find_member($1)", [email])).rows[0];
const adminStart = (id, note) =>
  serviceOne("select public.nexgigs_start_account_deletion($1, $2, $3) as r", [id, ADMIN_ID, note]);
const adminStop = (id) => serviceOne("select public.nexgigs_stop_account_deletion($1) as r", [id]);

test("an admin finds a member by email and starts the same 30 days, with a note, under the same rules", async () => {
  const seller = await member("Ned");
  const buyer = await member("Ola");
  const orderId = await paidOrder(await product(seller), buyer);

  const found = await findMember("  NED@Example.TEST ");
  assert.equal(found.id, seller);
  assert.equal(found.email, "ned@example.test");
  assert.deepEqual(found.blockers.map((b) => b.kind), ["sell"]);
  assert.equal(found.suspended, false);
  assert.equal(await findMember("nobody@example.test"), undefined);
  // Open work blocks an admin too.
  await rejects(adminStart(seller, "Emailed support"), /Finish your open orders and gigs/);

  await handOver(orderId);
  const scheduled = new Date(await adminStart(seller, "  Emailed support from the account's address  "));
  assert.ok((scheduled.getTime() - Date.now()) / 86_400_000 > 29.9);
  const p = await profile(seller);
  assert.equal(p.shop_closed_for_deletion, true);
  const row = (await queue()).find((r) => r.id === seller);
  assert.equal(row.state, "waiting");
  assert.equal(row.email, "ned@example.test");
  assert.equal(row.requested_by, ADMIN_ID);
  assert.equal(row.requested_by_name, "Sal S.");
  assert.equal(row.request_note, "Emailed support from the account's address");
  assert.deepEqual(row.blockers, []);

  // The member can still keep it themselves, which clears the admin's note.
  assert.equal(await keepAccount(seller), true);
  assert.equal((await queue()).some((r) => r.id === seller), false);
  assert.equal((await service("select count(*)::int as n from public.nexgigs_account_deletions where user_id = $1", [seller])).rows[0].n, 0);
});

test("an admin can cancel a deletion for the member, and a member's own request shows as theirs", async () => {
  const leaver = await member("Pia");
  await requestDeletion(leaver);
  const row = (await queue()).find((r) => r.id === leaver);
  assert.equal(row.requested_by, null);
  assert.equal(row.request_note, null);

  assert.equal(await adminStop(leaver), true);
  assert.equal((await profile(leaver)).deletion_requested_at, null);
  assert.equal(await adminStop(leaver), false);
});

test("postponed erases and failed clean-up steps are kept for an admin to see", async () => {
  const seller = await member("Quin");
  const buyer = await member("Ray");
  const orderId = await paidOrder(await product(seller), buyer);
  await handOver(orderId);
  await requestDeletion(buyer);
  await service("update public.nexgigs_shop_orders set dispute_status = 'open' where id = $1", [orderId]);
  await makeDue(buyer);
  const first = await erase(buyer);
  await service("select public.nexgigs_note_deletion_postponed($1, $2::jsonb)", [buyer, JSON.stringify(first.blockers)]);
  await service("select public.nexgigs_note_deletion_postponed($1, $2::jsonb)", [buyer, JSON.stringify(first.blockers)]);
  let row = (await queue()).find((r) => r.id === buyer);
  assert.equal(row.postponed_count, 2);
  assert.deepEqual(row.open_items.map((b) => b.kind), ["dispute"]);
  assert.deepEqual(row.blockers.map((b) => b.kind), ["dispute"]);

  await service("update public.nexgigs_shop_orders set dispute_status = 'won' where id = $1", [orderId]);
  await makeDue(buyer);
  assert.deepEqual(await erase(buyer), { outcome: "erased" });
  // Erased with nothing left to do: off the list.
  assert.equal((await queue()).some((r) => r.id === buyer), false);

  await service("select public.nexgigs_note_erase_problems($1, $2::text[])", [buyer, ["files", "signIn"]]);
  row = (await queue()).find((r) => r.id === buyer);
  assert.equal(row.state, "cleanup");
  assert.deepEqual(row.erase_problems, ["files", "signIn"]);
  assert.equal(row.first_name, "Former NexGigs member");
  await service("select public.nexgigs_note_erase_problems($1, '{}'::text[])", [buyer]);
  assert.equal((await queue()).some((r) => r.id === buyer), false);
});

test("only the server can use the admin functions and the bookkeeping table", async () => {
  for (const sql of [
    "select * from public.nexgigs_admin_deletion_queue()",
    "select * from public.nexgigs_admin_find_member('ned@example.test')",
    `select public.nexgigs_start_account_deletion('${BUYER}', null, null)`,
    `select public.nexgigs_stop_account_deletion('${BUYER}')`,
    `select public.nexgigs_note_erase_problems('${BUYER}', '{}')`,
    `select public.nexgigs_note_deletion_postponed('${BUYER}', '[]')`,
    "select * from public.nexgigs_account_deletions",
  ]) {
    await rejects(user(BUYER, sql), /permission denied/);
    await rejects(anon(sql), /permission denied/);
  }
});
