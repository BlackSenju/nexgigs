// "Get featured" requests from nexgigs.com/feature (Behind the Business).
// Run: node --test tests/feature-requests.test.cjs
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");
const MIGRATION = "supabase/migrations/20261221000000_feature_requests.sql";
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), "utf8");

const loaded = new Map();
/** Loads a src/ module as CommonJS, resolving "@/..." to other src/ modules. */
function load(relative) {
  if (loaded.has(relative)) return loaded.get(relative);
  const { outputText } = ts.transpileModule(read(relative), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const mod = { exports: {} };
  loaded.set(relative, mod.exports);
  const localRequire = (name) => (name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`) : require(name));
  new Function("require", "module", "exports", outputText)(localRequire, mod, mod.exports);
  return mod.exports;
}

const feature = load("src/lib/feature-requests.ts");
const founders = load("src/lib/founders.ts");

const BASE = {
  name: "Tasha Jones",
  businessName: "Tasha's Kitchen",
  whatTheyDo: "Home-cooked meal prep",
  zipCode: "53206",
  email: "tasha@example.com",
  consent: true,
};
const parse = (overrides) => feature.featureRequestSchema.safeParse({ ...BASE, ...overrides });
const firstError = (result) => result.error.issues[0].message;

// ---- Validation ----

test("a complete request passes, with optional fields left blank", () => {
  const result = parse({ phone: "", contactPref: "", link: "", note: "" });
  assert.equal(result.success, true);
  assert.equal(result.data.phone, undefined);
  assert.equal(result.data.link, undefined);
});

test("name, business, what it does and zip are required", () => {
  assert.equal(firstError(parse({ name: "" })), "Enter your name");
  assert.equal(firstError(parse({ name: undefined })), "Enter your name");
  assert.equal(firstError(parse({ businessName: "  " })), "Enter your business name");
  assert.equal(firstError(parse({ whatTheyDo: undefined })), "Tell us what your business does");
  assert.equal(firstError(parse({ zipCode: undefined })), "Enter your zip code");
  assert.equal(firstError(parse({ consent: false })), "Tick the box so we can contact you about the video");
});

test("what the business does is one short line", () => {
  assert.equal(firstError(parse({ whatTheyDo: "Cakes\nand pies" })), "Keep it to one line");
  assert.equal(parse({ whatTheyDo: "x".repeat(120) }).success, true);
  assert.equal(parse({ whatTheyDo: "x".repeat(121) }).success, false);
});

test("any 5-digit US zip is accepted; outside Milwaukee is marked, not refused", () => {
  for (const zip of ["53206", "60601", "10001", "90210"]) assert.equal(parse({ zipCode: zip }).success, true, zip);
  for (const zip of ["5320", "532066", "abcde", "53206-1234"]) assert.equal(parse({ zipCode: zip }).success, false, zip);
  const at = "2026-12-09T12:00:00.000Z";
  assert.equal(feature.featureRequestRow(parse({ zipCode: "53206" }).data, at).in_launch_area, true);
  assert.equal(feature.featureRequestRow(parse({ zipCode: "60601" }).data, at).in_launch_area, false);
});

test("an email or a phone number is needed, either one is enough", () => {
  assert.equal(firstError(parse({ email: "", phone: "" })), "Give us an email or a phone number so we can reach you");
  assert.equal(parse({ email: "", phone: "414-555-0123" }).success, true);
  assert.equal(parse({ email: "tasha@example.com", phone: "" }).success, true);
  assert.equal(firstError(parse({ email: "not-an-email" })), "Enter a valid email");
  assert.equal(firstError(parse({ email: "", phone: "555-0123" })), "Enter a 10-digit US phone number");
});

test("emails that could break the repeat lookup are refused", () => {
  for (const email of ['"a,b"@example.com', "a b@example.com", "a,b@example.com", "a(b)@example.com"]) {
    assert.equal(parse({ email }).success, false, email);
  }
});

test("phone numbers are stored as 10 digits", () => {
  const clean = feature.normalizePhone;
  assert.equal(clean("(414) 555-0123"), "4145550123");
  assert.equal(clean("414.555.0123"), "4145550123");
  assert.equal(clean("+1 414 555 0123"), "4145550123");
  assert.equal(clean("14145550123"), "4145550123");
  for (const bad of ["555-0123", "114-555-0123", "414-555-0123 ext 4", "call me", "", undefined, 4145550123]) {
    assert.equal(clean(bad), null, String(bad));
  }
  assert.equal(parse({ phone: "(414) 555-0123" }).data.phone, "4145550123");
  assert.equal(feature.formatPhone("4145550123"), "(414) 555-0123");
});

test("the best way to reach them has to match what they gave", () => {
  assert.equal(parse({ contactPref: "email" }).success, true);
  assert.equal(firstError(parse({ contactPref: "text" })), "Add your phone number, or pick email");
  assert.equal(firstError(parse({ email: "", phone: "4145550123", contactPref: "email" })), "Add your email, or pick call or text");
  assert.equal(parse({ phone: "4145550123", contactPref: "call" }).success, true);
  assert.equal(firstError(parse({ contactPref: "fax" })), "Choose call, text or email");
});

test("Instagram or website is one handle or address; the note is short", () => {
  assert.equal(parse({ link: "@tashaskitchen" }).success, true);
  assert.equal(parse({ link: "https://tashaskitchen.com" }).success, true);
  assert.equal(firstError(parse({ link: "my site is tasha.com" })), "Enter one Instagram handle or web address");
  assert.equal(parse({ note: "x".repeat(500) }).success, true);
  assert.equal(firstError(parse({ note: "x".repeat(501) })), "Keep this under 500 characters");
});

// ---- ?src= handling ----

test("any source value is accepted by the form and cleaned like the Founders form", () => {
  for (const source of [undefined, "card", "Flyer", "Bad Code!", 7, ""]) {
    assert.equal(parse({ source }).success, true, `source ${String(source)}`);
  }
  const at = "2026-12-09T12:00:00.000Z";
  assert.equal(feature.featureRequestRow(parse({ source: " Card " }).data, at).signup_source, "card");
  assert.equal(feature.featureRequestRow(parse({ source: "postcard" }).data, at).signup_source, "postcard");
  assert.equal(feature.featureRequestRow(parse({ source: "<script>" }).data, at).signup_source, null);
  assert.equal(feature.featureRequestRow(parse({ source: "invite" }).data, at).signup_source, null);
});

test("printed codes pass the shared cleaner unchanged", () => {
  for (const code of ["card", "flyer", "postcard", "youtube", "feature"]) assert.equal(founders.normalizeSignupSource(code), code);
});

test("the Founding 100 invite carries the same source, or 'feature' when there was none", () => {
  assert.equal(feature.foundersInviteHref("card"), "/founders?src=card");
  assert.equal(feature.foundersInviteHref(" Flyer "), "/founders?src=flyer");
  assert.equal(feature.foundersInviteHref(undefined), "/founders?src=feature");
  assert.equal(feature.foundersInviteHref("bad code!"), "/founders?src=feature");
});

test("the page reads ?src= then utm_source, and the form and action pass it through", () => {
  const page = read("src/app/feature/page.tsx");
  assert.match(page, /normalizeSignupSource\(first\(searchParams\.src\) \?\? first\(searchParams\.utm_source\)\)/);
  assert.match(page, /<FeatureForm source=\{source\} \/>/);
  const form = read("src/app/feature/feature-form.tsx");
  assert.match(form, /consent: consent as true, source, website/);
  assert.match(form, /foundersInviteHref\(source\)/);
  const lib = read("src/lib/feature-requests.ts");
  assert.match(lib, /signup_source: normalizeSignupSource\(data\.source\)/);
});

// ---- Prefill for the Founding 100 form ----

test("the Founders prefill uses the first name and skips what Founders would refuse", () => {
  const data = parse({}).data;
  assert.deepEqual(feature.foundersPrefillFrom(data), {
    firstName: "Tasha", email: "tasha@example.com", zipCode: "53206", businessName: "Tasha's Kitchen",
  });
  const phoneOnly = parse({ email: "", phone: "4145550123" }).data;
  assert.equal("email" in feature.foundersPrefillFrom(phoneOnly), false);
});

test("a stored prefill is read back safely", () => {
  const parseStored = feature.parseFoundersPrefill;
  assert.deepEqual(parseStored(JSON.stringify({ firstName: "Tasha", zipCode: "53206" })), { firstName: "Tasha", zipCode: "53206" });
  assert.deepEqual(parseStored(null), {});
  assert.deepEqual(parseStored("not json"), {});
  assert.deepEqual(parseStored("[1,2]"), {});
  assert.deepEqual(parseStored(JSON.stringify({ firstName: 7, zipCode: "532066", address: "123 Main St" })), {});
});

test("the prefill travels in sessionStorage, never in the URL", () => {
  const form = read("src/app/feature/feature-form.tsx");
  assert.match(form, /sessionStorage\.setItem\(FOUNDERS_PREFILL_KEY/);
  const foundersForm = read("src/app/founders/founders-form.tsx");
  assert.match(foundersForm, /sessionStorage\.getItem\(FOUNDERS_PREFILL_KEY\)/);
  assert.match(foundersForm, /sessionStorage\.removeItem\(FOUNDERS_PREFILL_KEY\)/);
  assert.doesNotMatch(feature.foundersInviteHref("card"), /@|email|zip|name/i);
});

// ---- No street or home address, ever ----

const ADDRESS = /address|street|addr\b|address-line|street-address/i;

test("the form never asks for a street or home address", () => {
  const form = read("src/app/feature/feature-form.tsx");
  const inputs = form.match(/<(Input|Textarea|input|textarea)\b[^>]*>/g) ?? [];
  assert.ok(inputs.length >= 8, "found the form's fields");
  for (const field of inputs) assert.doesNotMatch(field, ADDRESS, field);
  assert.doesNotMatch(form, /autoComplete="(street-address|address-line\d|address-level\d)"/);
});

test("an address sent to the server is dropped before it reaches the table", () => {
  const result = parse({ address: "123 Main St", street: "Main St", homeAddress: "x" });
  assert.equal(result.success, true);
  for (const key of ["address", "street", "homeAddress"]) assert.equal(key in result.data, false, key);
  const row = feature.featureRequestRow(result.data, "2026-12-09T12:00:00.000Z");
  for (const key of Object.keys(row)) assert.doesNotMatch(key, ADDRESS, key);
  for (const key of Object.keys(feature.featureRequestSchema.shape)) assert.doesNotMatch(key, ADDRESS, key);
});

test("the table has no address column", () => {
  const sql = read(MIGRATION);
  const body = sql.match(/create table if not exists public\.nexgigs_feature_requests \(([\s\S]*?)\n\);/)[1];
  const columns = body.split("\n").map((l) => l.trim()).filter((l) => /^[a-z_]+ /.test(l)).map((l) => l.split(" ")[0]);
  assert.ok(columns.includes("zip_code"));
  for (const column of columns) assert.doesNotMatch(column, ADDRESS, column);
});

// ---- Page wording and content rules ----

test("the page uses the approved wording", () => {
  const page = read("src/app/feature/page.tsx");
  for (const line of [
    "Behind the Business",
    "We&apos;d like to feature your business.",
    "A short video about you and your business, on the NexGigs YouTube channel.",
    "We visit for about an hour.",
    "You show us around and answer a few questions.",
    "You see the video before it goes up.",
    "Nothing. You don&apos;t pay us. We don&apos;t pay you.",
  ]) assert.ok(page.includes(line), line);
  const form = read("src/app/feature/feature-form.tsx");
  assert.ok(form.includes('"Feature my business"'));
  assert.ok(form.includes("Thanks. We&apos;ll be in touch."));
  assert.ok(form.includes('href="/privacy"'));
});

test("no banned claims: no escrow, counters, badges, prices, hiring promises, fake activity or dates", () => {
  const files = ["src/app/feature/page.tsx", "src/app/feature/feature-form.tsx"].map(read).join("\n");
  for (const banned of [
    /escrow/i, /verified/i, /get hired/i, /near you/i, /spots? (left|remaining)/i, /\$\d/, /\bfee/i,
    /as seen/i, /\bviews?\b/i, /subscribers/i, /episodes?/i, /within \d|in \d+ (days|weeks)|this week|soon/i,
    /we'll film|we will film|guaranteed/i,
  ]) assert.doesNotMatch(files, banned, String(banned));
});

test("joining NexGigs is optional: the thank-you says so and links to /founders", () => {
  const form = read("src/app/feature/feature-form.tsx");
  assert.match(form, /You don&apos;t need to join NexGigs to be featured/);
  assert.match(form, /Join the Founding 100/);
});

// ---- Spam care, alerts and access ----

test("the action uses the honeypot, a per-address limit and the service role", () => {
  const action = read("src/lib/actions/feature-requests.ts");
  assert.match(action, /^"use server";/);
  assert.match(action, /if \(input\.website\) return done;/);
  assert.match(action, /withinLimit\("featureRequestPerIp", clientAddress\(headers\(\)\)\)/);
  assert.match(action, /createAdminClient\(\)/);
  assert.match(action, /eventType: "feature_request"/);
  // The honeypot check comes before anything is saved or sent.
  assert.ok(action.indexOf("if (input.website)") < action.indexOf(".insert(row)"));
  assert.ok(action.indexOf(".insert(row)") < action.indexOf("notifyAdmin("));
  const form = read("src/app/feature/feature-form.tsx");
  assert.match(form, /id="website" name="website" tabIndex=\{-1\}/);
});

test("Discord gets the business and zip only; contact details go to the email and admin tab", () => {
  const notify = read("src/lib/admin-notify.ts");
  const block = notify.slice(notify.indexOf('if (n.eventType === "feature_request")'));
  const discordCall = block.slice(0, block.indexOf("return;"));
  assert.doesNotMatch(discordCall, /Email|Phone|Name|Note/);
});

test("the page is public and the admin tab is wired in", () => {
  const { isProtectedPath } = load("src/lib/route-access.ts");
  assert.equal(isProtectedPath("/feature"), false);
  assert.ok(!fs.existsSync(path.join(ROOT, "src/app/(app)/feature")), "no clashing /feature route");
  const admin = read("src/app/(app)/admin/page.tsx");
  assert.match(admin, /"Features"/);
  assert.match(admin, /\{tab === "Features" && <FeatureRequestsTab \/>\}/);
  const list = read("src/lib/actions/admin-feature-requests.ts");
  assert.match(list, /if \(!\(await isAdmin\(\)\)\) return \{ ok: false, error: "Admin access required\." \};/);
});

// ---- The migration ----

let db;

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
  `);
  const sql = read(MIGRATION);
  await db.exec(sql);
  await db.exec(sql); // safe to apply twice
});

const insert = (overrides = {}) => {
  const row = {
    contact_name: "Tasha", business_name: "Tasha's Kitchen", what_they_do: "Meal prep", zip_code: "53206",
    in_launch_area: true, email: "tasha@example.com", phone: null, contact_pref: null, signup_source: null,
    consented_at: "2026-12-09T12:00:00Z", ...overrides,
  };
  const keys = Object.keys(row);
  return db.query(
    `insert into public.nexgigs_feature_requests (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")})`,
    keys.map((k) => row[k]),
  );
};

test("the table keeps what the server sends", async () => {
  await insert();
  await insert({ email: null, phone: "4145550123", contact_pref: "text", signup_source: "card" });
  await insert({ zip_code: "60601", in_launch_area: false, signup_source: "flyer_mke-2" });
});

test("the table refuses rows the server would never send", async () => {
  await assert.rejects(insert({ email: null, phone: null }), /nexgigs_feature_requests_reachable_check/);
  await assert.rejects(insert({ zip_code: "5320" }), /check/);
  await assert.rejects(insert({ phone: "555-0123" }), /check/);
  await assert.rejects(insert({ contact_pref: "fax" }), /check/);
  for (const bad of ["Card", "insta.gram", "", "a".repeat(33), "x y"]) {
    await assert.rejects(insert({ signup_source: bad }), /nexgigs_feature_requests_signup_source_check/, `refuses ${JSON.stringify(bad)}`);
  }
});

test("the source rule matches the Founders table and everything the cleaner returns", async () => {
  const foundersSql = read("supabase/migrations/20261220000000_founder_signup_source.sql");
  const rule = (sql) => sql.match(/signup_source ~ '([^']+)'/)[1];
  assert.equal(rule(read(MIGRATION)), rule(foundersSql));
  for (const sample of [" Card ", "Flyer Barbershop", "postcard", "youtube", "a".repeat(32)]) {
    const code = founders.normalizeSignupSource(sample);
    assert.ok(code);
    await insert({ signup_source: code });
  }
});

test("row level security is on, with no policies and no public access", async () => {
  const { rows: [table] } = await db.query(
    "select relrowsecurity from pg_class where oid = 'public.nexgigs_feature_requests'::regclass",
  );
  assert.equal(table.relrowsecurity, true);
  const { rows: policies } = await db.query("select 1 from pg_policies where tablename = 'nexgigs_feature_requests'");
  assert.equal(policies.length, 0);
  for (const role of ["anon", "authenticated"]) {
    for (const privilege of ["select", "insert", "update", "delete"]) {
      const { rows: [check] } = await db.query(
        "select has_table_privilege($1, 'public.nexgigs_feature_requests', $2) as allowed", [role, privilege],
      );
      assert.equal(check.allowed, false, `${role} ${privilege}`);
    }
  }
  const { rows: [server] } = await db.query(
    "select has_table_privilege('service_role', 'public.nexgigs_feature_requests', 'insert') as allowed",
  );
  assert.equal(server.allowed, true);
});
