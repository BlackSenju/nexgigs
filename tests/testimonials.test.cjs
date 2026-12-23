// Testimonials about NexGigs: who may post, what an admin approves, what the
// public sees, and that it goes when the account does. Runs the real
// migrations in PGlite with Supabase's default grants.
const assert = require("node:assert/strict");
const { existsSync, readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { before, test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");
const { SELLER, SETUP } = require("./fixtures/marketplace-schema.cjs");

const read = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");
function load(path) {
  const { outputText } = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((n) => (n.startsWith("@/") ? load(`src/${n.slice(2)}.ts`) : require(n)), exports);
  return exports;
}

const MIGRATIONS = [
  "20261201000000_shop_city_search.sql",
  "20261202000000_shop_order_ledger.sql",
  "20261203000000_shop_fulfillment.sql",
  "20261207000000_shop_order_seller_actions.sql",
  "20261208000000_shop_order_messages_reviews.sql",
  "20261209000000_safety_reports_blocks_suspension.sql",
  "20261212000000_close_shop_and_account_deletion.sql",
  "20261213000000_admin_account_deletions.sql",
  "20261223000000_testimonials.sql",
];

let db;
let seq = 0;
const nextId = (prefix) => `${prefix}0000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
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
const mine = async (id, sql, params) => (await as("authenticated", id, sql, params)).rows[0]?.r;
const shown = async (limit = 12) =>
  (await as("anon", null, "select public.nexgigs_testimonials_public($1) as r", [limit])).rows[0].r;
const rejects = (promise, pattern) =>
  assert.rejects(promise, (error) => { assert.match(String(error.message), pattern); return true; });

const lib = load("src/lib/testimonials.ts");
const QUOTE = "Hired help the same week and paid in the app.";
async function member(fields = {}) {
  const row = { id: nextId("7"), first_name: "Mia", last_initial: "X", avatar_url: "https://img.test/mia.jpg", ...fields };
  const cols = Object.keys(row);
  await db.query(`insert into public.nexgigs_profiles (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, cols.map((c) => row[c]));
  return row.id;
}
const hire = (poster, gigger, status) => db.query(
  "insert into public.nexgigs_hired_jobs (poster_id, gigger_id, status) values ($1, $2, $3)", [poster, gigger, status]);
const order = (buyer, seller, fields = {}) => {
  const row = {
    buyer_id: buyer, seller_id: seller, idempotency_key: nextId("f"), payment_status: "paid",
    fulfillment_status: "fulfilled", fulfilled_at: "2026-12-10T00:00:00Z", dispute_status: "none", fulfillment_method: "pickup",
    subtotal_cents: 2000, total_cents: 2000, fee_bps: 1000, platform_fee_cents: 200, paid_at: "2026-12-09T00:00:00Z", ...fields,
  };
  const cols = Object.keys(row);
  return db.query(`insert into public.nexgigs_shop_orders (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, cols.map((c) => row[c]));
};
const submit = (id, { rating = 5, quote = QUOTE, role = "hirer", photo = false } = {}) =>
  mine(id, "select public.nexgigs_testimonial_submit($1, $2, $3, $4) as r", [rating, quote, role, photo]);
const own = (id) => mine(id, "select public.nexgigs_my_testimonial() as r");
/** What the admin action does: only the version the admin read. */
const review = async (id, status, version) => (await service(
  "update public.nexgigs_testimonials set status = $2, reviewed_at = now() where member_id = $1 and version = $3 returning member_id",
  [id, status, version])).rows.length;
const adminList = async () =>
  lib.toAdminTestimonials((await service("select public.nexgigs_testimonials_admin() as r")).rows[0].r);
async function hirer(fields) {
  const id = await member(fields);
  await hire(id, SELLER, "completed");
  return id;
}

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  for (const name of MIGRATIONS) await db.exec(read(`supabase/migrations/${name}`));
  await db.exec(read("supabase/migrations/20261223000000_testimonials.sql")); // safe to apply twice
});

// ── Who can post ───────────────────────────────────────────────────────

test("only finished work counts, and it decides the role", async () => {
  const a = await member();
  const b = await member();
  for (const status of ["awaiting_payment", "active", "done", "problem", "releasing", "cancelling", "cancelled"]) await hire(a, b, status);
  await order(a, b, { fulfillment_status: "unfulfilled", fulfilled_at: null });
  await order(a, b, { payment_status: "refunded", refunded_cents: 2000 });
  await order(a, b, { dispute_status: "open" });
  await order(a, b, { dispute_status: "lost" });
  assert.deepEqual(await own(a), { is_admin: false, roles: [], testimonial: null });
  await rejects(submit(a), /once you've finished a gig or a shop order/);

  await hire(a, b, "completed");
  assert.deepEqual((await own(a)).roles, ["hirer"]);
  assert.deepEqual((await own(b)).roles, ["gigger"]);
  await order(b, a);
  assert.deepEqual((await own(a)).roles, ["hirer", "seller"]);
  assert.deepEqual((await own(b)).roles, ["gigger", "buyer"]);
  await rejects(submit(a, { role: "buyer" }), /Pick a role you've finished work in/);
  await rejects(submit(a, { role: null }), /Pick a role/);
  assert.equal((await submit(a, { role: "seller" })).status, "pending");
});

test("stars and length are checked, and spaces don't count", async () => {
  const id = await hirer();
  for (const rating of [0, 6, null]) await rejects(submit(id, { rating }), /1 to 5 stars/);
  for (const quote of ["Too short", ` ${"x".repeat(19)} `, "x".repeat(401), null]) await rejects(submit(id, { quote }), /between 20 and 400/);
  await submit(id, { quote: `  ${"x".repeat(400)}  ` });
  assert.equal((await own(id)).testimonial.quote.length, 400);
});

test("signed-out visitors, suspended members, members leaving and admins can't post", async () => {
  await rejects(as("anon", null, "select public.nexgigs_testimonial_submit(5, $1, 'hirer', false)", [QUOTE]), /permission denied/);
  const admin = await hirer({ is_admin: true });
  await rejects(submit(admin), /admins can't post/);
  assert.equal((await own(admin)).is_admin, true);
  const suspended = await hirer();
  await service("update public.nexgigs_profiles set suspended_at = now() where id = $1", [suspended]);
  await rejects(submit(suspended), /can't post right now/);
  const leaving = await hirer();
  await service("update public.nexgigs_profiles set deletion_requested_at = now() where id = $1", [leaving]);
  await rejects(submit(leaving), /can't post right now/);
});

// ── Approval ───────────────────────────────────────────────────────────

test("nothing shows until it's approved, and a changed one hides again", async () => {
  const id = await hirer({ first_name: "Ann" });
  const names = async () => (await shown()).map((t) => t.first_name);
  const first = await submit(id);
  assert.ok(!(await names()).includes("Ann"), "waiting");
  assert.equal(await review(id, "approved", first.version), 1);
  assert.ok((await names()).includes("Ann"), "approved");

  const second = await submit(id, { quote: "Different words that nobody has approved." });
  assert.notEqual(second.version, first.version);
  assert.ok(!(await names()).includes("Ann"), "changed");
  assert.equal(await review(id, "approved", first.version), 0, "an old approval can't publish new words");
  assert.equal(await review(id, "declined", second.version), 1);
  assert.ok(!(await names()).includes("Ann"), "declined");
});

test("removing and posting again can't reuse a version an admin has open", async () => {
  const id = await hirer();
  const first = await submit(id);
  await mine(id, "select public.nexgigs_testimonial_remove() as r");
  const second = await submit(id, { quote: "Completely different words, not read yet." });
  assert.equal(await review(id, "approved", first.version), 0);
  assert.equal((await own(id)).testimonial.status, "pending");
  assert.equal(await review(id, "approved", second.version), 1);
});

test("a new photo comes off and a new name waits again; other profile changes do nothing", async () => {
  const id = await hirer({ first_name: "Eve" });
  await review(id, "approved", (await submit(id, { photo: true })).version);
  const find = async (name) => (await shown()).find((t) => t.first_name === name);
  const set = (sql) => as("authenticated", id, `update public.nexgigs_profiles set ${sql} where id = auth.uid()`);
  await set("bio = 'New bio'");
  assert.ok((await find("Eve")).photo);
  await set("avatar_url = 'https://img.test/other.jpg'");
  assert.equal((await find("Eve")).photo, null);
  await set("avatar_url = 'https://img.test/third.jpg'");
  assert.equal((await find("Eve")).photo, null, "doesn't come back by itself");
  const before = (await adminList()).find((t) => t.memberId === id).version;
  await set("first_name = 'Buy my course'");
  assert.equal(await find("Buy my course"), undefined);
  assert.equal(await review(id, "approved", before), 0, "the admin hasn't seen the new name");
});

test("it hides when the work behind it is refunded, and the admin sees why", async () => {
  const id = await member({ first_name: "Flo" });
  await order(id, SELLER);
  await review(id, "approved", (await submit(id, { role: "buyer" })).version);
  const visible = async () => (await shown()).some((t) => t.first_name === "Flo");
  const hidden = async () => (await adminList()).find((t) => t.memberId === id).hidden;
  assert.equal(await visible(), true);
  assert.equal(await hidden(), null);
  await db.query("update public.nexgigs_shop_orders set payment_status = 'refunded', refunded_cents = 2000 where buyer_id = $1", [id]);
  assert.equal(await visible(), false);
  assert.equal(await hidden(), "work");
  await service("update public.nexgigs_profiles set suspended_at = now() where id = $1", [id]);
  assert.equal(await hidden(), "account");
});

test("the public gets a name, initial and role, and the photo only with permission", async () => {
  const id = await hirer({ first_name: "Bo", last_initial: "K" });
  await review(id, "approved", (await submit(id, { photo: false })).version);
  const find = async () => (await shown()).find((t) => t.first_name === "Bo");
  assert.deepEqual(await find(), { rating: 5, quote: QUOTE, role: "hirer", first_name: "Bo", last_initial: "K", photo: null });
  await review(id, "approved", (await submit(id, { photo: true })).version);
  assert.equal((await find()).photo, "https://img.test/mia.jpg");
  assert.ok((await shown(1)).length === 1 && (await shown(0)).length === 0);
});

test("members can't approve their own, or read the table or the roles helper", async () => {
  const id = await hirer();
  await submit(id);
  for (const sql of [
    "update public.nexgigs_testimonials set status = 'approved'",
    "insert into public.nexgigs_testimonials (member_id, rating, quote, role, status) values (auth.uid(), 5, 'x', 'hirer', 'approved')",
    "select * from public.nexgigs_testimonials",
    "delete from public.nexgigs_testimonials",
    "select public.nexgigs_testimonial_roles(auth.uid())",
    "select public.nexgigs_testimonials_admin()",
    "select nextval('public.nexgigs_testimonial_version_seq')",
  ]) await rejects(as("authenticated", id, sql), /permission denied/);
  await rejects(as("anon", null, "select public.nexgigs_my_testimonial()"), /permission denied/);
});

// ── Coming down ────────────────────────────────────────────────────────

test("it hides while a member is suspended or leaving, and returns if they come back", async () => {
  const id = await hirer({ first_name: "Cy" });
  await review(id, "approved", (await submit(id)).version);
  const visible = async () => (await shown()).some((t) => t.first_name === "Cy");
  for (const column of ["suspended_at", "deletion_requested_at"]) {
    await service(`update public.nexgigs_profiles set ${column} = now() where id = $1`, [id]);
    assert.equal(await visible(), false, column);
    await service(`update public.nexgigs_profiles set ${column} = null where id = $1`, [id]);
    assert.equal(await visible(), true, column);
  }
});

test("a member can take theirs down, and only theirs", async () => {
  const [a, b] = [await hirer(), await hirer()];
  await submit(a);
  await submit(b);
  assert.equal(await mine(a, "select public.nexgigs_testimonial_remove() as r"), true);
  assert.equal(await mine(a, "select public.nexgigs_testimonial_remove() as r"), false);
  assert.equal((await own(a)).testimonial, null);
  assert.ok((await own(b)).testimonial);
});

test("erasing the account deletes the testimonial", async () => {
  const id = await hirer();
  await submit(id);
  await service("update public.nexgigs_profiles set deletion_requested_at = now(), deletion_scheduled_for = now() - interval '1 minute' where id = $1", [id]);
  const { rows } = await service("select public.nexgigs_erase_account($1) as r", [id]);
  assert.equal(rows[0].r.outcome, "erased");
  assert.equal((await service("select 1 from public.nexgigs_testimonials where member_id = $1", [id])).rows.length, 0);
});

// ── What the pages do with it ──────────────────────────────────────────

test("the form's rules match the database's", () => {
  const sql = read("supabase/migrations/20261223000000_testimonials.sql");
  assert.ok(sql.includes(`char_length(quote) between ${lib.QUOTE_MIN} and ${lib.QUOTE_MAX}`));
  assert.ok(sql.includes(`role in (${lib.TESTIMONIAL_ROLES.map((r) => `'${r}'`).join(", ")})`));
  assert.ok(sql.includes(`status in (${lib.TESTIMONIAL_STATUSES.map((s) => `'${s}'`).join(", ")})`));
});

test("the form's input is cleaned and checked", () => {
  const parse = (over) => lib.testimonialSchema.safeParse({ rating: 5, quote: QUOTE, role: "hirer", showPhoto: false, ...over });
  assert.equal(parse({ quote: "  Found   help\n\nthe same week.  " }).data.quote, "Found help the same week.");
  for (const bad of [{ rating: 0 }, { rating: 4.5 }, { quote: `a${" ".repeat(40)}b` }, { quote: "x".repeat(401) }, { role: "admin" }, { showPhoto: "yes" }]) {
    assert.equal(parse(bad).success, false, JSON.stringify(bad).slice(0, 60));
  }
});

test("what the database returns reads back, and anything odd is dropped", async () => {
  const id = await hirer({ first_name: "Dee", last_initial: "" });
  const { version } = await submit(id);
  const mine = lib.toMyTestimonial(await own(id));
  assert.deepEqual(mine, { isAdmin: false, roles: ["hirer"], testimonial: { rating: 5, quote: QUOTE, role: "hirer", showPhoto: false, status: "pending" } });
  await review(id, "approved", version);
  const dee = lib.toPublicTestimonials(await shown()).find((t) => t.firstName === "Dee");
  assert.equal(lib.displayName(dee.firstName, dee.lastInitial), "Dee");
  assert.equal(lib.displayName("Bea", "B"), "Bea B.");
  assert.deepEqual(lib.toPublicTestimonials([{ rating: 9 }, null, "x"]), []);
  assert.deepEqual(lib.toPublicTestimonials(null), []);
  assert.equal(lib.toMyTestimonial({ roles: ["boss"] }), null);
});

test("the section stays off the page when there's nothing approved, and says NexGigs picks", () => {
  const section = read("src/components/testimonials/testimonial-section.tsx");
  assert.match(section, /if \(testimonials\.length === 0\) return null;/);
  assert.match(section, /NexGigs chooses which ones to show/);
  assert.match(read("src/lib/testimonials-feed.ts"), /rpc\("nexgigs_testimonials_public"/);
});

test("only admins approve, and only the version they read", () => {
  const admin = read("src/lib/actions/admin-testimonials.ts");
  assert.equal(admin.match(/if \(!\(await isAdmin\(\)\)\) return/g).length, 2, "both actions check first");
  assert.match(admin, /\.eq\("version", version\)/);
  assert.match(read("src/app/(app)/admin/page.tsx"), /\{tab === "Testimonials" && <TestimonialsTab \/>\}/);
});

test("posting is moderated and limited, and Discord never gets the words", () => {
  const action = read("src/lib/actions/testimonials.ts");
  assert.ok(action.indexOf("moderateContent(quote)") < action.indexOf('rpc("nexgigs_testimonial_submit"'));
  assert.match(action, /withinLimit\("testimonialPerUser", user\.id\)/);
  const notify = read("src/lib/admin-notify.ts");
  const block = notify.slice(notify.indexOf('if (n.eventType === "testimonial")'));
  assert.doesNotMatch(block.slice(0, block.indexOf("return;")), /Words/);
});

test("the member page needs an account, and its notification link opens", () => {
  assert.equal(load("src/lib/route-access.ts").isProtectedPath(lib.TESTIMONIAL_PATH), true);
  assert.equal(load("src/lib/notification-links.ts").isSafeNotificationLink(lib.TESTIMONIAL_PATH), true);
  assert.ok(existsSync(resolve(__dirname, "..", "src/app/(app)/settings/testimonial/page.tsx")));
  assert.match(read("src/app/(app)/settings/page.tsx"), /href="\/settings\/testimonial"/);
});
