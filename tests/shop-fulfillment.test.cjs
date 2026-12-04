// Runs the city-search, order-ledger and fulfillment migrations in PGlite with
// Supabase's default grants, then checks pickup, local delivery, shipping and
// stock through the same SQL functions the checkout route calls.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test, before } = require("node:test");

const BUYER = "b0000000-0000-4000-8000-000000000001";
const SELLER = "c0000000-0000-4000-8000-000000000002";
const OTHER = "d0000000-0000-4000-8000-000000000003";
const FAR_SELLER = "c0000000-0000-4000-8000-000000000004";
const NO_CITY_SELLER = "c0000000-0000-4000-8000-000000000005";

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
  create policy items_owner_update on public.nexgigs_shop_items for update
    using (seller_id = auth.uid()) with check (seller_id = auth.uid());
  grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;

  insert into public.nexgigs_profiles values
    ('${BUYER}', 'Bea', 'B', 'Milwaukee', 'WI'),
    ('${SELLER}', 'Sal', 'S', 'Oak Creek', 'WI'),
    ('${OTHER}', 'Oz', 'O', 'Milwaukee', 'WI'),
    ('${FAR_SELLER}', 'Fay', 'F', 'Madison', 'WI'),
    ('${NO_CITY_SELLER}', 'Nia', 'N', null, null);
`;

const CENTRES = [
  ["oak creek, wi", "place", "Oak Creek, WI", "WI", 42.8836, -87.8648],
  ["milwaukee, wi", "place", "Milwaukee, WI", "WI", 43.0633, -87.9667],
  ["madison, wi", "place", "Madison, WI", "WI", 43.0747, -89.3843],
  ["53154", "zip", "ZIP 53154", null, 42.8876, -87.9010],
  ["53202", "zip", "ZIP 53202", null, 43.0450, -87.8990],
  ["53703", "zip", "ZIP 53703", null, 43.0770, -89.3810],
];

const MIGRATIONS = ["20261201000000_shop_city_search.sql", "20261202000000_shop_order_ledger.sql"];
const FULFILLMENT = "20261203000000_shop_fulfillment.sql";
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

/** A product listing using the new settings. */
async function product(fields = {}) {
  const row = {
    id: nextId("e"), seller_id: SELLER, title: "Sourdough loaf", price: 12, listing_type: "product",
    pickup_enabled: true, local_delivery_enabled: false, delivery_radius_miles: null, delivery_fee_cents: 0,
    shipping_enabled: false, shipping_fee_cents: 0, stock_quantity: null, ...fields,
  };
  const cols = Object.keys(row);
  await service(
    `insert into public.nexgigs_shop_items (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
    cols.map((c) => row[c]));
  return row;
}

async function item(id) {
  return (await service("select * from public.nexgigs_shop_items where id = $1", [id])).rows[0];
}

const ADDRESS = {
  recipient_name: "Bea B", line1: "100 E Wisconsin Ave", line2: "Apt 4", city: "Milwaukee", state: "WI", postal_code: "53202",
};

async function checkout({
  listing, method = "pickup", quantity = 1, address = null, buyer = BUYER, key = nextId("f"), feeBps = 1000,
  listingType = listing.listing_type, priceCents = 1200,
}) {
  const lines = [{ item_id: listing.id, title: listing.title, listing_type: listingType, tier: null, unit_price_cents: priceCents, quantity }];
  const { rows: [{ r }] } = await service(
    "select public.nexgigs_shop_order_create($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb) as r",
    [buyer, listing.seller_id, key, method, feeBps, JSON.stringify(lines), address && JSON.stringify(address)]);
  return r;
}

async function apply(args) {
  const a = { event: newEvent(), type: "checkout.session.completed", action: "paid", session: null, pi: null,
    amount: null, currency: "usd", refunded: null, ...args };
  const { rows: [{ r }] } = await service(
    "select public.nexgigs_shop_order_apply_stripe_event($1, $2, $3, $4, $5, $6, $7, $8, $9, null) as r",
    [a.event, a.type, a.action, a.order, a.session, a.pi, a.amount, a.currency, a.refunded]);
  return r;
}

async function pay(created) {
  const result = await apply({ order: created.order_id, pi: `pi_${created.order_id.slice(0, 8)}`, amount: created.total_cents });
  assert.equal(result.outcome, "applied");
}

async function orderRow(id) {
  return (await service("select * from public.nexgigs_shop_orders where id = $1", [id])).rows[0];
}

async function savePickupSpot(seller = SELLER) {
  await as("authenticated", seller,
    `insert into public.nexgigs_seller_pickup_spots (seller_id, line1, city, state, postal_code, instructions)
     values ($1, '12 Hidden Ln', 'Oak Creek', 'WI', '53154', 'Side door, ring twice')
     on conflict (seller_id) do nothing`, [seller]);
}

const pickupSpotAs = async (userId, orderId) =>
  (await as("authenticated", userId, "select public.nexgigs_shop_order_pickup_spot($1) as s", [orderId])).rows[0].s;

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  for (const name of MIGRATIONS) await db.exec(migration(name));
  for (const c of CENTRES) {
    await db.query("insert into public.nexgigs_city_centres values ($1, $2, $3, $4, $5, $6)", c);
  }
  // Listings made by the old wizard, before this migration.
  await db.exec(`
    insert into public.nexgigs_shop_items (id, seller_id, title, price, listing_type, shipping_type, shipping_price, meetup_enabled) values
      ('a0000000-0000-4000-8000-000000000001', '${SELLER}', 'Pickup only', 5, 'product', 'none', 0, false),
      ('a0000000-0000-4000-8000-000000000002', '${SELLER}', 'Ships', 5, 'product', 'shipping', 4.99, false),
      ('a0000000-0000-4000-8000-000000000003', '${SELLER}', 'Ships or meetup', 5, 'product', 'both', 7.5, false),
      ('a0000000-0000-4000-8000-000000000004', '${SELLER}', 'Meetup', 5, 'product', 'meetup', null, true),
      ('a0000000-0000-4000-8000-000000000005', '${SELLER}', 'Lesson', 5, 'service', 'none', 0, false);
  `);
  await db.exec(migration(FULFILLMENT));
});

test("existing listings keep their pickup and shipping choices", async () => {
  const rows = (await service(
    "select title, pickup_enabled, shipping_enabled, shipping_fee_cents, local_delivery_enabled from public.nexgigs_shop_items where id::text like 'a0000000%' order by id")).rows;
  assert.deepEqual(rows.map((r) => [r.title, r.pickup_enabled, r.shipping_enabled, r.shipping_fee_cents, r.local_delivery_enabled]), [
    ["Pickup only", true, false, 0, false],
    ["Ships", false, true, 499, false],
    ["Ships or meetup", true, true, 750, false],
    ["Meetup", true, false, 0, false],
    ["Lesson", false, false, 0, false],
  ]);
});

test("the old fulfillment columns follow the new settings, so discovery stays right", async () => {
  const listing = await product({ pickup_enabled: false, local_delivery_enabled: true, delivery_radius_miles: 10 });
  let row = await item(listing.id);
  assert.deepEqual([row.shipping_type, row.meetup_enabled], ["none", false], "delivery-only reads as local");

  await as("authenticated", SELLER,
    "update public.nexgigs_shop_items set shipping_enabled = true, shipping_fee_cents = 650, pickup_enabled = true where id = $1",
    [listing.id]);
  row = await item(listing.id);
  assert.deepEqual([row.shipping_type, row.meetup_enabled, Number(row.shipping_price)], ["both", true, 6.5]);

  // A write that only sets the old columns updates the new ones.
  await service("update public.nexgigs_shop_items set shipping_type = 'shipping', meetup_enabled = false where id = $1", [listing.id]);
  row = await item(listing.id);
  assert.deepEqual([row.pickup_enabled, row.shipping_enabled, row.local_delivery_enabled], [false, true, true]);

  const { rows: [{ result }] } = await as("anon", null,
    "select public.nexgigs_search_shop_nearby(42.88, -87.86, 25, 'ships', null, null, 50) as result");
  assert.ok(result.items.some((r) => r.id === listing.id && r.reach === "ships"), "shows under ships-to-you");
});

test("listing settings reject an invalid delivery radius and other impossible values", async () => {
  const listing = await product();
  const update = (set) => service(`update public.nexgigs_shop_items set ${set} where id = $1`, [listing.id]);
  await rejects(update("local_delivery_enabled = true"), /delivery_needs_radius/);
  await rejects(update("local_delivery_enabled = true, delivery_radius_miles = 0"), /delivery_radius/);
  await rejects(update("local_delivery_enabled = true, delivery_radius_miles = 51"), /delivery_radius/);
  await rejects(update("delivery_fee_cents = -1"), /delivery_fee/);
  await rejects(update("shipping_fee_cents = 50001"), /shipping_fee/);
  await rejects(update("stock_quantity = -1"), /stock/);
  await rejects(
    service("update public.nexgigs_shop_items set pickup_enabled = true where id = 'a0000000-0000-4000-8000-000000000005'"),
    /products_only/);
  await rejects(update("pickup_enabled = false"), /product_has_method/);
  await update("local_delivery_enabled = true, delivery_radius_miles = 25");
  assert.equal((await item(listing.id)).delivery_radius_miles, 25);
});

test("pickup needs the seller's pickup spot, which the buyer sees only once paid", async () => {
  const listing = await product({ seller_id: OTHER });
  assert.deepEqual(await checkout({ listing, buyer: SELLER }), { error: "pickup_spot_missing" });

  await savePickupSpot();
  const mine = await product();
  const created = await checkout({ listing: mine });
  assert.equal(created.created, true);
  assert.equal(created.fulfillment_method, "pickup");
  assert.equal(created.total_cents, 1200);
  assert.equal(created.address, null, "pickup stores no buyer address");

  assert.equal(await pickupSpotAs(BUYER, created.order_id), null, "hidden before payment");
  assert.equal((await pickupSpotAs(SELLER, created.order_id)).line1, "12 Hidden Ln", "the seller sees their own spot");
  await pay(created);
  const spot = await pickupSpotAs(BUYER, created.order_id);
  assert.deepEqual(spot, { line1: "12 Hidden Ln", line2: null, city: "Oak Creek", state: "WI", postal_code: "53154", instructions: "Side door, ring twice" });
  assert.equal(await pickupSpotAs(OTHER, created.order_id), null, "another member never sees it");
  await rejects(as("anon", null, "select public.nexgigs_shop_order_pickup_spot($1)", [created.order_id]), /permission denied/);

  // The spot table itself is the seller's alone.
  assert.equal((await as("authenticated", BUYER, "select * from public.nexgigs_seller_pickup_spots")).rows.length, 0);
  assert.equal((await as("authenticated", SELLER, "select * from public.nexgigs_seller_pickup_spots")).rows.length, 1);
  await rejects(as("anon", null, "select * from public.nexgigs_seller_pickup_spots"), /permission denied/);
  await rejects(as("authenticated", BUYER,
    `insert into public.nexgigs_seller_pickup_spots (seller_id, line1, city, state, postal_code)
     values ($1, 'x', 'x', 'WI', '53154')`, [SELLER]), /row-level security/);

  await service("update public.nexgigs_shop_orders set needs_review = true where id = $1", [created.order_id]);
  assert.equal(await pickupSpotAs(BUYER, created.order_id), null, "not while the payment is under review");
  await service("update public.nexgigs_shop_orders set needs_review = false, dispute_status = 'lost' where id = $1", [created.order_id]);
  assert.equal(await pickupSpotAs(BUYER, created.order_id), null, "not once a dispute is lost");
  await service("update public.nexgigs_shop_orders set dispute_status = 'none' where id = $1", [created.order_id]);
  assert.ok(await pickupSpotAs(BUYER, created.order_id));

  await service("update public.nexgigs_shop_orders set payment_status = 'refunded', refunded_cents = total_cents where id = $1", [created.order_id]);
  assert.equal(await pickupSpotAs(BUYER, created.order_id), null, "not after a full refund");
});

test("anyone can ask whether a seller offers pickup, never where", async () => {
  await savePickupSpot();
  const has = async (role, seller) =>
    (await as(role, null, "select public.nexgigs_seller_has_pickup_spot($1) as v", [seller])).rows[0].v;
  assert.equal(await has("anon", SELLER), true);
  assert.equal(await has("authenticated", FAR_SELLER), false);
});

test("local delivery is checked against the radius from the seller's city centre", async () => {
  const listing = await product({ pickup_enabled: false, local_delivery_enabled: true, delivery_radius_miles: 15, delivery_fee_cents: 500 });

  const within = await checkout({ listing, method: "local_delivery", address: ADDRESS });
  assert.equal(within.created, true, "53202 is about 11 miles from Oak Creek");
  assert.equal(within.delivery_cents, 500);
  assert.equal(within.total_cents, 1700);
  assert.equal(within.platform_fee_cents, 120, "the fee is on the item price, not the delivery charge");
  assert.deepEqual(within.address, { ...ADDRESS });

  const madison = { ...ADDRESS, city: "Madison", postal_code: "53703" };
  assert.deepEqual(await checkout({ listing, method: "local_delivery", address: madison }), { error: "outside_delivery_area" });
  // An unknown ZIP falls back to the city; neither known means no guess.
  const byCity = await checkout({ listing, method: "local_delivery", address: { ...ADDRESS, postal_code: "53299" } });
  assert.equal(byCity.created, true);
  assert.deepEqual(await checkout({ listing, method: "local_delivery", address: { ...ADDRESS, city: "Nowhere", postal_code: "53299" } }),
    { error: "delivery_area_unknown" });

  const placeless = await product({ seller_id: NO_CITY_SELLER, pickup_enabled: false, local_delivery_enabled: true, delivery_radius_miles: 50 });
  assert.deepEqual(await checkout({ listing: placeless, method: "local_delivery", address: ADDRESS }), { error: "delivery_area_unknown" });

  assert.deepEqual(await checkout({ listing, method: "local_delivery" }), { error: "address_required" });
  assert.deepEqual(await checkout({ listing, method: "pickup" }), { error: "method_unavailable" });
});

test("shipping charges the flat rate and only to US addresses", async () => {
  const listing = await product({ pickup_enabled: false, shipping_enabled: true, shipping_fee_cents: 899, seller_id: FAR_SELLER });
  const created = await checkout({ listing, method: "shipping", quantity: 3, address: ADDRESS });
  assert.equal(created.created, true);
  assert.equal(created.subtotal_cents, 3600);
  assert.equal(created.shipping_cents, 899, "one flat rate per order");
  assert.equal(created.total_cents, 4499);
  assert.equal(created.platform_fee_cents, 360);
  assert.deepEqual(created.lines, [{ title: "Sourdough loaf", tier: null, unit_price_cents: 1200, quantity: 3 }]);

  for (const bad of [{ state: "PR" }, { state: "ZZ" }, { postal_code: "5320" }, { postal_code: "ABCDE" }, { line1: "  " }, { recipient_name: "" }]) {
    assert.deepEqual(await checkout({ listing, method: "shipping", address: { ...ADDRESS, ...bad } }), { error: "invalid_address" }, JSON.stringify(bad));
  }
  const lower = await checkout({ listing, method: "shipping", address: { ...ADDRESS, state: " wi ", line2: "" } });
  assert.deepEqual([lower.address.state, lower.address.line2], ["WI", null], "state upper-cased, blank second line dropped");

  assert.deepEqual(await checkout({ listing, method: "shipping", quantity: 11, address: ADDRESS }), { error: "invalid_quantity" });
  assert.deepEqual(await checkout({ listing, method: "shipping", quantity: 0, address: ADDRESS }), { error: "invalid_quantity" });
  assert.deepEqual(await checkout({ listing, method: "local_delivery", address: ADDRESS }), { error: "method_unavailable" });
});

test("services and digital listings keep their own method and a quantity of one", async () => {
  const lesson = { id: "a0000000-0000-4000-8000-000000000005", seller_id: SELLER, title: "Lesson", listing_type: "service" };
  assert.equal((await checkout({ listing: lesson, method: "service", address: ADDRESS })).created, true);
  assert.equal((await checkout({ listing: lesson, method: "service", address: ADDRESS })).address, null, "never stores an address");
  assert.deepEqual(await checkout({ listing: lesson, method: "shipping", address: ADDRESS }), { error: "method_unavailable" });
  assert.deepEqual(await checkout({ listing: lesson, method: "service", quantity: 2 }), { error: "invalid_quantity" });
  assert.deepEqual(await checkout({ listing: lesson, method: "service", listingType: "product" }), { error: "listing_unavailable" });

  const inactive = await product({ is_active: false });
  assert.deepEqual(await checkout({ listing: inactive }), { error: "listing_unavailable" });
  assert.deepEqual(await checkout({ listing: { ...lesson, seller_id: OTHER } }), { error: "listing_unavailable" });
});

test("stock is held at checkout, blocks overselling, and returns when the order closes unpaid", async () => {
  await savePickupSpot();
  const listing = await product({ stock_quantity: 2 });

  const first = await checkout({ listing, quantity: 2 });
  assert.equal(first.created, true);
  assert.equal((await item(listing.id)).stock_quantity, 0);
  assert.equal((await checkout({ listing, buyer: OTHER })).error, "out_of_stock");

  // A repeat of the same request doesn't take stock twice.
  const key = nextId("f");
  const more = await product({ stock_quantity: 5 });
  await checkout({ listing: more, key, quantity: 2 });
  const again = await checkout({ listing: more, key, quantity: 2 });
  assert.equal(again.created, false);
  assert.equal(again.matches, true);
  assert.equal((await item(more.id)).stock_quantity, 3);
  assert.equal((await checkout({ listing: more, key, quantity: 1 })).matches, false);

  // Checkout expired: the units go back.
  assert.equal((await apply({ action: "expired", type: "checkout.session.expired", order: first.order_id })).outcome, "applied");
  assert.equal((await item(listing.id)).stock_quantity, 2);
  const lines = (await service("select stock_taken from public.nexgigs_shop_order_lines where order_id = $1", [first.order_id])).rows;
  assert.deepEqual(lines, [{ stock_taken: 0 }]);
  // A later expiry or failure event changes nothing.
  await apply({ action: "payment_failed", type: "checkout.session.async_payment_failed", order: first.order_id });
  assert.equal((await item(listing.id)).stock_quantity, 2);

  // Cancelled before Stripe was reached: the units go back too.
  const unstarted = await checkout({ listing });
  assert.equal((await item(listing.id)).stock_quantity, 1);
  await service("select public.nexgigs_shop_order_cancel_unstarted($1, 'test')", [unstarted.order_id]);
  assert.equal((await item(listing.id)).stock_quantity, 2);

  // Paid, then refunded: stock stays sold.
  const sold = await checkout({ listing });
  await pay(sold);
  await apply({ action: "refund", type: "charge.refunded", order: null, pi: `pi_${sold.order_id.slice(0, 8)}`, refunded: sold.total_cents });
  assert.equal((await orderRow(sold.order_id)).payment_status, "refunded");
  assert.equal((await item(listing.id)).stock_quantity, 1);
});

test("a payment after the order closed takes stock again, or flags the order when it's gone", async () => {
  await savePickupSpot();
  const listing = await product({ stock_quantity: 1 });
  const late = await checkout({ listing });
  await apply({ action: "expired", type: "checkout.session.expired", order: late.order_id });
  assert.equal((await item(listing.id)).stock_quantity, 1);
  await pay(late);
  assert.equal((await item(listing.id)).stock_quantity, 0);
  assert.equal((await orderRow(late.order_id)).needs_review, false);

  const scarce = await product({ stock_quantity: 1 });
  const closed = await checkout({ listing: scarce });
  await apply({ action: "expired", type: "checkout.session.expired", order: closed.order_id });
  const winner = await checkout({ listing: scarce, buyer: OTHER });
  assert.equal(winner.created, true);
  await pay(closed);
  const row = await orderRow(closed.order_id);
  assert.equal(row.payment_status, "paid", "Stripe collected the money");
  assert.equal(row.needs_review, true, "but the unit went to someone else");
  assert.equal((await item(scarce.id)).stock_quantity, 0, "never negative");
  const events = (await service("select event from public.nexgigs_shop_order_events where order_id = $1 order by id", [closed.order_id])).rows;
  assert.ok(events.some((e) => e.event === "stock_short"));
});

test("a delivery-and-shipping listing without pickup still counts as local for discovery", async () => {
  const listing = await product({
    pickup_enabled: false, local_delivery_enabled: true, delivery_radius_miles: 10, shipping_enabled: true, shipping_fee_cents: 500,
  });
  const row = await item(listing.id);
  assert.equal(row.shipping_type, "both");
  assert.equal(row.meetup_enabled, false);
  assert.equal(row.pickup_enabled, false, "the legacy mapping never turns pickup on");

  const shipsOnly = await product({ pickup_enabled: false, shipping_enabled: true });
  assert.equal((await item(shipsOnly.id)).shipping_type, "shipping");
});

test("the listing page can release abandoned holds, so stale holds never look sold out", async () => {
  await savePickupSpot();
  const listing = await product({ stock_quantity: 1 });
  const abandoned = await checkout({ listing });
  const release = async (role) =>
    (await as(role, null, "select public.nexgigs_shop_release_stale_holds($1) as v", [listing.id])).rows[0].v;
  assert.equal(await release("anon"), 0, "a live hold stays");
  await service("update public.nexgigs_shop_orders set checkout_expires_at = now() - interval '11 minutes' where id = $1", [abandoned.order_id]);
  assert.equal(await release("anon"), 1);
  assert.equal((await orderRow(abandoned.order_id)).payment_status, "expired");
  assert.equal(await release("authenticated"), 1, "a second call changes nothing");
});

test("a checkout abandoned without any Stripe event gives its stock back once well past expiry", async () => {
  await savePickupSpot();
  const listing = await product({ stock_quantity: 1 });
  const abandoned = await checkout({ listing });
  assert.equal((await checkout({ listing, buyer: OTHER })).error, "out_of_stock", "still within its hour");

  await service("update public.nexgigs_shop_orders set checkout_expires_at = now() - interval '11 minutes' where id = $1", [abandoned.order_id]);
  const next = await checkout({ listing, buyer: OTHER });
  assert.equal(next.created, true);
  assert.equal((await orderRow(abandoned.order_id)).payment_status, "expired");
  assert.equal((await item(listing.id)).stock_quantity, 0);
});

test("untracked stock never runs out", async () => {
  await savePickupSpot();
  const listing = await product({ stock_quantity: null });
  for (let i = 0; i < 3; i += 1) assert.equal((await checkout({ listing, quantity: 10 })).created, true);
  assert.equal((await item(listing.id)).stock_quantity, null);
});

test("a delivery address is visible only to its buyer, and to the seller once paid", async () => {
  const listing = await product({ pickup_enabled: false, shipping_enabled: true, shipping_fee_cents: 500 });
  const created = await checkout({ listing, method: "shipping", address: ADDRESS });
  const read = async (userId) => (await as("authenticated", userId,
    "select line1 from public.nexgigs_shop_order_addresses where order_id = $1", [created.order_id])).rows;

  assert.deepEqual(await read(BUYER), [{ line1: ADDRESS.line1 }]);
  assert.deepEqual(await read(OTHER), [], "another buyer never sees it");
  assert.deepEqual(await read(SELLER), [], "the seller waits for payment");
  await rejects(as("anon", null, "select * from public.nexgigs_shop_order_addresses"), /permission denied/);
  await rejects(as("authenticated", BUYER,
    "update public.nexgigs_shop_order_addresses set line1 = 'x' where order_id = $1", [created.order_id]), /permission denied/);

  await pay(created);
  assert.deepEqual(await read(SELLER), [{ line1: ADDRESS.line1 }]);
  assert.deepEqual(await read(OTHER), []);

  await service("update public.nexgigs_shop_orders set needs_review = true where id = $1", [created.order_id]);
  assert.deepEqual(await read(SELLER), [], "hidden from the seller while under review");
  await service("update public.nexgigs_shop_orders set needs_review = false, payment_status = 'refunded', refunded_cents = total_cents where id = $1", [created.order_id]);
  assert.deepEqual(await read(SELLER), [], "hidden from the seller after a full refund");
  assert.deepEqual(await read(BUYER), [{ line1: ADDRESS.line1 }], "the buyer keeps their own record");
});

test("a new checkout replaces the buyer's earlier unpaid ones for that item", async () => {
  await savePickupSpot();
  const listing = await product({ stock_quantity: 2 });
  const first = await checkout({ listing, quantity: 2 });
  await service("select public.nexgigs_shop_order_attach_checkout($1, 'cs_test_first')", [first.order_id]);
  assert.equal((await item(listing.id)).stock_quantity, 0);

  // Went back and chose one instead: the first hold is released, not doubled.
  const second = await checkout({ listing, quantity: 1 });
  assert.equal(second.created, true);
  assert.deepEqual(second.superseded_session_ids, ["cs_test_first"]);
  assert.equal((await orderRow(first.order_id)).payment_status, "cancelled");
  assert.equal((await item(listing.id)).stock_quantity, 1);

  // Another buyer's checkout is never touched.
  const theirs = await checkout({ listing, buyer: OTHER });
  assert.deepEqual(theirs.superseded_session_ids, []);
  assert.equal((await orderRow(second.order_id)).payment_status, "awaiting_payment");

  // A retry of the same request replays, even for the last unit.
  const lastKey = nextId("f");
  const last = await product({ stock_quantity: 1 });
  assert.equal((await checkout({ listing: last, key: lastKey })).created, true);
  const replay = await checkout({ listing: last, key: lastKey });
  assert.equal(replay.created, false);
  assert.equal(replay.matches, true);
  assert.equal((await orderRow(replay.order_id)).payment_status, "awaiting_payment");
});

test("a late payment only takes stock for lines that held stock", async () => {
  await savePickupSpot();
  const listing = await product({ stock_quantity: null });
  const order = await checkout({ listing });
  await apply({ action: "expired", type: "checkout.session.expired", order: order.order_id });
  // The seller starts counting stock afterwards.
  await service("update public.nexgigs_shop_items set stock_quantity = 3 where id = $1", [listing.id]);
  await pay(order);
  assert.equal((await item(listing.id)).stock_quantity, 3);
  assert.equal((await orderRow(order.order_id)).needs_review, false);
});

test("browsers cannot call the checkout function", async () => {
  await rejects(as("authenticated", BUYER,
    "select public.nexgigs_shop_order_create($1, $2, $3, 'pickup', 0, '[]'::jsonb, null)",
    [BUYER, SELLER, nextId("f")]), /permission denied/);
});
