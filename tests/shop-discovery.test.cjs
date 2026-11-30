// Local shop discovery (Phase 1B): the pure placement rules, and the
// searchShop server action with a recording Supabase double and a fake
// place lookup, so no network or database is needed.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

function load(relativePath, resolveImport) {
  const file = resolve(__dirname, "..", relativePath);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports", "process", "console"])(
    resolveImport, exports, process, { ...console, error() {} },
  );
  return exports;
}

const distance = load("src/lib/distance.ts", require);
const postgrest = load("src/lib/postgrest.ts", require);
const rules = load("src/lib/shop-discovery.ts", (name) => {
  if (name === "@/lib/distance") return distance;
  return require(name);
});

// City centres used by the fake geocoder.
const PLACES = {
  "oak creek, wi": { latitude: 42.88, longitude: -87.86, label: "Oak Creek, WI", state: "WI" },
  "53154": { latitude: 42.88, longitude: -87.86, label: "Oak Creek, WI", state: "WI" },
  "milwaukee, wi": { latitude: 43.04, longitude: -87.91, label: "Milwaukee, WI", state: "WI" },
  "madison, wi": { latitude: 43.07, longitude: -89.40, label: "Madison, WI", state: "WI" },
  // A bare or wrong-state city resolves somewhere else entirely.
  "springfield, wi": { latitude: 39.80, longitude: -89.64, label: "Springfield, IL", state: "IL" },
};

const reach = (...values) => new Set(values);

// ── Pure rules ──────────────────────────────────────────────────────────────

test("reachOf maps listing fulfillment fields to ways of buying", () => {
  const of = (item) => [...rules.reachOf(item)].sort();
  assert.deepEqual(of({ listing_type: "digital", shipping_type: "shipping" }), ["online"]);
  assert.deepEqual(of({ listing_type: "product", shipping_type: "none" }), ["local"]);
  assert.deepEqual(of({ listing_type: "product", shipping_type: null }), ["local"]);
  assert.deepEqual(of({ listing_type: "product", shipping_type: "meetup" }), ["local"]);
  assert.deepEqual(of({ listing_type: "product", shipping_type: "shipping" }), ["ships"]);
  assert.deepEqual(of({ listing_type: "product", shipping_type: "both" }), ["local", "ships"]);
  assert.deepEqual(of({ listing_type: "product", shipping_type: "shipping", meetup_enabled: true }), ["local", "ships"]);
  assert.deepEqual(of({ listing_type: "service", session_format: "in_person" }), ["local"]);
  assert.deepEqual(of({ listing_type: "service", session_format: "video" }), ["online"]);
  assert.deepEqual(of({ listing_type: "experience", session_format: "both" }), ["local", "online"]);
  assert.deepEqual(of({ listing_type: "subscription", session_format: null }), []);
});

test("without a location everything shows, labelled by its main way of buying", () => {
  const base = { filter: "any", hasOrigin: false, distanceMiles: null, radius: 25 };
  assert.deepEqual(rules.placeListing({ ...base, reach: reach("local") }), { reach: "local", nearby: false });
  assert.deepEqual(rules.placeListing({ ...base, reach: reach("ships") }), { reach: "ships", nearby: false });
  assert.deepEqual(rules.placeListing({ ...base, reach: reach() }), { reach: null, nearby: false });
});

test("with a location, local-only listings outside the radius are hidden", () => {
  const base = { filter: "any", hasOrigin: true, radius: 25 };
  assert.equal(rules.placeListing({ ...base, reach: reach("local"), distanceMiles: 80 }), null);
  assert.equal(rules.placeListing({ ...base, reach: reach("local"), distanceMiles: null }), null);
  assert.deepEqual(rules.placeListing({ ...base, reach: reach("local"), distanceMiles: 25 }), { reach: "local", nearby: true });
});

test("shipping and online listings show at any distance, but never as local when far", () => {
  const base = { filter: "any", hasOrigin: true, radius: 10 };
  assert.deepEqual(rules.placeListing({ ...base, reach: reach("local", "ships"), distanceMiles: 80 }), { reach: "ships", nearby: false });
  assert.deepEqual(rules.placeListing({ ...base, reach: reach("local", "ships"), distanceMiles: 4 }), { reach: "local", nearby: true });
  assert.deepEqual(rules.placeListing({ ...base, reach: reach("online"), distanceMiles: null }), { reach: "online", nearby: false });
});

test("a fulfillment filter keeps only listings that can be bought that way", () => {
  const far = { hasOrigin: true, distanceMiles: 80, radius: 25 };
  assert.equal(rules.placeListing({ ...far, filter: "local", reach: reach("local", "ships") }), null);
  assert.deepEqual(rules.placeListing({ ...far, filter: "ships", reach: reach("local", "ships") }), { reach: "ships", nearby: false });
  assert.equal(rules.placeListing({ ...far, filter: "ships", reach: reach("local") }), null);
  assert.equal(rules.placeListing({ ...far, filter: "online", reach: reach("ships") }), null);
  // No location: "local" still means pickup/in person, wherever the seller is.
  assert.deepEqual(
    rules.placeListing({ hasOrigin: false, distanceMiles: null, radius: 25, filter: "local", reach: reach("local") }),
    { reach: "local", nearby: false },
  );
});

test("listings with unknown fulfillment only show when the seller is nearby", () => {
  const base = { filter: "any", hasOrigin: true, radius: 25, reach: reach() };
  assert.deepEqual(rules.placeListing({ ...base, distanceMiles: 5 }), { reach: null, nearby: true });
  assert.equal(rules.placeListing({ ...base, distanceMiles: 50 }), null);
});

test("compareForLocation puts nearby local first (closest first), then ships, then online", () => {
  const item = (id, reachValue, nearby, distanceMiles, createdAt = "2026-11-01") =>
    ({ id, reach: reachValue, nearby, distanceMiles, createdAt });
  const sorted = [
    item("online", "online", false, null),
    item("ships-new", "ships", false, null, "2026-11-20"),
    item("local-far", "local", true, 20),
    item("ships-old", "ships", false, null, "2026-10-01"),
    item("local-near", "local", true, 3),
  ].sort(rules.compareForLocation).map((x) => x.id);
  assert.deepEqual(sorted, ["local-near", "local-far", "ships-new", "ships-old", "online"]);
});

test("cityDistanceMiles rounds to whole miles, at least 1", () => {
  const oak = PLACES["oak creek, wi"];
  assert.equal(rules.cityDistanceMiles(oak, oak), 1);
  const toMilwaukee = rules.cityDistanceMiles(oak, PLACES["milwaukee, wi"]);
  assert.ok(toMilwaukee >= 10 && toMilwaukee <= 13, `got ${toMilwaukee}`);
  assert.equal(rules.cityDistanceMiles(null, oak), null);
  assert.equal(rules.cityDistanceMiles(oak, null), null);
});

test("cityKey normalises case and spacing and needs both city and state", () => {
  assert.equal(rules.cityKey("  Oak   Creek ", "WI"), "oak creek, wi");
  assert.equal(rules.cityKey("Oak Creek", null), null, "a bare city name is ambiguous");
  assert.equal(rules.cityKey("Oak Creek", " "), null);
  assert.equal(rules.cityKey("  ", "WI"), null);
  assert.equal(rules.cityKey(null, "WI"), null);
});

// ── searchShop server action ────────────────────────────────────────────────

function seller(id, city, state = "WI") {
  return { id, first_name: "Sam", last_initial: "K", city, state };
}

function row(id, overrides = {}) {
  return {
    id, title: `Item ${id}`, price: "12.50", image_url: null, listing_type: "product",
    category: "food", total_sold: null, created_at: "2026-11-01T00:00:00Z",
    shipping_type: "none", shipping_price: "0", meetup_enabled: false, session_format: null,
    seller: seller("s1", "Oak Creek"),
    ...overrides,
  };
}

function setup({ rows = [], error = null, limited = false } = {}) {
  const calls = { queries: [], lookups: [], limiterKeys: [] };
  const supabase = {
    from(table) {
      const query = { table, select: null, filters: {}, or: null, limit: null };
      calls.queries.push(query);
      const chain = {
        select(columns) { query.select = columns; return chain; },
        eq(name, value) { query.filters[name] = value; return chain; },
        or(expr) { query.or = expr; return chain; },
        order() { return chain; },
        limit(n) { query.limit = n; return chain; },
        then(onFulfilled, onRejected) {
          return Promise.resolve({ data: error ? null : rows, error }).then(onFulfilled, onRejected);
        },
      };
      return chain;
    },
  };
  const action = load("src/lib/actions/shop-discovery.ts", (name) => {
    if (name === "@/lib/supabase/server") return { createClient: () => supabase };
    if (name === "@/lib/postgrest") return postgrest;
    if (name === "next/headers") {
      return { headers: () => new Map([["x-forwarded-for", "203.0.113.9, 10.0.0.1"]]) };
    }
    if (name === "@/lib/rate-limit") {
      return { createRateLimiter: () => (key) => { calls.limiterKeys.push(key); return !limited; } };
    }
    if (name === "@/lib/shop-discovery") return rules;
    if (name === "@/lib/place-lookup") {
      return {
        async lookupPlace(text) {
          calls.lookups.push(text);
          return PLACES[text.trim().toLowerCase()] ?? null;
        },
      };
    }
    return require(name);
  });
  return { searchShop: action.searchShop, calls };
}

test("rejects radius values outside the offered options", async () => {
  const { searchShop, calls } = setup();
  const result = await searchShop({ near: "53154", radius: 7 });
  assert.equal(result.error, "Check your search and try again.");
  assert.deepEqual(result.items, []);
  assert.equal(calls.queries.length, 0);
});

test("never selects seller coordinates or addresses", async () => {
  const { searchShop, calls } = setup({ rows: [row("a")] });
  await searchShop({ near: "Oak Creek, WI" });
  const columns = calls.queries[0].select;
  assert.doesNotMatch(columns, /latitude|longitude|address|meetup_location/);
  assert.equal(calls.queries[0].filters.is_active, true);
});

test("browser coordinates are rounded, not geocoded, and not returned", async () => {
  const { searchShop, calls } = setup({ rows: [row("a")] });
  const result = await searchShop({ coords: { latitude: 42.884123, longitude: -87.861987 } });
  // Only the seller's city is looked up, never the buyer's position.
  assert.deepEqual(calls.lookups, ["Oak Creek, WI"]);
  assert.deepEqual(result.origin, { label: "your location" });
  assert.doesNotMatch(JSON.stringify(result), /42\.88|87\.86/);
  assert.equal(result.items[0].distanceMiles, 1);
  assert.equal(result.items[0].nearby, true);
});

test("hides far local-only listings, keeps shipping and online ones, nearest first", async () => {
  const rows = [
    row("online", { listing_type: "digital", created_at: "2026-11-25T00:00:00Z", seller: seller("s2", "Madison") }),
    row("far-pickup", { seller: seller("s2", "Madison") }),
    row("far-ships", { shipping_type: "both", shipping_price: "5", seller: seller("s2", "Madison") }),
    row("mke-pickup", { seller: seller("s3", "Milwaukee") }),
    row("oak-pickup", { seller: seller("s1", "Oak Creek") }),
  ];
  const { searchShop } = setup({ rows });
  const result = await searchShop({ near: "53154", radius: 25 });
  assert.deepEqual(result.items.map((x) => x.id), ["oak-pickup", "mke-pickup", "far-ships", "online"]);
  assert.deepEqual(result.origin, { label: "Oak Creek, WI" });

  const ships = result.items.find((x) => x.id === "far-ships");
  assert.equal(ships.reach, "ships");
  assert.equal(ships.shippingPrice, 5);
  assert.equal(ships.nearby, false);
  assert.equal(ships.distanceMiles, null, "no distance shown for items bought by shipping");
  assert.equal(result.items.find((x) => x.id === "oak-pickup").shippingPrice, null);
});

test("the shipping filter returns only listings that ship", async () => {
  const rows = [
    row("pickup"),
    row("ships", { shipping_type: "shipping", shipping_price: null }),
    row("digital", { listing_type: "digital" }),
  ];
  const { searchShop } = setup({ rows });
  const result = await searchShop({ near: "Oak Creek, WI", fulfillment: "ships" });
  assert.deepEqual(result.items.map((x) => x.id), ["ships"]);
  assert.equal(result.items[0].shippingPrice, null, "no price set is not claimed as free shipping");
});

test("an unknown place falls back to all listings with a notice", async () => {
  const rows = [row("a", { seller: seller("s2", "Madison") })];
  const { searchShop, calls } = setup({ rows });
  const result = await searchShop({ near: "Atlantis" });
  assert.equal(result.origin, null);
  assert.match(result.notice, /couldn't find "Atlantis"/);
  assert.deepEqual(result.items.map((x) => x.id), ["a"]);
  assert.deepEqual(calls.lookups, ["atlantis"], "no seller cities are looked up without an origin");
  assert.equal(calls.queries[0].limit, 50);
});

test("seller city lookups are de-duplicated and capped per request", async () => {
  const rows = Array.from({ length: 40 }, (_, i) => row(`r${i}`, { seller: seller(`s${i}`, `Town ${i % 35}`) }));
  rows.push(row("dup", { seller: seller("sx", "town 0", "wi") }));
  const { searchShop, calls } = setup({ rows });
  await searchShop({ near: "53154" });
  const sellerLookups = calls.lookups.slice(1);
  assert.equal(sellerLookups.length, 30);
  assert.equal(new Set(sellerLookups.map((x) => x.toLowerCase())).size, 30);
  assert.equal(calls.queries[0].limit, 100);
});

test("search text is sanitised before reaching the PostgREST or() filter", async () => {
  const { searchShop, calls } = setup({ rows: [] });
  await searchShop({ search: "cookies),seller_id.eq.x" });
  assert.ok(calls.queries[0].or);
  assert.doesNotMatch(calls.queries[0].or, /seller_id\.eq|\)\s*,/);
});

test("a database error returns a friendly message and no items", async () => {
  const { searchShop } = setup({ error: { code: "57014", message: "statement timeout" } });
  const result = await searchShop({ near: "53154" });
  assert.deepEqual(result.items, []);
  assert.equal(result.error, "We couldn't load listings. Try again.");
  assert.deepEqual(result.origin, { label: "Oak Creek, WI" });
});

test("typed places are normalised so equivalent queries share a cached lookup", async () => {
  const { searchShop, calls } = setup({ rows: [] });
  await searchShop({ near: "  Oak   Creek,  WI " });
  assert.deepEqual(calls.lookups, ["oak creek, wi"]);
});

test("rejects place text with characters no city or ZIP needs", async () => {
  const { searchShop, calls } = setup({ rows: [] });
  const result = await searchShop({ near: "Oak Creek<script>" });
  assert.equal(result.error, "Check your search and try again.");
  assert.deepEqual(calls.lookups, []);
});

test("typed place lookups are rate limited per client IP", async () => {
  const { searchShop, calls } = setup({ rows: [row("a")], limited: true });
  const result = await searchShop({ near: "53154" });
  assert.deepEqual(calls.limiterKeys, ["203.0.113.9"]);
  assert.deepEqual(calls.lookups, [], "no Mapbox call once the budget is spent");
  assert.equal(result.origin, null);
  assert.match(result.notice, /Too many place searches/);
  assert.deepEqual(result.items.map((x) => x.id), ["a"]);
});

test("browser location searches don't spend the typed-place budget", async () => {
  const { searchShop, calls } = setup({ rows: [], limited: true });
  const result = await searchShop({ coords: { latitude: 42.88, longitude: -87.86 } });
  assert.deepEqual(calls.limiterKeys, []);
  assert.deepEqual(result.origin, { label: "your location" });
});

test("sellers without a usable city and state are not placed, and the buyer is told", async () => {
  const rows = [
    row("no-state", { seller: seller("s1", "Oak Creek", null) }),
    row("wrong-state", { seller: seller("s2", "Springfield") }),
    row("ships", { shipping_type: "shipping", seller: seller("s3", "Springfield") }),
  ];
  const { searchShop, calls } = setup({ rows });
  const result = await searchShop({ near: "53154" });
  assert.deepEqual(result.items.map((x) => x.id), ["ships"]);
  assert.deepEqual(calls.lookups, ["53154", "Springfield, WI"]);
  assert.match(result.notice, /Some sellers haven't set a city and state/);

  const shipsOnly = await setup({ rows }).searchShop({ near: "53154", fulfillment: "ships" });
  assert.equal(shipsOnly.notice, undefined, "no pickup notice when only shipping was asked for");
});
