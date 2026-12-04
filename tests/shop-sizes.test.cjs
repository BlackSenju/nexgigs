// Sizes on a product listing, each with its own stock (Warm Rebel's S-XXL
// hoodies, Dec 3). Runs the shop migrations in PGlite, then the sizes
// migration, and checks stock per size through the same SQL functions the
// checkout route and the seller's settings page call.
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
  listingType = listing.listing_type, priceCents = 1200, size,
}) {
  const lines = [{ item_id: listing.id, title: listing.title, listing_type: listingType, tier: null, unit_price_cents: priceCents, quantity, ...(size === undefined ? {} : { size }) }];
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

const SIZES = "20261219000000_shop_item_sizes.sql";

const sized = (stocks) => Object.entries(stocks).map(([label, stock]) => ({ label, stock }));
const stockOf = async (id) => {
  const row = await item(id);
  return { total: row.stock_quantity, sizes: Object.fromEntries((row.size_options ?? []).map((s) => [s.label, s.stock])) };
};
const setSizesAs = async (userId, id, expected, sizes) => (await as("authenticated", userId,
  "select public.nexgigs_shop_item_set_sizes($1, $2::jsonb, $3::jsonb) as ok",
  [id, expected && JSON.stringify(expected), sizes && JSON.stringify(sizes)])).rows[0].ok;

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  for (const name of MIGRATIONS) await db.exec(migration(name));
  for (const c of CENTRES) {
    await db.query("insert into public.nexgigs_city_centres values ($1, $2, $3, $4, $5, $6)", c);
  }
  await db.exec(migration(FULFILLMENT));
  await db.exec(migration(SIZES));
  // Safe to run again, like the other release migrations.
  await db.exec(migration(SIZES));
  await savePickupSpot();
});

test("a listing's total stock is the sum of its sizes, or untracked when its sizes are", async () => {
  const hoodie = await product({ size_options: JSON.stringify(sized({ S: 2, M: 3, L: 0 })), stock_quantity: 99 });
  assert.deepEqual(await stockOf(hoodie.id), { total: 5, sizes: { S: 2, M: 3, L: 0 } }, "a written total is replaced by the sum");

  const madeToOrder = await product({ size_options: JSON.stringify(sized({ S: null, M: null })), stock_quantity: 4 });
  assert.equal((await item(madeToOrder.id)).stock_quantity, null);

  const plain = await product({ stock_quantity: 7 });
  assert.deepEqual(await stockOf(plain.id), { total: 7, sizes: {} }, "listings without sizes keep their own stock");
});

test("size lists the checkout can't trust are refused", async () => {
  for (const [why, sizes] of [
    ["no sizes", []],
    ["more than 12", Array.from({ length: 13 }, (_, i) => ({ label: `S${i}`, stock: 1 }))],
    ["the same size twice", [{ label: "M", stock: 1 }, { label: "m", stock: 2 }]],
    ["a blank label", [{ label: " ", stock: 1 }]],
    ["a long label", [{ label: "Extra extra large", stock: 1 }]],
    ["spaces around a label", [{ label: " M", stock: 1 }]],
    ["some sizes tracked, some not", [{ label: "S", stock: 1 }, { label: "M", stock: null }]],
    ["negative stock", [{ label: "S", stock: -1 }]],
    ["part units", [{ label: "S", stock: 1.5 }]],
    ["stock as text", [{ label: "S", stock: "3" }]],
    ["no stock key", [{ label: "S" }]],
    ["not a list", { label: "S", stock: 1 }],
  ]) {
    await rejects(product({ size_options: JSON.stringify(sizes) }), /size_options|check constraint/i, why);
  }
  await rejects(product({ listing_type: "service", pickup_enabled: false, size_options: JSON.stringify(sized({ S: 1 })) }),
    /check constraint/i);
});

test("a checkout takes stock from the size bought, and needs a size the listing has", async () => {
  const hoodie = await product({ size_options: JSON.stringify(sized({ S: 1, M: 2 })) });

  assert.equal((await checkout({ listing: hoodie })).error, "size_required");
  assert.equal((await checkout({ listing: hoodie, size: "XL" })).error, "size_unavailable");
  assert.equal((await checkout({ listing: hoodie, size: "M", quantity: 3 })).error, "out_of_stock");

  const medium = await checkout({ listing: hoodie, size: "M", quantity: 2 });
  assert.equal(medium.created, true);
  assert.deepEqual(medium.lines.map((l) => [l.title, l.size, l.quantity]), [["Sourdough loaf", "M", 2]]);
  assert.deepEqual(await stockOf(hoodie.id), { total: 1, sizes: { S: 1, M: 0 } });
  const line = (await service("select size_label, stock_taken, stock_tracked from public.nexgigs_shop_order_lines where order_id = $1", [medium.order_id])).rows[0];
  assert.deepEqual(line, { size_label: "M", stock_taken: 2, stock_tracked: true });

  assert.equal((await checkout({ listing: hoodie, size: "M", buyer: OTHER })).error, "out_of_stock", "M is gone");
  assert.equal((await checkout({ listing: hoodie, size: "S", buyer: OTHER })).created, true, "S is still there");
  assert.deepEqual(await stockOf(hoodie.id), { total: 0, sizes: { S: 0, M: 0 } });

  const plain = await product({ stock_quantity: 3 });
  assert.equal((await checkout({ listing: plain, size: "M" })).error, "size_unavailable", "a listing without sizes takes none");
});

test("a size is matched exactly, and untracked sizes sell without limit", async () => {
  const tee = await product({ size_options: JSON.stringify(sized({ S: null, M: null })) });
  assert.equal((await checkout({ listing: tee, size: "m" })).error, "size_unavailable");
  const order = await checkout({ listing: tee, size: "M", quantity: 10 });
  assert.equal(order.created, true);
  assert.deepEqual(await stockOf(tee.id), { total: null, sizes: { S: null, M: null } });
});

test("units go back to their size when a checkout ends unpaid", async () => {
  const hoodie = await product({ size_options: JSON.stringify(sized({ S: 1, M: 1 })) });
  const first = await checkout({ listing: hoodie, size: "S" });
  assert.deepEqual((await stockOf(hoodie.id)).sizes, { S: 0, M: 1 });
  assert.equal((await apply({ action: "expired", type: "checkout.session.expired", order: first.order_id })).outcome, "applied");
  assert.deepEqual(await stockOf(hoodie.id), { total: 2, sizes: { S: 1, M: 1 } });

  // A new checkout for the item replaces the buyer's unpaid one, and its
  // units go back first, even when the buyer switches size.
  const again = await checkout({ listing: hoodie, size: "S" });
  const switched = await checkout({ listing: hoodie, size: "M" });
  assert.equal(switched.created, true);
  assert.equal((await orderRow(again.order_id)).payment_status, "cancelled");
  assert.deepEqual((await stockOf(hoodie.id)).sizes, { S: 1, M: 0 });

  // A size the seller has since removed: nothing to give back to.
  const dropped = await product({ size_options: JSON.stringify(sized({ S: 1, XL: 1 })) });
  const held = await checkout({ listing: dropped, size: "XL" });
  await service("update public.nexgigs_shop_items set size_options = $2::jsonb where id = $1", [dropped.id, JSON.stringify(sized({ S: 1 }))]);
  await apply({ action: "expired", type: "checkout.session.expired", order: held.order_id });
  assert.deepEqual(await stockOf(dropped.id), { total: 1, sizes: { S: 1 } });
});

test("a payment after the order closed takes its size again, or flags the order when it's gone", async () => {
  const hoodie = await product({ size_options: JSON.stringify(sized({ S: 1, M: 5 })) });
  const late = await checkout({ listing: hoodie, size: "S" });
  await apply({ action: "expired", type: "checkout.session.expired", order: late.order_id });
  await pay(late);
  assert.deepEqual((await stockOf(hoodie.id)).sizes, { S: 0, M: 5 });
  assert.equal((await orderRow(late.order_id)).needs_review, false);

  const scarce = await product({ size_options: JSON.stringify(sized({ S: 1, M: 5 })) });
  const closed = await checkout({ listing: scarce, size: "S" });
  await apply({ action: "expired", type: "checkout.session.expired", order: closed.order_id });
  assert.equal((await checkout({ listing: scarce, size: "S", buyer: OTHER })).created, true);
  await pay(closed);
  assert.equal((await orderRow(closed.order_id)).needs_review, true, "S sold to someone else meanwhile");
  assert.deepEqual((await stockOf(scarce.id)).sizes, { S: 0, M: 5 }, "M is never taken instead");
});

test("a repeated request must be for the same size", async () => {
  const hoodie = await product({ size_options: JSON.stringify(sized({ S: 3, M: 3 })) });
  const key = nextId("f");
  const first = await checkout({ listing: hoodie, size: "S", key });
  assert.equal(first.matches, true);
  const repeat = await checkout({ listing: hoodie, size: "S", key });
  assert.deepEqual([repeat.created, repeat.matches, repeat.order_id], [false, true, first.order_id]);
  const other = await checkout({ listing: hoodie, size: "M", key });
  assert.deepEqual([other.created, other.matches], [false, false]);
  assert.deepEqual((await stockOf(hoodie.id)).sizes, { S: 2, M: 3 }, "held once");
});

test("the seller changes sizes only on their own listing, and only from what they last saw", async () => {
  const hoodie = await product({ size_options: JSON.stringify(sized({ S: 2, M: 2 })) });
  const seen = sized({ S: 2, M: 2 });

  assert.equal(await setSizesAs(OTHER, hoodie.id, seen, sized({ S: 50 })), "stale", "not their listing");
  assert.equal(await setSizesAs(SELLER, hoodie.id, sized({ S: 9 }), sized({ S: 50 })), "stale", "stale view");
  assert.deepEqual((await stockOf(hoodie.id)).sizes, { S: 2, M: 2 });

  assert.equal(await setSizesAs(SELLER, hoodie.id, seen, sized({ S: 2, M: 4, L: 1 })), "saved");
  assert.deepEqual(await stockOf(hoodie.id), { total: 7, sizes: { S: 2, M: 4, L: 1 } });

  // A sale between loading and saving makes the save fail, not undo the sale.
  const loaded = sized({ S: 2, M: 4, L: 1 });
  const hold = await checkout({ listing: hoodie, size: "L" });
  assert.equal(await setSizesAs(SELLER, hoodie.id, loaded, sized({ S: 2, M: 4, L: 3 })), "stale");
  assert.deepEqual((await stockOf(hoodie.id)).sizes, { S: 2, M: 4, L: 0 });

  // L is held by an unpaid checkout: renaming or removing it would lose that unit.
  const now = sized({ S: 2, M: 4, L: 0 });
  assert.equal(await setSizesAs(SELLER, hoodie.id, now, sized({ S: 2, M: 4, Large: 0 })), "held");
  assert.equal(await setSizesAs(SELLER, hoodie.id, now, sized({ S: 2, M: 4 })), "held");
  assert.equal(await setSizesAs(SELLER, hoodie.id, now, sized({ S: 2, M: 5, L: 0 })), "saved", "other changes are fine");
  await apply({ action: "expired", type: "checkout.session.expired", order: hold.order_id });
  assert.deepEqual((await stockOf(hoodie.id)).sizes, { S: 2, M: 5, L: 1 }, "the unit went back to L");

  // Turning sizes off keeps the total as the listing's own stock.
  assert.equal(await setSizesAs(SELLER, hoodie.id, sized({ S: 2, M: 5, L: 1 }), null), "saved");
  assert.deepEqual(await stockOf(hoodie.id), { total: 8, sizes: {} });
  // Back on, but not while a checkout holds units of the listing itself.
  const plainHold = await checkout({ listing: hoodie });
  assert.equal(await setSizesAs(SELLER, hoodie.id, null, sized({ M: 1 })), "held");
  await apply({ action: "expired", type: "checkout.session.expired", order: plainHold.order_id });
  assert.equal(await setSizesAs(SELLER, hoodie.id, null, sized({ M: 1 })), "saved");
  assert.deepEqual(await stockOf(hoodie.id), { total: 1, sizes: { M: 1 } });

  // The total is the listing's stock, so it has the same 100,000 limit.
  await rejects(setSizesAs(SELLER, hoodie.id, sized({ M: 1 }), sized({ S: 60000, M: 50000 })), /check constraint/i);

  await rejects(setSizesAs(SELLER, hoodie.id, sized({ M: 1 }), sized({ M: 1, m: 1 })), /check constraint/i);

  for (const fn of ["nexgigs_shop_item_set_sizes($1, null, null)", "nexgigs_shop_item_has_stranded_holds($1, null)"]) {
    const anonymous = await as("anon", null, `select public.${fn} as ok`, [hoodie.id])
      .then(() => "ran", (error) => String(error.message));
    assert.match(anonymous, /permission denied/i, `signed-out visitors can't call ${fn}`);
  }
  assert.equal((await as("authenticated", OTHER, "select public.nexgigs_shop_item_has_stranded_holds($1, '[]'::jsonb) as h", [hoodie.id])).rows[0].h,
    false, "another seller learns nothing about this listing's checkouts");
});
