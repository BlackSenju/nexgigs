// Tapping a notification opens the page (and the part of it) the person needs.
// Links are untrusted data, so only allowed first-party paths are followed.
const assert = require("node:assert/strict");
const { readFileSync, readdirSync, statSync } = require("node:fs");
const { resolve, join } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const loaded = new Map();
function load(relativePath) {
  if (loaded.has(relativePath)) return loaded.get(relativePath);
  const { outputText } = ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  loaded.set(relativePath, exports);
  const localRequire = (name) => (name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`) : require(name));
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

const { isSafeNotificationLink, orderLink, ORDER_SECTIONS } = load("src/lib/notification-links.ts");
const { bouncedRefundCents, orderStatusCopy, sellerCanAct } = load("src/lib/shop-order-status.ts");

const ORDER = "e8fc7856-85de-49ec-8c12-6fa3601845a5";
const read = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");

test("order links open, with or without a section", () => {
  assert.equal(isSafeNotificationLink(`/orders/${ORDER}`), true, "order notifications used to be ignored");
  assert.equal(isSafeNotificationLink(`/orders/${ORDER}#order-refunds`), true);
  assert.equal(isSafeNotificationLink("/orders?view=sales"), true);
  assert.equal(isSafeNotificationLink("/messages?order=abc"), true);
  assert.equal(isSafeNotificationLink("/support"), true);
});

test("anything off-site or odd is never followed", () => {
  for (const bad of [
    null, undefined, 42, "", "orders/x", "https://evil.example/orders", "//evil.example", "/\\evil.example",
    "/orders\\..\\x", "javascript:alert(1)", "/ordersx", "/admin", "/orders/\u0000x", "/orders/x\n", `/orders/${"a".repeat(600)}`,
  ]) {
    assert.equal(isSafeNotificationLink(bad), false, String(bad));
  }
});

test("orderLink points at headings the order page really has", () => {
  assert.equal(orderLink(ORDER), `/orders/${ORDER}`);
  assert.equal(orderLink(ORDER, "actions"), `/orders/${ORDER}#seller-actions`);
  assert.equal(orderLink(ORDER, "refunds"), `/orders/${ORDER}#order-refunds`);
  assert.equal(orderLink(ORDER, "review"), `/orders/${ORDER}#order-review`);
  assert.equal(orderLink("a/b?c"), "/orders/a%2Fb%3Fc", "an id can't change the path");

  const pages = ["page.tsx", "seller-actions.tsx", "review-form.tsx"]
    .map((f) => read(`src/app/(app)/orders/[id]/${f}`)).join("\n");
  for (const id of Object.values(ORDER_SECTIONS)) {
    assert.match(pages, new RegExp(`<h2 id="${id}" className="scroll-mt-24`), `#${id} exists and clears the header`);
  }
});

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

test("every link a notification is sent with can be opened", () => {
  const literal = /link:\s*[`"'](\/[^`"'$]*)/g;
  const found = [];
  // Notifications are sent from src/lib (server actions and webhook helpers).
  for (const file of sourceFiles(resolve(__dirname, "../src/lib"))) {
    for (const match of readFileSync(file, "utf8").matchAll(literal)) found.push(match[1]);
  }
  assert.ok(found.length >= 3, "the scan found the senders");
  for (const link of found) assert.equal(isSafeNotificationLink(link), true, link);

  // Shop senders build links through orderLink, never by hand.
  for (const file of ["src/lib/shop-order-events.ts", "src/lib/shop-refund-events.ts", "src/lib/actions/shop-orders.ts"]) {
    assert.doesNotMatch(read(file), /link:\s*`\/orders/, file);
  }
  assert.match(read("src/app/(app)/notifications/page.tsx"), /isSafeNotificationLink\(notification\.link\)/);
});

const base = {
  payment_status: "paid", dispute_status: "none", needs_review: false, checkout_expires_at: "2026-12-01T00:00:00Z",
  total_cents: 900, refunded_cents: 0, fulfillment_status: "unfulfilled", paid_at: "2026-12-01T20:58:05Z",
};
const refund = (status, created_at, amount_cents = 900) => ({ status, created_at, amount_cents });

test("a bounced refund is only the newest refund, on an order that's on hold", () => {
  assert.equal(bouncedRefundCents(true, [refund("failed", "2026-12-01T21:00:41Z")]), 900);
  assert.equal(bouncedRefundCents(false, [refund("failed", "2026-12-01T21:00:41Z")]), null, "support cleared it");
  assert.equal(bouncedRefundCents(true, []), null);
  assert.equal(bouncedRefundCents(true, [
    refund("succeeded", "2026-12-02T10:00:00Z", 900), refund("failed", "2026-12-01T21:00:41Z"),
  ]), null, "a later refund went through");
  assert.equal(bouncedRefundCents(true, [
    refund("succeeded", "2026-12-01T10:00:00Z", 300), refund("failed", "2026-12-01T21:00:41Z", 600),
  ]), 600);
});

test("after a refund bounces, both people are told what happens next", () => {
  const held = { ...base, needs_review: true, bounced_refund_cents: 900 };
  const buyer = orderStatusCopy(held, "buyer", "jevaun C.");
  assert.equal(buyer.label, "Your refund didn't go through");
  assert.match(buyer.detail, /\$9\.00/);
  assert.match(buyer.detail, /contact support/);
  const seller = orderStatusCopy(held, "seller", "Test B.");
  assert.equal(seller.label, "A refund didn't go through");
  assert.match(seller.detail, /Test B\.'s card/);
  assert.match(seller.detail, /don't refund this order again/);
  for (const copy of [buyer, seller]) {
    assert.equal(copy.tone, "warning");
    assert.doesNotMatch(copy.detail, /escrow|guarantee/i);
    assert.doesNotMatch(copy.detail, /will get you|finishing the refund/, "no promised outcome");
  }
  // The seller's buttons stay hidden while support finishes it, like the database.
  assert.deepEqual(sellerCanAct(held), { fulfill: false, refund: false, cancel: false });
  // Other holds keep their own wording.
  assert.equal(orderStatusCopy({ ...base, needs_review: true }, "buyer", "x").label, "Payment under review");
});

test("the order page lists refunds that didn't go through and offers support", () => {
  const page = read("src/app/(app)/orders/[id]/page.tsx");
  assert.match(page, /shownRefunds\.length > 0 &&/);
  assert.match(page, /r\.status !== "failed" \|\| \(bounced !== null/, "declined attempts stay hidden");
  assert.match(page, /didn&apos;t go through/);
  assert.match(page, /bounced !== null &&[\s\S]*href="\/support"/);
});
