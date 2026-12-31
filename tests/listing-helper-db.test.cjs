// Where AI calls are counted (nexgigs_ai_calls): only the server may read or
// write it, and a row is a feature, an outcome, a model and two token counts,
// with no member and no text. Runs the real migration in PGlite with
// Supabase's default grants.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { before, test } = require("node:test");
const { SETUP } = require("./fixtures/marketplace-schema.cjs");

const MIGRATION = readFileSync(resolve(__dirname, "../supabase/migrations/20261231050000_ai_calls.sql"), "utf8");
const MEMBER = "70000000-0000-4000-8000-000000000001";
const ROW = ["listing_draft", "drafted", "claude-sonnet-5-6", 812, 240];
const INSERT = "insert into public.nexgigs_ai_calls (feature, outcome, model, input_tokens, output_tokens) values ($1, $2, $3, $4, $5)";

let db;
async function as(role, userId, sql, params) {
  const claims = JSON.stringify(userId ? { role, sub: userId } : { role });
  await db.exec(`reset role; select set_config('request.jwt.claims', '${claims}', false); set role ${role};`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claims', '', false);");
  }
}
const service = (sql, params) => as("service_role", null, sql, params);
const denied = (promise) =>
  assert.rejects(promise, (error) => { assert.match(String(error.message), /permission denied/); return true; });

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  await db.exec(MIGRATION);
  await db.exec(MIGRATION); // safe to apply twice
});

test("the server saves a call's token counts and can add them up", async () => {
  await service(INSERT, ROW);
  await service(INSERT, ["listing_draft", "broke_rules", "claude-sonnet-5-6", 800, 300]);
  const { rows } = await service(
    "select feature, count(*)::int as calls, sum(input_tokens)::int as input, sum(output_tokens)::int as output from public.nexgigs_ai_calls group by 1");
  assert.deepEqual(rows, [{ feature: "listing_draft", calls: 2, input: 1612, output: 540 }]);
});

test("a row holds no member and no text", async () => {
  const { rows } = await db.query(
    "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'nexgigs_ai_calls' order by 1");
  assert.deepEqual(rows.map((row) => row.column_name), ["created_at", "feature", "id", "input_tokens", "model", "outcome", "output_tokens"]);
});

test("nobody reads or writes it from the browser", async () => {
  for (const [role, id] of [["anon", null], ["authenticated", MEMBER]]) {
    await denied(as(role, id, "select * from public.nexgigs_ai_calls"));
    await denied(as(role, id, INSERT, ROW));
    await denied(as(role, id, "delete from public.nexgigs_ai_calls"));
  }
});

test("token counts can't be negative, and a past row can't be rewritten", async () => {
  await assert.rejects(service(INSERT, ["listing_draft", "drafted", "claude-sonnet-5-6", -1, 240]), /check constraint/);
  await assert.rejects(service(INSERT, ["listing_draft", "drafted", "claude-sonnet-5-6", 812, -5]), /check constraint/);
  await assert.rejects(service(INSERT, ["", "drafted", "claude-sonnet-5-6", 1, 1]), /check constraint/);
  await denied(service("update public.nexgigs_ai_calls set input_tokens = 0"));
});
