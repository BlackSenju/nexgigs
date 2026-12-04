// Where Founding 100 sign-ups came from (?src= on /founders links).
// Run: node --test tests/founder-signup-source.test.cjs
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "src");
const MIGRATION = "supabase/migrations/20261220000000_founder_signup_source.sql";

/** Loads src/lib/founders.ts (it only imports zod). */
function loadFounders() {
  const file = path.join(SRC, "lib", "founders.ts");
  const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(require, mod, mod.exports);
  return mod.exports;
}

const founders = loadFounders();
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), "utf8");

test("source codes are cleaned to lowercase letters, digits, - and _", () => {
  const clean = founders.normalizeSignupSource;
  assert.equal(clean("instagram"), "instagram");
  assert.equal(clean(" Instagram "), "instagram");
  assert.equal(clean("TikTok"), "tiktok");
  assert.equal(clean("Flyer Barbershop"), "flyer-barbershop");
  assert.equal(clean("flyer_mke-2"), "flyer_mke-2");
  assert.equal(clean("a".repeat(founders.SIGNUP_SOURCE_MAX)), "a".repeat(founders.SIGNUP_SOURCE_MAX));
});

test("odd source codes are dropped, never an error", () => {
  const clean = founders.normalizeSignupSource;
  assert.equal(clean(""), null);
  assert.equal(clean("   "), null);
  assert.equal(clean("<script>"), null);
  assert.equal(clean("insta.gram"), null);
  assert.equal(clean("ñandú"), null);
  assert.equal(clean("a".repeat(founders.SIGNUP_SOURCE_MAX + 1)), null);
  assert.equal(clean(undefined), null);
  assert.equal(clean(["instagram"]), null);
  assert.equal(clean(42), null);
  // Labels the admin tab uses itself.
  assert.equal(clean("invite"), null);
  assert.equal(clean(" Unknown "), null);
});

test("the sign-up form accepts any source value without failing", () => {
  const base = { firstName: "Tasha", email: "tasha@example.com", zipCode: "53206", offers: "sell", device: "iphone", consent: true };
  for (const source of [undefined, "instagram", "Bad Code!", 7, ""]) {
    assert.equal(founders.founderSignupSchema.safeParse({ ...base, source }).success, true, `source ${String(source)}`);
  }
});

test("suggested link codes all pass the cleaner unchanged", () => {
  for (const source of founders.SIGNUP_SOURCES) assert.equal(founders.normalizeSignupSource(source), source);
});

test("sign-ups are counted per source, most first, with the launch area split out", () => {
  const counts = founders.countSignupSources([
    { source: "instagram", inLaunchArea: true },
    { source: "tiktok", inLaunchArea: false },
    { source: "instagram", inLaunchArea: false },
    { source: null, inLaunchArea: true },
    { source: "invite", inLaunchArea: true },
    { source: "instagram", inLaunchArea: true },
  ]);
  assert.deepEqual(counts, [
    { source: "instagram", total: 3, inLaunchArea: 2 },
    { source: "invite", total: 1, inLaunchArea: 1 },
    { source: "tiktok", total: 1, inLaunchArea: 0 },
    { source: "unknown", total: 1, inLaunchArea: 1 },
  ]);
  assert.deepEqual(founders.countSignupSources([]), []);
});

test("the page reads ?src= then utm_source, and the action stores the cleaned code", () => {
  const page = read("src/app/founders/page.tsx");
  assert.match(page, /normalizeSignupSource\(first\(searchParams\.src\) \?\? first\(searchParams\.utm_source\)\)/);
  assert.match(page, /<FoundersForm [^>]*source=\{source\}/);
  const form = read("src/app/founders/founders-form.tsx");
  assert.match(form, /ref: referralCode, source, website/);
  const action = read("src/lib/actions/founders.ts");
  assert.match(action, /signup_source: normalizeSignupSource\(data\.source\)/);
  const admin = read("src/lib/actions/admin-founders.ts");
  assert.match(admin, /signup_source/);
  assert.match(admin, /row\.signup_source \?\? \(row\.referred_by \? "invite" : null\)/);
});

let db;

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  // Just enough of the table for this migration.
  await db.exec("create table public.nexgigs_founders (id serial primary key, email text not null);");
  const sql = read(MIGRATION);
  await db.exec(sql);
  await db.exec(sql); // safe to apply twice
});

test("the database keeps clean codes and refuses anything the server wouldn't send", async () => {
  for (const ok of ["instagram", "flyer-barbershop", "flyer_mke-2", "a".repeat(32)]) {
    await db.query("insert into public.nexgigs_founders (email, signup_source) values ($1, $2)", [`${ok}@x.test`, ok]);
  }
  await db.query("insert into public.nexgigs_founders (email, signup_source) values ('none@x.test', null)");
  for (const bad of ["Instagram", "insta.gram", "", "a".repeat(33), "x y"]) {
    await assert.rejects(
      db.query("insert into public.nexgigs_founders (email, signup_source) values ('bad@x.test', $1)", [bad]),
      /nexgigs_founders_signup_source_check/,
      `refuses ${JSON.stringify(bad)}`,
    );
  }
});

test("everything the cleaner returns passes the database check", async () => {
  const samples = [" Instagram ", "Flyer Barbershop", "TikTok", "email", "a".repeat(32)];
  for (const sample of samples) {
    const code = founders.normalizeSignupSource(sample);
    assert.ok(code);
    await db.query("insert into public.nexgigs_founders (email, signup_source) values ($1, $2)", [`c-${code}@x.test`, code]);
  }
});
