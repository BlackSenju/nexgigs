// Runs the real city-search migration in PGlite with stand-in listing and
// profile tables (those were created in the Supabase dashboard, not in
// migrations), then checks the SQL search as the anon role. A parity test
// checks the SQL rules agree with the TypeScript rules used without a location.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test, before } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");
const { placeKey } = require("../scripts/gazetteer.cjs");

function load(relativePath, resolveImport = require) {
  const { outputText } = ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(resolveImport, exports);
  return exports;
}

const rules = load("src/lib/shop-discovery.ts");
const { calculateDistance } = load("src/lib/distance.ts");

const SETUP = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create table public.nexgigs_profiles (
    id uuid primary key, first_name text, last_initial text, city text, state text,
    latitude double precision, longitude double precision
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
  grant usage on schema public to anon, authenticated, service_role;
  grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
`;

// City centres, as the Gazetteer loader would write them.
const CENTRES = [
  ["oak creek, wi", "place", "Oak Creek, WI", "WI", 42.8836, -87.8648],
  ["milwaukee, wi", "place", "Milwaukee, WI", "WI", 43.0633, -87.9667],
  ["franklin, wi", "place", "Franklin, WI", "WI", 42.8886, -88.0384],
  ["st francis, wi", "place", "St. Francis, WI", "WI", 42.9675, -87.8773],
  ["madison, wi", "place", "Madison, WI", "WI", 43.0747, -89.3843],
  ["springfield, il", "place", "Springfield, IL", "IL", 39.7817, -89.6501],
  ["springfield, mo", "place", "Springfield, MO", "MO", 37.2090, -93.2923],
  ["franklin, tn", "place", "Franklin, TN", "TN", 35.9251, -86.8689],
  ["canon city, co", "place", "Cañon City, CO", "CO", 38.4419, -105.2209],
  ["53154", "zip", "ZIP 53154", null, 42.8876, -87.9010],
];
const ORIGIN = { latitude: 42.88, longitude: -87.86 }; // Oak Creek, rounded

const SELLERS = {
  oak: ["a0000000-0000-4000-8000-000000000001", "Oak Creek", "WI"],
  mke: ["a0000000-0000-4000-8000-000000000002", "Milwaukee", "WI"],
  sf: ["a0000000-0000-4000-8000-000000000003", "Saint  Francis", "wi"],
  madison: ["a0000000-0000-4000-8000-000000000004", "Madison", "WI"],
  noState: ["a0000000-0000-4000-8000-000000000005", "Oak Creek", null],
  unknown: ["a0000000-0000-4000-8000-000000000006", "Bay View", "WI"],
};

let db;
let seq = 0;

async function as(role, sql, params) {
  await db.exec(`set role ${role};`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec("reset role;");
  }
}

async function rejects(promise, pattern) {
  await assert.rejects(promise, (error) => { assert.match(String(error.message), pattern); return true; });
}

async function addItem(seller, fields = {}) {
  seq += 1;
  const id = `b0000000-0000-4000-8000-${String(seq).padStart(12, "0")}`;
  const row = {
    title: `Item ${seq}`, description: null, price: 10, listing_type: "product",
    shipping_type: "none", shipping_price: 0, meetup_enabled: false, session_format: null,
    is_active: true, created_at: new Date(Date.UTC(2026, 9, 1) + seq * 60000).toISOString(),
    ...fields,
  };
  await db.query(
    `insert into public.nexgigs_shop_items
       (id, seller_id, title, description, price, listing_type, shipping_type, shipping_price,
        meetup_enabled, session_format, is_active, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [id, SELLERS[seller][0], row.title, row.description, row.price, row.listing_type, row.shipping_type,
      row.shipping_price, row.meetup_enabled, row.session_format, row.is_active, row.created_at],
  );
  return { id, ...row, seller };
}

async function search(args = {}, role = "anon") {
  const p = { latitude: ORIGIN.latitude, longitude: ORIGIN.longitude, radius: 25, fulfillment: "any",
    listingType: null, search: null, limit: 50, ...args };
  const { rows } = await as(role,
    "select public.nexgigs_search_shop_nearby($1, $2, $3, $4, $5, $6, $7) as result",
    [p.latitude, p.longitude, p.radius, p.fulfillment, p.listingType, p.search, p.limit]);
  return rows[0].result;
}

async function resetItems() {
  await db.exec("delete from public.nexgigs_shop_items;");
}

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  await db.exec(readFileSync(resolve(__dirname, "../supabase/migrations/20261201000000_shop_city_search.sql"), "utf8"));
  for (const c of CENTRES) {
    await db.query(
      "insert into public.nexgigs_city_centres (place_key, kind, label, state, latitude, longitude) values ($1,$2,$3,$4,$5,$6)", c);
  }
  for (const [id, city, state] of Object.values(SELLERS)) {
    await db.query(
      "insert into public.nexgigs_profiles (id, first_name, last_initial, city, state, latitude, longitude) values ($1,'Sam','K',$2,$3, 42.123456, -87.654321)",
      [id, city, state]);
  }
});

test("an older nearby listing is found even behind 100+ newer far ones", async () => {
  await resetItems();
  const nearby = await addItem("oak", { title: "Oak Creek cookies" });
  for (let i = 0; i < 105; i += 1) await addItem("madison", { title: `Madison pickup ${i}` });
  const result = await search();
  assert.deepEqual(result.items.map((x) => x.id), [nearby.id]);
  assert.equal(result.items[0].reach, "local");
  assert.equal(result.items[0].distance_miles, 1);
});

test("results never include seller or centre coordinates", async () => {
  await resetItems();
  await addItem("oak");
  const json = JSON.stringify(await search());
  assert.doesNotMatch(json, /latitude|longitude|42\.12|87\.65|42\.88|87\.86/);
});

test("nearby local first by distance, then shipping, then online; far pickup hidden", async () => {
  await resetItems();
  const online = await addItem("madison", { listing_type: "digital" });
  const farShips = await addItem("madison", { shipping_type: "shipping", shipping_price: 5 });
  await addItem("madison"); // far pickup only: hidden
  const mke = await addItem("mke");
  const oak = await addItem("oak");
  const sf = await addItem("sf", { listing_type: "service", session_format: "in_person" });
  const result = await search();
  assert.deepEqual(result.items.map((x) => x.id), [oak.id, sf.id, mke.id, farShips.id, online.id]);
  const ships = result.items.find((x) => x.id === farShips.id);
  assert.equal(ships.reach, "ships");
  assert.equal(ships.nearby, false);
  assert.equal(ships.distance_miles, null);
  assert.equal(Number(ships.shipping_price), 5);
  assert.equal(result.items.find((x) => x.id === oak.id).shipping_price, null);
});

test("'Saint Francis' and 'St. Francis' are the same place", async () => {
  assert.equal(placeKey("Saint  Francis", "wi"), "st francis, wi");
  const { rows } = await db.query("select public.nexgigs_place_key('St. Francis', 'WI') as k");
  assert.equal(rows[0].k, "st francis, wi");
});

test("sellers without a state or with an unknown city are counted as unplaced", async () => {
  await resetItems();
  await addItem("noState");
  await addItem("unknown");
  await addItem("unknown", { shipping_type: "shipping" });
  await addItem("unknown", { shipping_type: "both" }); // pickup or ship: still shown by shipping
  const result = await search();
  assert.equal(result.items.length, 2, "only the listings that ship show");
  assert.equal(result.unplaced_local, 2, "listings still shown don't count as hidden");
  assert.equal(result.centres_loaded, true);
  assert.equal((await search({ fulfillment: "ships" })).unplaced_local, 0);
});

test("inactive listings stay hidden: RLS still applies to the caller", async () => {
  await resetItems();
  await addItem("oak", { is_active: false });
  assert.deepEqual((await search()).items, []);
});

test("search text matches literally, wildcards included", async () => {
  await resetItems();
  const pct = await addItem("oak", { title: "100% cotton tee" });
  await addItem("oak", { title: "Cotton tote" });
  assert.deepEqual((await search({ search: "100%" })).items.map((x) => x.id), [pct.id]);
  assert.deepEqual((await search({ search: "%" })).items.map((x) => x.id), [pct.id]);
  assert.equal((await search({ search: "_" })).items.length, 0);
});

test("rejects radius, filter and location values outside the allowed set", async () => {
  await rejects(search({ radius: 7 }), /invalid radius/);
  await rejects(search({ fulfillment: "delivery" }), /invalid fulfillment/);
  await rejects(search({ latitude: 95 }), /invalid location/);
});

test("the result limit is capped at 100", async () => {
  await resetItems();
  for (let i = 0; i < 105; i += 1) await addItem("oak");
  assert.equal((await search({ limit: 1000 })).items.length, 100);
});

test("clients can read city centres but never change them", async () => {
  const { rows } = await as("anon", "select count(*)::int as n from public.nexgigs_city_centres");
  assert.equal(rows[0].n, CENTRES.length);
  await rejects(as("anon",
    "insert into public.nexgigs_city_centres values ('x, wi','place','X, WI','WI',1,1)"), /permission denied|row-level security/);
  await rejects(as("authenticated",
    "update public.nexgigs_city_centres set latitude = 0 where place_key = 'madison, wi'"), /permission denied/);
  const after = await db.query("select latitude from public.nexgigs_city_centres where place_key = 'madison, wi'");
  assert.equal(after.rows[0].latitude, 43.0747);
});

test("find_place resolves ZIPs, 'City, ST', 'City ST' and unambiguous bare names", async () => {
  const find = async (q) => (await as("anon", "select * from public.nexgigs_find_place($1)", [q])).rows;
  assert.equal((await find("53154"))[0].label, "ZIP 53154");
  assert.equal((await find("53154-1234"))[0].label, "ZIP 53154");
  assert.equal((await find("oak creek,  wi"))[0].label, "Oak Creek, WI");
  assert.equal((await find("Oak Creek WI"))[0].label, "Oak Creek, WI");
  assert.equal((await find("St. Francis, WI"))[0].label, "St. Francis, WI");
  assert.equal((await find("Oak Creek"))[0].label, "Oak Creek, WI", "only one state has an Oak Creek here");
  assert.deepEqual(await find("Springfield"), [], "ambiguous across states");
  assert.equal((await find("Canon City, CO"))[0].label, "Cañon City, CO", "accents are optional");
  assert.equal((await find("Springfield, MO"))[0].label, "Springfield, MO");
  assert.deepEqual(await find("Atlantis"), []);
  assert.deepEqual(await find("%"), []);
  assert.deepEqual(await find(""), []);
});

test("placeKey in the loader matches nexgigs_place_key in SQL", async () => {
  const cases = [["Oak Creek", "WI"], ["  Oak   Creek ", "wi"], ["St. Francis", "WI"], ["Saint Francis", "WI"],
    ["Coeur d'Alene", "ID"], ["Mt. Pleasant", "WI"], ["Cañon City", "CO"], ["Canon City", "co"],
    ["Utqiaġvik", "AK"], ["Piñon Hills", "CA"], ["La Cañada Flintridge", "CA"],
    ["", "WI"], ["Oak Creek", ""], [null, "WI"], ["Oak Creek", null]];
  for (const [city, state] of cases) {
    const { rows } = await db.query("select public.nexgigs_place_key($1, $2) as k", [city, state]);
    assert.equal(rows[0].k, placeKey(city, state), `${city} / ${state}`);
  }
});

test("SQL placement agrees with the TypeScript rules for every combination", async () => {
  await resetItems();
  const variants = [
    { listing_type: "product", shipping_type: "none" },
    { listing_type: "product", shipping_type: null },
    { listing_type: "product", shipping_type: "meetup" },
    { listing_type: "product", shipping_type: "shipping" },
    { listing_type: "product", shipping_type: "both" },
    { listing_type: "product", shipping_type: "shipping", meetup_enabled: true },
    { listing_type: "digital", shipping_type: "shipping" },
    { listing_type: "service", session_format: "in_person" },
    { listing_type: "service", session_format: "video" },
    { listing_type: "experience", session_format: "both" },
    { listing_type: "subscription", session_format: null },
    { listing_type: null, session_format: "in_person" },
  ];
  const items = [];
  for (const seller of Object.keys(SELLERS)) {
    for (const v of variants) items.push(await addItem(seller, v));
  }
  const centreOf = (seller) => {
    const [, city, state] = SELLERS[seller];
    const row = CENTRES.find((c) => c[1] === "place" && c[0] === placeKey(city, state));
    return row ? { latitude: row[4], longitude: row[5] } : null;
  };

  for (const radius of [10, 25, 100]) {
    for (const filter of rules.FULFILLMENT_FILTERS) {
      const expected = items.flatMap((item) => {
        const centre = centreOf(item.seller);
        const miles = centre ? calculateDistance(ORIGIN.latitude, ORIGIN.longitude, centre.latitude, centre.longitude) : null;
        const placed = rules.placeListing({ reach: rules.reachOf(item), filter, hasOrigin: true, distanceMiles: miles, radius });
        return placed ? [`${item.id}:${placed.reach}:${placed.nearby}`] : [];
      }).sort();
      const actual = (await search({ radius, fulfillment: filter, limit: 100 })).items
        .map((x) => `${x.id}:${x.reach}:${x.nearby}`).sort();
      assert.deepEqual(actual, expected, `radius ${radius}, filter ${filter}`);
    }
  }
});

test("the migration refuses to apply when a listing column it reads is missing", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const bare = new PGlite();
  await bare.exec(SETUP.replace("session_format text,", ""));
  await rejects(
    bare.exec(readFileSync(resolve(__dirname, "../supabase/migrations/20261201000000_shop_city_search.sql"), "utf8")),
    /needs these columns: nexgigs_shop_items\.session_format/,
  );
  await bare.close();
});


test("a bare name shared by several states resolves in the preferred state only", async () => {
  const find = async (q, prefer) =>
    (await as("anon", "select * from public.nexgigs_find_place($1, $2)", [q, prefer])).rows;
  assert.deepEqual(await find("Franklin", null), [], "WI and TN both have a Franklin");
  assert.equal((await find("Franklin", "wi"))[0].label, "Franklin, WI");
  assert.equal((await find("Franklin", "TN"))[0].label, "Franklin, TN");
  assert.deepEqual(await find("Franklin", "CA"), [], "no Franklin in the preferred state: still ambiguous");
  assert.deepEqual(await find("Springfield", "WI"), [], "the preference never picks a state with no match");
  assert.equal((await find("Franklin, TN", "WI"))[0].label, "Franklin, TN", "an explicit state wins");
});

// Keep last: it empties the city table.
test("the search reports when city centres haven't been loaded yet", async () => {
  await resetItems();
  await addItem("oak");
  await db.exec("delete from public.nexgigs_city_centres;");
  const result = await search();
  assert.equal(result.centres_loaded, false);
  assert.deepEqual(result.items, []);
});
