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
  assert.equal(card.fulfillmentLabel(result()), "Pickup, delivery or meetup");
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
