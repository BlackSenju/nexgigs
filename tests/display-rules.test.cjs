// Display rules the refreshed UI relies on: distance is only ever shown as a
// band, and the "you get" amount a seller sees matches what the order ledger
// charges (supabase/migrations/20261203000000_shop_fulfillment.sql).
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

function loadWith(relativePath, resolveImport) {
  const file = resolve(__dirname, "..", relativePath);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(resolveImport, exports);
  return exports;
}
const load = (relativePath) => loadWith(relativePath, require);

const { distanceBand } = load("src/lib/distance-band.ts");
const fees = load("src/lib/fees.ts");

// ── Distance bands ──────────────────────────────────────────────────────────

test("distance is shown as a band, never an exact figure", () => {
  assert.equal(distanceBand(0), "Under 1 mi");
  assert.equal(distanceBand(0.04), "Under 1 mi");
  assert.equal(distanceBand(0.99), "Under 1 mi");
  assert.equal(distanceBand(1), "1–3 mi");
  assert.equal(distanceBand(2.7), "1–3 mi");
  assert.equal(distanceBand(3), "3–5 mi");
  assert.equal(distanceBand(7.31), "5–10 mi");
  assert.equal(distanceBand(10), "10–25 mi");
  assert.equal(distanceBand(25), "25–50 mi");
  assert.equal(distanceBand(49.9), "25–50 mi");
  assert.equal(distanceBand(50), "50+ mi");
  assert.equal(distanceBand(1200), "50+ mi");
});

test("no band is invented when the distance is unknown or invalid", () => {
  for (const value of [null, undefined, Number.NaN, -1, Infinity, "3"]) {
    assert.equal(distanceBand(value), null);
  }
});

test("two nearby places in the same band are indistinguishable", () => {
  assert.equal(distanceBand(1.1), distanceBand(2.9));
});

// ── Seller fees ─────────────────────────────────────────────────────────────

test("parseFeeBps accepts 0 to 10000 and rejects anything else", () => {
  assert.equal(fees.parseFeeBps("1000"), 1000);
  assert.equal(fees.parseFeeBps("0"), 0);
  assert.equal(fees.parseFeeBps("10000"), 10000);
  assert.equal(fees.parseFeeBps(undefined), fees.DEFAULT_SHOP_FEE_BPS);
  for (const bad of ["", "10001", "-1", "10.5", "ten", "1e3", "123456"]) {
    assert.equal(fees.parseFeeBps(bad), null);
  }
});

test("sellerNet matches the ledger: fee on items only, rounded half up", () => {
  // 10% of $12.35 is 123.5 cents, which the ledger rounds up to 124.
  assert.deepEqual(fees.sellerNet({ itemsCents: 1235, feeBps: 1000 }), {
    itemsCents: 1235, passThroughCents: 0, feeCents: 124, netCents: 1111,
  });
  // The SQL is ((subtotal * bps + 5000) / 10000) in integer arithmetic.
  for (const [itemsCents, feeBps] of [[100, 1000], [999, 1000], [1235, 750], [99999999, 1000], [1, 1], [505, 990]]) {
    const expected = Math.floor((itemsCents * feeBps + 5000) / 10000);
    assert.equal(fees.sellerNet({ itemsCents, feeBps }).feeCents, expected);
  }
});

test("delivery and shipping charges pass through to the seller without a fee", () => {
  assert.deepEqual(fees.sellerNet({ itemsCents: 2000, passThroughCents: 500, feeBps: 1000 }), {
    itemsCents: 2000, passThroughCents: 500, feeCents: 200, netCents: 2300,
  });
});

test("sellerNet refuses amounts it can't state honestly", () => {
  for (const input of [
    { itemsCents: -1, feeBps: 1000 },
    { itemsCents: 10.5, feeBps: 1000 },
    { itemsCents: 1000, feeBps: 10001 },
    { itemsCents: 1000, feeBps: -1 },
    { itemsCents: 1000, passThroughCents: -5, feeBps: 1000 },
    { itemsCents: Number.NaN, feeBps: 1000 },
  ]) {
    assert.equal(fees.sellerNet(input), null);
  }
});

test("feePercentLabel reads naturally", () => {
  assert.equal(fees.feePercentLabel(1000), "10%");
  assert.equal(fees.feePercentLabel(750), "7.5%");
  assert.equal(fees.feePercentLabel(0), "0%");
  assert.equal(fees.feePercentLabel(1), "0.01%");
});

// ── Listing cards ───────────────────────────────────────────────────────────

const card = load("src/lib/shop-card.ts");
const result = (overrides = {}) => ({
  id: "a", title: "Cookies", price: 12.5, image_url: null, listing_type: "product",
  seller: { first_name: "Dana", last_initial: "K", city: "Oak Creek" },
  reach: "local", distanceMiles: 4, shippingPrice: null, ...overrides,
});

test("a card says how the buyer gets the listing, or nothing when that is unknown", () => {
  assert.equal(card.fulfillmentLabel(result()), "Pickup or local delivery");
  assert.equal(card.fulfillmentLabel(result({ listing_type: "service" })), "In person");
  assert.equal(card.fulfillmentLabel(result({ reach: "ships", shippingPrice: 5 })), "Ships · +$5.00 shipping");
  assert.equal(card.fulfillmentLabel(result({ reach: "ships", shippingPrice: null })), "Ships");
  assert.equal(card.fulfillmentLabel(result({ reach: "online", listing_type: "digital" })), "Digital delivery");
  assert.equal(card.fulfillmentLabel(result({ reach: "online", listing_type: "service" })), "Online session");
  assert.equal(card.fulfillmentLabel(result({ reach: null })), null);
});

test("a card carries the seller's public city and a distance only for local results", () => {
  const local = card.toListingCard(result());
  assert.equal(local.place, "Oak Creek");
  assert.equal(local.distanceMiles, 4);
  assert.equal(local.sellerName, "Dana K.");
  assert.equal(local.typeLabel, "Product");

  // A shipped or online result is not "near" anyone, whatever the row says.
  assert.equal(card.toListingCard(result({ reach: "ships", distanceMiles: 77 })).distanceMiles, null);
  assert.equal(card.toListingCard(result({ reach: "online", distanceMiles: 2 })).distanceMiles, null);
});

test("a card says how often a repeating listing bills", () => {
  const suffix = (overrides) => card.toListingCard(result(overrides)).priceSuffix;
  assert.equal(suffix({ listing_type: "subscription", recurringInterval: "weekly" }), "/wk");
  assert.equal(suffix({ listing_type: "subscription", recurringInterval: null }), "/mo");
  assert.equal(suffix({ listing_type: "service", recurringInterval: null }), undefined);
  assert.equal(suffix({ listing_type: "subscription" }), undefined, "no schedule is claimed when it couldn't be looked up");
});

test("a card invents nothing for a listing with no seller or an unknown type", () => {
  const bare = card.toListingCard(result({ seller: null, listing_type: "mystery", reach: null, distanceMiles: null }));
  assert.equal(bare.sellerName, null);
  assert.equal(bare.place, null);
  assert.equal(bare.typeLabel, null);
  assert.equal(bare.fulfillment, null);
  assert.equal(bare.distanceMiles, null);
});

// ── Navigation ──────────────────────────────────────────────────────────────

test("guests only see navigation they can use; members get account and selling", () => {
  const nav = loadWith("src/components/layout/nav-items.ts", (name) => (name === "lucide-react" ? new Proxy({}, { get: (_t, key) => String(key) }) : require(name)));
  const hrefs = (viewer) => nav.sidebarGroups(viewer).flatMap((group) => group.entries.map((entry) => entry.href));

  const guest = hrefs({ signedIn: false, poster: false, admin: false });
  assert.deepEqual(guest, ["/", "/shop", "/jobs", "/shop/sell", "/how-it-works"]);

  const member = hrefs({ signedIn: true, poster: false, admin: false });
  assert.ok(member.includes("/dashboard") && member.includes("/dashboard/storefront"));
  assert.ok(!member.includes("/business") && !member.includes("/admin"));

  const admin = hrefs({ signedIn: true, poster: true, admin: true });
  assert.ok(admin.includes("/business") && admin.includes("/admin"));

  assert.equal(nav.activeHref("/", nav.MOBILE_TABS), "/");
  assert.equal(nav.activeHref("/shop/abc", nav.MOBILE_TABS), "/shop");
  assert.equal(nav.activeMobileTab("/jobs/post"), "/jobs");
  assert.equal(nav.activeMobileTab("/settings/ai-profile"), "/profile/me");
  assert.equal(nav.activeMobileTab("/store/some-shop"), null);
  // Someone else's profile is not "my account".
  assert.equal(nav.activeMobileTab("/profile/0a0a0a0a"), null);
  assert.equal(nav.activeMobileTab("/profile/me"), "/profile/me");
});

test("guests on phones get Sign in instead of tabs that need an account", () => {
  const nav = loadWith("src/components/layout/nav-items.ts", (name) => (name === "lucide-react" ? new Proxy({}, { get: (_t, key) => String(key) }) : require(name)));
  const hrefs = (signedIn) => nav.mobileTabs(signedIn).map((tab) => tab.href);
  assert.deepEqual(hrefs(false), ["/", "/shop", "/jobs", "/login"]);
  assert.deepEqual(hrefs(true), ["/", "/shop", "/jobs", "/messages", "/profile/me"]);
});

test("signed-out visitors are sent to the Founding 100 from the top bar and the sidebar", () => {
  const nav = loadWith("src/components/layout/nav-items.ts", (name) => (name === "lucide-react" ? new Proxy({}, { get: (_t, key) => String(key) }) : require(name)));
  assert.equal(nav.FOUNDERS_CTA.href, "/founders");
  assert.equal(nav.FOUNDERS_CTA.topBarLabel, "Get Started");
  assert.equal(nav.FOUNDERS_CTA.sidebarLabel, "Join the Founding 100");

  const read = (file) => readFileSync(resolve(__dirname, "..", file), "utf8");
  const navbar = read("src/components/layout/navbar.tsx");
  assert.ok(navbar.includes("FOUNDERS_CTA.href"), "top bar button points at the Founding 100");
  assert.ok(!navbar.includes('href="/signup"'), "top bar no longer sends guests straight to sign-up");
  const sidebar = read("src/components/layout/desktop-sidebar.tsx");
  assert.ok(sidebar.includes("FOUNDERS_CTA.href") && sidebar.includes("checked && !viewer.signedIn"),
    "sidebar card is for guests only, and waits for the session check so members never see it");
});

test("a card links to the seller's other listings and shows real sales only", () => {
  const withSeller = card.toListingCard(result({ seller: { id: "s1", first_name: "Dana", last_initial: "K", city: "Oak Creek" }, total_sold: 3 }));
  assert.equal(withSeller.sellerHref, "/shop/seller/s1");
  assert.equal(withSeller.soldCount, 3);
  const fresh = card.toListingCard(result({ total_sold: null }));
  assert.equal(fresh.sellerHref, null, "no id, no link");
  assert.equal(fresh.soldCount, 0);
  assert.equal(card.toListingCard(result({ total_sold: -4 })).soldCount, 0);
});

test("a city typed in lower or upper case is tidied; one with its own capitals is left alone", () => {
  assert.equal(card.tidyPlace("oak creek"), "Oak Creek");
  assert.equal(card.tidyPlace("  MILWAUKEE "), "Milwaukee");
  assert.equal(card.tidyPlace("fond du lac"), "Fond Du Lac");
  assert.equal(card.tidyPlace("winston-salem"), "Winston-Salem");
  assert.equal(card.tidyPlace("McFarland"), "McFarland");
  assert.equal(card.tidyPlace("De Pere"), "De Pere");
  assert.equal(card.tidyPlace(""), null);
  assert.equal(card.tidyPlace(null), null);
});

// ── Gig feed ────────────────────────────────────────────────────────────────

const bands = load("src/lib/distance-band.ts");
const gigFeed = loadWith("src/lib/gig-feed.ts", (name) => (name === "@/lib/distance-band" ? bands : require(name)));

test("a map pin is the centre of a grid cell, so nearby addresses share one pin", () => {
  const a = gigFeed.approximateArea(42.88412, -87.86198);
  const b = gigFeed.approximateArea(42.88999, -87.86001);
  assert.deepEqual(a, b, "two addresses in the same cell are indistinguishable");
  assert.deepEqual(a, { latitude: 42.885, longitude: -87.865 });
  // The pin is never the exact point, and is within the cell (about 1 km).
  assert.notEqual(a.latitude, 42.88412);
  assert.ok(Math.abs(a.latitude - 42.88412) <= 0.005 && Math.abs(a.longitude - -87.86198) <= 0.005);
});

test("a gig with no usable location gets no pin", () => {
  for (const [lat, lng] of [[null, null], [undefined, 1], ["x", 2], [0, 0], [91, 10], [10, 181], [Number.NaN, 1]]) {
    assert.equal(gigFeed.approximateArea(lat, lng), null);
  }
  assert.deepEqual(gigFeed.approximateArea("43.0389", "-87.9065"), { latitude: 43.035, longitude: -87.905 });
});

test("a visitor's location is coarsened before use", () => {
  assert.deepEqual(gigFeed.coarsen({ latitude: 42.884123, longitude: -87.861987 }), { latitude: 42.88, longitude: -87.86 });
});

test("default order is paid plans first, then newest", () => {
  const gig = (id, plan, createdAt, miles = null) => ({ id, plan, createdAt, miles });
  const ordered = gigFeed.sortGigs([
    gig("free-new", null, "2026-11-30"),
    gig("pro-old", "pro", "2026-11-01"),
    gig("elite-old", "elite", "2026-10-01"),
    gig("free-old", "free", "2026-11-02"),
  ], false).map((g) => g.id);
  assert.deepEqual(ordered, ["elite-old", "pro-old", "free-new", "free-old"]);
});

test("near-me order goes by distance band, not exact miles, with unknown locations last", () => {
  const gig = (id, miles, plan = null, createdAt = "2026-11-01") => ({ id, plan, createdAt, miles });
  const ordered = gigFeed.sortGigs([
    gig("unknown", null, "elite"),
    gig("far", 30),
    gig("near-b", 2.9, null, "2026-11-01"),
    gig("near-a", 1.1, null, "2026-10-01"),
    gig("closest", 0.4),
  ], true).map((g) => g.id);
  // 1.1 mi and 2.9 mi share a band, so the newer one leads: order doesn't leak which is closer.
  assert.deepEqual(ordered, ["closest", "near-b", "near-a", "far", "unknown"]);
  assert.equal(bands.distanceBandIndex(null), Number.MAX_SAFE_INTEGER);
  assert.equal(bands.distanceBandIndex(0.5), 0);
  assert.equal(bands.distanceBandIndex(500), 6);
});

// ── Plan copy matches what is charged ───────────────────────────────────────

test("no plan sells a gigger commission, since giggers pay none", () => {
  const { SUBSCRIPTION_TIERS } = load("src/lib/subscription-config.ts");
  for (const [key, tier] of Object.entries(SUBSCRIPTION_TIERS)) {
    assert.equal(tier.commission, undefined, `${key} has no commission rate`);
    assert.ok(!tier.features.some((feature) => /commission|keep 99/i.test(feature)), `${key} advertises no commission`);
  }
  const page = readFileSync(resolve(__dirname, "..", "src/app/(app)/subscription/page.tsx"), "utf8");
  const plans = readFileSync(resolve(__dirname, "..", "src/lib/plan-features.ts"), "utf8");
  for (const text of [page, plans]) assert.doesNotMatch(text, /% commission/);
  assert.match(plans, /Keep 100% of what you earn on gigs/);
  const terms = readFileSync(resolve(__dirname, "..", "src/app/(app)/terms/page.tsx"), "utf8");
  assert.match(terms, /Giggers pay no commission and keep 100% of the agreed gig price\./);
  assert.doesNotMatch(terms, /5% free, 3% pro, 1% elite/);
});

test("the order page doesn't end a sentence twice after a name like Gil G.", () => {
  const page = readFileSync(resolve(__dirname, "..", "src/app/(app)/orders/[id]/page.tsx"), "utf8");
  assert.doesNotMatch(page, /Message \{otherParty\}<\/>\}\./);
  assert.match(page, /\{otherParty\.endsWith\("\."\) \? "" : "\."\}/);
});

test("hirer fee copy says 10% with a $3 minimum, and plan savings are against 10%", () => {
  const read = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");
  const terms = read("src/app/(app)/terms/page.tsx");
  assert.match(terms, /10% without a business plan, 7% on Business Starter, 5% on Business Growth and 3% on Enterprise, with a \$3 minimum per hire\./);
  assert.doesNotMatch(terms, /7% free/);
  // Both plan pages show this shared list (tests/honest-promises.test.cjs).
  const plans = read("src/lib/plan-features.ts");
  assert.match(plans, /7% service fee[^"]*\(save 30%\)/);
  assert.match(plans, /5% service fee \(save 50%\)/);
  assert.match(plans, /3% service fee \(save 70%\)/);
  for (const path of ["src/lib/plan-features.ts", "src/app/(app)/subscription/page.tsx", "src/app/(app)/business/page.tsx"]) {
    assert.doesNotMatch(read(path), /save 29%|save 57%/, path);
  }
});
