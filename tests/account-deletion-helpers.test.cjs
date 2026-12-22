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
  const here = relativePath.slice(0, relativePath.lastIndexOf("/"));
  const localRequire = (name) => name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`)
    : name.startsWith("./") ? load(`${here}/${name.slice(2)}.ts`)
    : require(name);
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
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

test("deletion emails keep the usual email-settings link, never a link to delete the account", () => {
  const { deletionRequestedEmail, accountErasedEmail } = load("src/lib/emails/account.ts");
  const requested = deletionRequestedEmail({ firstName: "Sam <b>", scheduledFor: "2027-01-01T04:24:42Z" });
  assert.equal(requested.subject, "Your NexGigs account will be deleted on December 31, 2026");
  assert.match(requested.html, /Sam &lt;b&gt;/, "names are escaped");
  assert.match(requested.html, /href="https:\/\/nexgigs\.com\/login\?redirect=\/account\/leaving"/);
  assert.match(requested.html, /Sign in before December 31, 2026 to keep it\./, "dated preview text");
  for (const { html } of [requested, accountErasedEmail()]) {
    assert.match(html, /href="https:\/\/nexgigs\.com\/settings\?tab=notifications"[^>]*>Unsubscribe</);
    assert.doesNotMatch(html, /account\/delete/);
    assert.doesNotMatch(html, /escrow/i);
  }
});

test("public profile and seller pages hide suspended and leaving members, and say when a shop is closed", () => {
  for (const page of ["src/app/(app)/profile/[id]/page.tsx", "src/app/(app)/shop/seller/[id]/page.tsx"]) {
    const source = readFileSync(resolve(__dirname, "..", page), "utf8");
    assert.match(source, /rpc\("nexgigs_is_suspended"/, page);
    // Fail closed: only a clear "not hidden" shows the member.
    assert.match(source, /(hidden|hiddenRes\.data) !== false/, page);
    assert.doesNotMatch(source, /(hidden|hiddenRes\.data) === true/, page);
  }
  const seller = readFileSync(resolve(__dirname, "..", "src/app/(app)/shop/seller/[id]/page.tsx"), "utf8");
  assert.match(seller, /shop_closed_at/);
  assert.match(seller, /This shop is closed for now\./);
});

// ── Admin tools and the shared clean-up steps ──────────────────────────────

/** Loads a module with some imports replaced, for server code that talks to Supabase and Stripe. */
function loadWith(relativePath, stubs) {
  const { outputText } = ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  const localRequire = (name) => name in stubs ? stubs[name]
    : name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`)
    : require(name);
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

const quiet = (fn) => async () => {
  const original = console.error;
  console.error = () => {};
  try { await fn(); } finally { console.error = original; }
};

function fakeAdmin({ listError = null, deleteError = null, plan = null } = {}) {
  const calls = [];
  const admin = {
    storage: {
      from: (bucket) => ({
        list: async (folder) => { calls.push(`list ${bucket}/${folder}`); return listError ? { data: null, error: listError } : { data: [], error: null }; },
        remove: async () => ({ error: null }),
      }),
    },
    from: () => {
      // Awaitable at any point in a chain of .eq() filters, like the real query builder.
      const done = { eq: () => done, then: (resolve) => resolve({ error: null }) };
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: plan, error: null }) }) }),
        update: () => done,
        delete: () => done,
      };
    },
    auth: { admin: { deleteUser: async (id, soft) => { calls.push(`deleteUser ${id} ${soft}`); return { error: deleteError }; } } },
  };
  return { admin, calls };
}

const erasure = loadWith("src/lib/account-erasure.ts", {
  "server-only": {},
  "@/lib/supabase/admin": { createAdminClient: () => { throw new Error("not in tests"); } },
  "@/lib/stripe": { stripe: {} },
  "@/lib/notifications": {},
  "@/lib/stripe-plans": {},
});

test("clean-up runs every step and reports none failed when all is well", async () => {
  const { admin, calls } = fakeAdmin();
  assert.deepEqual(await erasure.runCleanupSteps(admin, "u1", "test"), []);
  assert.ok(calls.includes("list avatars/u1"));
  assert.ok(calls.includes("list portfolio/shop_u1"));
  assert.ok(calls.includes("deleteUser u1 true"), "the sign-in is soft-deleted");
});

test("a sign-in that's already gone counts as done, so a retry is harmless", async () => {
  for (const deleteError of [{ status: 404, message: "User not found" }, { code: "user_not_found" }]) {
    const { admin } = fakeAdmin({ deleteError });
    assert.deepEqual(await erasure.runCleanupSteps(admin, "u1", "test"), []);
  }
});

test("each failed step is named, and the others still run", quiet(async () => {
  const { admin, calls } = fakeAdmin({ listError: { message: "storage is down" }, deleteError: { status: 500, message: "boom" } });
  assert.deepEqual(await erasure.runCleanupSteps(admin, "u1", "test"), ["files", "signIn"]);
  assert.ok(calls.includes("deleteUser u1 true"), "a files failure doesn't stop the sign-in step");
}));

test("database sentences raised on purpose are shown; permission errors aren't", quiet(async () => {
  assert.equal(erasure.accountSqlError("t", { code: "P0001", message: "Finish your open orders and gigs before deleting your account" }, "fallback"),
    "Finish your open orders and gigs before deleting your account");
  assert.equal(erasure.accountSqlError("t", { code: "42501", message: "permission denied for table nexgigs_account_deletions" }, "fallback"), "fallback");
  assert.equal(erasure.accountSqlError("t", { code: "23505", message: "duplicate key" }, "fallback"), "fallback");
}));

test("every clean-up step the job can note has a label for the admin page", () => {
  const { CLEANUP_STEP_LABELS } = load("src/lib/account-deletion.ts");
  for (const step of [...erasure.CLEANUP_STEPS, "audit"]) assert.ok(CLEANUP_STEP_LABELS[step], step);
  for (const label of Object.values(CLEANUP_STEP_LABELS)) assert.doesNotMatch(label, /escrow/i);
});

test("every admin deletion action checks for an admin, and every change is rate limited and audited", () => {
  const source = readFileSync(resolve(__dirname, "../src/lib/actions/admin-deletions.ts"), "utf8");
  const bodies = source.split(/\nexport async function /).slice(1);
  assert.equal(bodies.length, 5);
  for (const body of bodies) {
    const name = body.slice(0, body.indexOf("("));
    assert.match(body, /await (isAdmin|adminId)\(\)/, `${name} checks for an admin`);
    if (!/^get|^adminFind/.test(name)) {
      assert.match(body, /withinLimit\("adminDeletionPerUser"/, `${name} is rate limited`);
      assert.match(body, /logAuditEvent\(id, "admin\.action"/, `${name} is audited`);
    }
  }
  assert.match(source, /p_by: id/, "the admin who started it is recorded");
});

test("the daily job notes postponements and clean-up problems for the admin page", () => {
  const source = readFileSync(resolve(__dirname, "../src/app/api/cron/account-deletions/route.ts"), "utf8");
  assert.match(source, /nexgigs_note_deletion_postponed/);
  assert.match(source, /nexgigs_note_erase_problems/);
  assert.match(source, /runCleanupSteps\(/);
});
