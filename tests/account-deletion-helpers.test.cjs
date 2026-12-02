// How deletion blockers are read from the database and shown to the member.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

function load(relativePath) {
  const { outputText } = ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(require, exports);
  return exports;
}

const { parseBlockers, describeBlocker, formatDeletionDate, BLOCKER_KINDS, DELETION_GRACE_DAYS } =
  load("src/lib/account-deletion.ts");

test("only well-formed blockers are kept", () => {
  assert.deepEqual(parseBlockers(null), []);
  assert.deepEqual(parseBlockers({ kind: "sell" }), []);
  assert.deepEqual(parseBlockers([
    { kind: "sell", id: "o1", title: "Lamp" },
    { kind: "gig", id: "j1" },
    { kind: "nope", id: "x" },
    { kind: "buy", id: 7 },
    null,
    "sell",
  ]), [
    { kind: "sell", id: "o1", title: "Lamp" },
    { kind: "gig", id: "j1", title: null },
  ]);
});

test("every blocker says what to do, and orders link to the order", () => {
  for (const kind of BLOCKER_KINDS) {
    const { text, href } = describeBlocker({ kind, id: "o1", title: "Lamp" });
    assert.ok(text.length > 10, kind);
    assert.doesNotMatch(text, /escrow/i, kind);
    if (["sell", "buy", "dispute", "refund"].includes(kind)) assert.equal(href, "/orders/o1", kind);
  }
  assert.equal(describeBlocker({ kind: "gig", id: "j1", title: null }).href, "/gigs");
  assert.equal(describeBlocker({ kind: "admin", id: "u1", title: null }).href, null);
  assert.match(describeBlocker({ kind: "buy", id: "o1", title: null }).text, /^An order hasn't reached you/);
  assert.match(describeBlocker({ kind: "sell", id: "o1", title: "Lamp" }).text, /“Lamp”/);
});

test("dates are shown as the US calendar day, and the grace period is 30 days", () => {
  assert.equal(DELETION_GRACE_DAYS, 30);
  // 3 a.m. UTC is still the evening before in Chicago.
  assert.equal(formatDeletionDate("2027-01-03T03:00:00Z"), "January 2, 2027");
});

test("the database and the app agree on the grace period and blocker kinds", () => {
  const sql = readFileSync(resolve(__dirname, "..", "supabase/migrations/20261212000000_close_shop_and_account_deletion.sql"), "utf8");
  assert.match(sql, new RegExp(`interval '${DELETION_GRACE_DAYS} days'`));
  for (const kind of BLOCKER_KINDS) assert.match(sql, new RegExp(`'${kind}'`), kind);
});
