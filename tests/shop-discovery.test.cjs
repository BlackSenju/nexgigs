// Local shop discovery (Phase 1B): the pure placement rules, and the
// searchShop server action with a recording Supabase double and a fake
// fallback geocoder, so no network or database is needed. The SQL search
// itself is covered by shop-city-search.test.cjs.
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

const postgrest = load("src/lib/postgrest.ts", require);
const rules = load("src/lib/shop-discovery.ts", require);
const supabaseTypes = load("src/lib/supabase/types.ts", require);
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
  assert.deepEqual(
    rules.placeListing({ ...base, filter: "local", reach: reach("local") }),
    { reach: "local", nearby: false },
  );
  assert.equal(rules.placeListing({ ...base, filter: "ships", reach: reach("local") }), null);
});

test("with a location, local-only listings outside the radius are hidden", () => {
  const base = { filter: "any", hasOrigin: true, radius: 25 };
  assert.equal(rules.placeListing({ ...base, reach: reach("local"), distanceMiles: 80 }), null);
  assert.equal(rules.placeListing({ ...base, reach: reach("local"), distanceMiles: null }), null);
  assert.deepEqual(rules.placeListing({ ...base, reach: reach("local"), distanceMiles: 25 }), { reach: "local", nearby: true });
  assert.deepEqual(rules.placeListing({ ...base, reach: reach("local", "ships"), distanceMiles: 80 }), { reach: "ships", nearby: false });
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

const OAK_CREEK = { label: "Oak Creek, WI", latitude: 42.8836, longitude: -87.8648 };

/**
 * `places` answers nexgigs_find_place; `nearby` is the nexgigs_search_shop_nearby
 * payload; `rows` feed the no-location PostgREST query; `geocoded` answers the
 * Mapbox fallback.
 */
function setup({
  rows = [], places = { "53154": OAK_CREEK, "Oak Creek, WI": OAK_CREEK }, nearby = { items: [], unplaced_local: 0 },
  geocoded = {}, limited = false, errors = {}, user = null, profileState = null,
} = {}) {
  const calls = { queries: [], rpcs: [], geocoder: [], limiterKeys: [] };
  const supabase = {
    auth: { getUser: async () => ({ data: { user } }) },
    async rpc(name, args) {
      calls.rpcs.push({ name, args });
      if (errors[name]) return { data: null, error: errors[name] };
      if (name === "nexgigs_find_place") return { data: places[args.p_query] ? [places[args.p_query]] : [], error: null };
      if (name === "nexgigs_search_shop_nearby") return { data: nearby, error: null };
      throw new Error(`unexpected rpc ${name}`);
    },
    from(table) {
      const query = { table, select: null, filters: {}, or: null, limit: null };
      calls.queries.push(query);
      const chain = {
        select(columns) { query.select = columns; return chain; },
        eq(name, value) { query.filters[name] = value; return chain; },
        in(name, values) { query.filters[name] = values; return chain; },
        or(expr) { query.or = expr; return chain; },
        order() { return chain; },
        limit(n) { query.limit = n; return chain; },
        async maybeSingle() { return { data: { state: profileState }, error: null }; },
        then(onFulfilled, onRejected) {
          const error = errors.select ?? null;
          return Promise.resolve({ data: error ? null : rows, error }).then(onFulfilled, onRejected);
        },
      };
      return chain;
    },
  };
  const action = load("src/lib/actions/shop-discovery.ts", (name) => {
    if (name === "@/lib/supabase/server") return { createClient: () => supabase };
    if (name === "@/lib/postgrest") return postgrest;
    if (name === "@/lib/shop-discovery") return rules;
    if (name === "@/lib/supabase/types") return supabaseTypes;
    if (name === "next/headers") return { headers: () => new Map([["x-forwarded-for", "203.0.113.9, 10.0.0.1"]]) };
    if (name === "@/lib/rate-limit") {
      return { createRateLimiter: () => (key) => { calls.limiterKeys.push(key); return !limited; } };
    }
    if (name === "@/lib/place-lookup") {
      return { async lookupPlace(text) { calls.geocoder.push(text); return geocoded[text] ?? null; } };
    }
    return require(name);
  });
  return { searchShop: action.searchShop, calls };
}

const rpcCall = (calls, name) => calls.rpcs.find((c) => c.name === name);

test("rejects radius values and place text outside what the form offers", async () => {
  for (const input of [{ near: "53154", radius: 7 }, { near: "Oak Creek<script>" }]) {
    const { searchShop, calls } = setup();
    const result = await searchShop(input);
    assert.equal(result.error, "Check your search and try again.");
    assert.equal(calls.rpcs.length + calls.queries.length, 0);
  }
});

test("a typed place is resolved from the city table and searched in SQL", async () => {
  const nearby = {
    unplaced_local: 0,
    items: [{
      id: "a", title: "Cookies", price: 12.5, image_url: null, listing_type: "product", category: "food",
      total_sold: 3, created_at: "2026-11-01T00:00:00Z", seller: seller("s1", "Oak Creek"),
      reach: "local", nearby: true, distance_miles: 4, shipping_price: null,
    }],
  };
  const { searchShop, calls } = setup({ nearby });
  const result = await searchShop({ near: "  53154 ", radius: 10, fulfillment: "local", listingType: "product", search: " cookies " });

  assert.deepEqual(rpcCall(calls, "nexgigs_find_place").args, { p_query: "53154", p_prefer_state: null });
  assert.deepEqual(rpcCall(calls, "nexgigs_search_shop_nearby").args, {
    p_latitude: 42.8836, p_longitude: -87.8648, p_radius_miles: 10, p_fulfillment: "local",
    p_listing_type: "product", p_search: "cookies", p_limit: 50,
  });
  assert.deepEqual(calls.geocoder, [], "no Mapbox call when the table knows the place");
  assert.deepEqual(calls.limiterKeys, []);
  assert.equal(calls.queries.length, 0);
  assert.deepEqual(result.origin, { label: "Oak Creek, WI" });
  assert.equal(result.items[0].distanceMiles, 4);
  assert.equal(result.items[0].reach, "local");
  assert.equal(result.notice, undefined);
});

test("browser coordinates are rounded, sent to SQL only, and not returned", async () => {
  const { searchShop, calls } = setup();
  const result = await searchShop({ coords: { latitude: 42.884123, longitude: -87.861987 } });
  assert.equal(rpcCall(calls, "nexgigs_find_place"), undefined);
  const args = rpcCall(calls, "nexgigs_search_shop_nearby").args;
  assert.equal(args.p_latitude, 42.88);
  assert.equal(args.p_longitude, -87.86);
  assert.deepEqual(result.origin, { label: "your location" });
  assert.doesNotMatch(JSON.stringify(result), /42\.88|87\.86/);
});

test("ships results keep their price and never carry a distance", async () => {
  const nearby = {
    unplaced_local: 0,
    items: [{ id: "s", title: "Soap", price: "8", listing_type: "product", seller: null, created_at: "2026-11-01",
      reach: "ships", nearby: false, distance_miles: 77, shipping_price: "5.00" }],
  };
  const { searchShop } = setup({ nearby });
  const [item] = (await searchShop({ near: "53154" })).items;
  assert.equal(item.shippingPrice, 5);
  assert.equal(item.distanceMiles, null);
  assert.equal(item.price, 8);
});

test("nearby results say how often a listing bills, looked up only for listings that can repeat", async () => {
  const item = (id, listing_type) => ({
    id, title: id, price: 85, listing_type, seller: null, created_at: "2026-11-01", reach: "local", nearby: true, distance_miles: 2,
  });
  const nearby = { unplaced_local: 0, items: [item("yard", "subscription"), item("soap", "product")] };
  const { searchShop, calls } = setup({ nearby, rows: [{ id: "yard", recurring_interval: "weekly" }] });
  const { items } = await searchShop({ near: "53154" });
  assert.deepEqual(items.map((i) => i.recurringInterval), ["weekly", null]);
  assert.deepEqual(calls.queries.map((q) => q.filters.id), [["yard"]]);

  const failed = setup({ nearby, errors: { select: { code: "57014" } } });
  const result = await failed.searchShop({ near: "53154" });
  assert.equal(result.error, undefined);
  assert.equal(result.items[0].recurringInterval, undefined);
});

test("unplaced sellers produce a notice", async () => {
  const { searchShop } = setup({ nearby: { items: [], unplaced_local: 3 } });
  const result = await searchShop({ near: "53154" });
  assert.match(result.notice, /Some sellers haven't set a city and state/);
});

test("unknown places fall back to the geocoder, which is rate limited per IP", async () => {
  const geocoded = { "Bay View": { latitude: 42.99, longitude: -87.9, label: "Bay View, WI" } };
  const hit = setup({ geocoded });
  const found = await hit.searchShop({ near: "Bay View" });
  assert.deepEqual(hit.calls.geocoder, ["Bay View"]);
  assert.deepEqual(hit.calls.limiterKeys, ["203.0.113.9"]);
  assert.deepEqual(found.origin, { label: "Bay View, WI" });
  assert.equal(rpcCall(hit.calls, "nexgigs_search_shop_nearby").args.p_latitude, 42.99);

  const missing = setup();
  const notFound = await missing.searchShop({ near: "Atlantis" });
  assert.equal(notFound.origin, null);
  assert.match(notFound.notice, /couldn't find "Atlantis"/);
  assert.equal(missing.calls.queries.length, 1, "falls back to the no-location listing");

  const limited = setup({ geocoded, limited: true });
  const blocked = await limited.searchShop({ near: "Bay View" });
  assert.deepEqual(limited.calls.geocoder, [], "no Mapbox call once the budget is spent");
  assert.match(blocked.notice, /Too many place searches/);
});

test("SQL errors return a friendly message and no items", async () => {
  const { searchShop } = setup({ errors: { nexgigs_search_shop_nearby: { code: "57014", message: "timeout" } } });
  const result = await searchShop({ near: "53154" });
  assert.deepEqual(result.items, []);
  assert.equal(result.error, "We couldn't load listings. Try again.");
  assert.deepEqual(result.origin, { label: "Oak Creek, WI" });
});

test("without a location: newest active listings, no coordinates selected", async () => {
  const rows = [
    row("pickup"),
    row("ships", { shipping_type: "shipping", shipping_price: "4" }),
    row("ships-free", { shipping_type: "shipping", shipping_price: null }),
    row("unknown", { listing_type: "subscription" }),
  ];
  const { searchShop, calls } = setup({ rows });
  const result = await searchShop({});
  const query = calls.queries[0];
  assert.doesNotMatch(query.select, /latitude|longitude|address|meetup_location/);
  assert.equal(query.filters.is_active, true);
  assert.equal(query.limit, 50);
  assert.deepEqual(result.items.map((x) => [x.id, x.reach, x.shippingPrice]), [
    ["pickup", "local", null], ["ships", "ships", 4], ["ships-free", "ships", null], ["unknown", null, null],
  ]);
  assert.equal(result.origin, null);
});

test("without a location the fulfillment filter still applies", async () => {
  const rows = [row("pickup"), row("ships", { shipping_type: "shipping" }), row("digital", { listing_type: "digital" })];
  const { searchShop, calls } = setup({ rows });
  const result = await searchShop({ fulfillment: "online" });
  assert.deepEqual(result.items.map((x) => x.id), ["digital"]);
  assert.equal(calls.queries[0].limit, 100);
});

test("search text is sanitised before reaching the PostgREST or() filter", async () => {
  const { searchShop, calls } = setup();
  await searchShop({ search: "cookies),seller_id.eq.x" });
  assert.ok(calls.queries[0].or);
  assert.doesNotMatch(calls.queries[0].or, /seller_id\.eq|\)\s*,/);
});

test("before the city table is loaded, a located search falls back to all listings", async () => {
  const { searchShop, calls } = setup({ rows: [row("pickup")], nearby: { items: [], unplaced_local: 9, centres_loaded: false } });
  const result = await searchShop({ coords: { latitude: 42.88, longitude: -87.86 } });
  assert.equal(result.origin, null);
  assert.match(result.notice, /Distance search isn't available yet/);
  assert.doesNotMatch(result.notice, /Some sellers/);
  assert.deepEqual(result.items.map((x) => x.id), ["pickup"]);
  assert.equal(calls.queries.length, 1);
});

test("bare place names prefer the buyer's own state, then the home state", async () => {
  const signedIn = setup({ user: { id: "buyer-1" }, profileState: "wi" });
  await signedIn.searchShop({ near: "Franklin" });
  assert.equal(rpcCall(signedIn.calls, "nexgigs_find_place").args.p_prefer_state, "WI");
  assert.deepEqual(signedIn.calls.queries[0].filters, { id: "buyer-1" });

  const previous = process.env.SHOP_HOME_STATE;
  process.env.SHOP_HOME_STATE = "wi";
  try {
    const anonymous = setup();
    await anonymous.searchShop({ near: "Franklin" });
    assert.equal(rpcCall(anonymous.calls, "nexgigs_find_place").args.p_prefer_state, "WI");

    const explicit = setup({ user: { id: "buyer-1" }, profileState: "TN" });
    await explicit.searchShop({ near: "Franklin, TN" });
    assert.equal(rpcCall(explicit.calls, "nexgigs_find_place").args.p_prefer_state, null, "typed state: no lookup");
    assert.equal(explicit.calls.queries.filter((q) => q.table === "nexgigs_profiles").length, 0);
  } finally {
    if (previous === undefined) delete process.env.SHOP_HOME_STATE;
    else process.env.SHOP_HOME_STATE = previous;
  }
});
