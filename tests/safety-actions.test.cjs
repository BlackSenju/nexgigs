// The report and block server actions with a fake Supabase client, and a
// check that the profile columns the database now guards are only written
// with the service role.
const assert = require("node:assert/strict");
const { readFileSync, readdirSync, statSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const root = (path) => resolve(__dirname, "..", path);

function load(relativePath, overrides = {}, cache = new Map()) {
  if (cache.has(relativePath)) return cache.get(relativePath);
  const { outputText } = ts.transpileModule(readFileSync(root(relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  cache.set(relativePath, exports);
  const localRequire = (name) => overrides[name]
    ?? (name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`, overrides, cache) : require(name));
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

const ME = "b0000000-0000-4000-8000-000000000001";
const THEM = "c0000000-0000-4000-8000-000000000002";

function actions({ user = { id: ME }, rpc = async () => ({ data: { report_id: "r1", created: true }, error: null }), allowed = true } = {}) {
  const calls = { rpc: [], alerts: [] };
  const fakeClient = {
    auth: { getUser: async () => ({ data: { user } }) },
    rpc: async (fn, args) => { calls.rpc.push([fn, args]); return rpc(fn, args); },
  };
  const mod = load("src/lib/actions/safety.ts", {
    "@/lib/supabase/server": { createClient: () => fakeClient },
    "@/lib/admin-notify": { notifyAdmin: async (n) => { calls.alerts.push(n); return {}; } },
    "@/lib/request-limits": { withinLimit: async () => allowed },
    "@/lib/safe-error": { safeError: (_scope, _error, message) => message },
  });
  return { ...mod, calls };
}

test("a report is checked, sent to the database, and NexGigs is alerted once", async () => {
  const a = actions();
  assert.deepEqual(await a.submitReport({ targetType: "listing", targetId: THEM, reason: "scam", details: "Fake" }), { ok: true });
  assert.deepEqual(a.calls.rpc, [["nexgigs_report_submit", { p_target_type: "listing", p_target_id: THEM, p_reason: "scam", p_details: "Fake" }]]);
  assert.equal(a.calls.alerts.length, 1);
  assert.equal(a.calls.alerts[0].eventType, "report_submitted");
  assert.doesNotMatch(JSON.stringify(a.calls.alerts[0]), /Fake/, "the alert doesn't carry what was written");

  // Reporting the same thing again updates the report without a second alert.
  const again = actions({ rpc: async () => ({ data: { report_id: "r1", created: false }, error: null }) });
  await again.submitReport({ targetType: "listing", targetId: THEM, reason: "scam" });
  assert.equal(again.calls.alerts.length, 0);
});

test("bad reports never reach the database", async () => {
  const a = actions();
  for (const input of [
    { targetType: "planet", targetId: THEM, reason: "scam" },
    { targetType: "member", targetId: "not-a-uuid", reason: "scam" },
    { targetType: "member", targetId: THEM, reason: "rude" },
    { targetType: "member", targetId: THEM, reason: "other", details: "x".repeat(1001) },
  ]) {
    const result = await a.submitReport(input);
    assert.equal(result.ok, false, JSON.stringify(input));
  }
  assert.equal(a.calls.rpc.length, 0);
  assert.equal((await actions({ user: null }).submitReport({ targetType: "member", targetId: THEM, reason: "scam" })).ok, false);
  const limited = actions({ allowed: false });
  assert.match((await limited.submitReport({ targetType: "member", targetId: THEM, reason: "scam" })).error, /a lot of reports/);
  assert.equal(limited.calls.rpc.length, 0);
});

test("the database's own sentences are shown; its internal errors are not", async () => {
  const said = actions({ rpc: async () => ({ data: null, error: { code: "22023", message: "You can't report yourself" } }) });
  assert.equal((await said.submitReport({ targetType: "member", targetId: THEM, reason: "scam" })).error, "You can't report yourself");
  const internal = actions({ rpc: async () => ({ data: null, error: { code: "42501", message: "permission denied for table nexgigs_reports" } }) });
  assert.equal((await internal.submitReport({ targetType: "member", targetId: THEM, reason: "scam" })).error,
    "We couldn't send that report. Please try again.");
});

test("block and unblock call the database for a real member id only", async () => {
  const a = actions({ rpc: async () => ({ data: null, error: null }) });
  assert.deepEqual(await a.blockMember(THEM), { ok: true });
  assert.deepEqual(await a.unblockMember(THEM), { ok: true });
  assert.deepEqual(a.calls.rpc, [["nexgigs_block_member", { p_user_id: THEM }], ["nexgigs_unblock_member", { p_user_id: THEM }]]);
  assert.equal((await a.blockMember("x")).ok, false);
  assert.equal(a.calls.rpc.length, 2);
  const self = actions({ rpc: async () => ({ data: null, error: { code: "22023", message: "You can't block yourself" } }) });
  assert.equal((await self.blockMember(ME)).error, "You can't block yourself");
});

// ── Guarded profile columns ────────────────────────────────────────────

const GUARDED = [
  "is_admin", "verification_tier", "identity_verified", "background_checked", "business_verified",
  "persona_inquiry_id", "persona_verified_at", "checkr_candidate_id", "checkr_report_id", "checkr_status",
  "checkr_completed_at", "stripe_connect_account_id", "stripe_customer_id", "followers_count",
  "following_count", "suspended_at", "suspension_reason",
];

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith("database.types.ts") ? [path] : [];
  });
}

test("the guarded profile columns are written with the service role, never a member's session", () => {
  const writes = /([\w.()]+)\s*\.from\("nexgigs_profiles"\)\s*\.(?:update|upsert|insert)\(\{([^}]*)\}/g;
  const offenders = [];
  let found = 0;
  for (const file of sourceFiles(root("src"))) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(writes)) {
      const [, receiver, body] = match;
      const columns = GUARDED.filter((column) => new RegExp(`\\b${column}\\s*:`).test(body));
      if (columns.length === 0) continue;
      found += 1;
      const adminReceiver = receiver === "createAdminClient()"
        || new RegExp(`(const|let)\\s+${receiver.replace(/[().]/g, "\\$&")}\\b[^;\\n]*=\\s*createAdminClient\\(\\)`).test(source)
        || new RegExp(`\\b${receiver}\\s*=\\s*createAdminClient\\(\\)`).test(source);
      if (!adminReceiver) offenders.push(`${file.replace(root(""), "")}: ${receiver} writes ${columns.join(", ")}`);
    }
  }
  assert.ok(found >= 8, `found ${found} guarded writes; the pattern may have stopped matching`);
  assert.deepEqual(offenders, []);
});

test("the migration guards exactly these columns", () => {
  const sql = readFileSync(root("supabase/migrations/20261209000000_safety_reports_blocks_suspension.sql"), "utf8");
  const tuple = sql.match(/if \(new\.id, ([\s\S]+?)\)\s+is distinct from/)[1];
  const guarded = tuple.match(/new\.(\w+)/g).map((c) => c.slice(4));
  assert.deepEqual(["id", ...guarded].slice(1).sort(), [...GUARDED].sort());
});

test("Report and Block are on every page they belong on", () => {
  const pages = {
    "src/app/(app)/profile/[id]/page.tsx": /type: "member"/,
    "src/app/(app)/shop/[id]/page.tsx": /type: "listing"/,
    "src/app/store/[slug]/page.tsx": /type: "storefront"/,
    "src/app/(app)/jobs/[id]/page.tsx": /type: "gig"/,
    "src/app/(app)/orders/[id]/page.tsx": /type: "order"/,
    "src/app/(app)/messages/page.tsx": /setReportingMessageId\(msg\.id\)[\s\S]*<ReportDialog[\s\S]*targetType="message"/,
    "src/app/(app)/settings/page.tsx": /href="\/settings\/blocked"/,
    "src/app/(app)/admin/page.tsx": /<ReportsTab\b/,
  };
  for (const [file, pattern] of Object.entries(pages)) assert.match(readFileSync(root(file), "utf8"), pattern, file);
});

test("dialog titles don't stack a question mark on the initial's period", () => {
  const { askAbout } = load("src/lib/safety.ts");
  assert.equal(askAbout("Block", "Test B."), "Block Test B?");
  assert.equal(askAbout("Unblock", "this member"), "Unblock this member?");
});

test("suspending from a report refreshes the admin Users list", () => {
  const tab = readFileSync(root("src/app/(app)/admin/reports-tab.tsx"), "utf8");
  assert.match(tab, /adminSuspendUser[\s\S]*onMemberSuspended\?\.\(\)/);
  assert.match(readFileSync(root("src/app/(app)/admin/page.tsx"), "utf8"),
    /<ReportsTab onMemberSuspended=\{[^}]*getAdminUsers\(\)\.then\(setUsers\)/);
});
