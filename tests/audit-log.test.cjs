// The activity log: only server code can write to it, and it keeps events
// that happen with nobody signed in.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const read = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");

function loadAudit(insert) {
  const { outputText } = ts.transpileModule(read("src/lib/audit.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const modules = {
    "server-only": {},
    "@/lib/supabase/admin": { createAdminClient: () => ({ from: (table) => ({ insert: (row) => insert(table, row) }) }) },
    "@/lib/supabase/types": { asJson: (value) => value },
  };
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => modules[name], exports);
  return exports;
}

test("a browser can't call the activity log: it is a server-only module, not a server action", () => {
  const source = read("src/lib/audit.ts");
  assert.match(source, /^import "server-only";/);
  assert.doesNotMatch(source, /^\s*["']use server["']/m);
});

test("an event with nobody signed in is recorded", async () => {
  const rows = [];
  const { logAuditEvent } = loadAudit(async (table, row) => { rows.push([table, row]); return { error: null }; });
  await logAuditEvent(null, "auth.failed_login", "user", undefined, { reason: "wrong_password" });
  assert.deepEqual(rows, [["nexgigs_audit_log", {
    user_id: null, action: "auth.failed_login", resource_type: "user", resource_id: undefined,
    metadata: { reason: "wrong_password" },
  }]]);
});

test("a refused or failed write is logged and never breaks the caller", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  await loadAudit(async () => ({ error: { code: "42501" } })).logAuditEvent("u1", "auth.login");
  await loadAudit(async () => { throw new Error("down"); }).logAuditEvent("u1", "auth.login");
  assert.equal(logged.mock.callCount(), 2);
});

test("failed sign-ins don't store the email that was typed", () => {
  const events = read("src/lib/actions/auth.ts").match(/logAuditEvent\(null, "auth\.failed_login"[\s\S]*?\}\);/g);
  assert.equal(events.length, 2);
  for (const event of events) {
    assert.match(event, /emailHash: limitKey\(/);
    assert.doesNotMatch(event, /\bemail:/);
  }
});
