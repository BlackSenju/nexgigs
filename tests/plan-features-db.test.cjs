// The database half of the Pro and Elite features: who is due a High demand
// alert, that nobody gets one twice in a week, and who can touch the goals.
// Runs the real migrations in PGlite.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { before, beforeEach, test } = require("node:test");
const { SETUP } = require("./fixtures/marketplace-schema.cjs");

const read = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");
const MIGRATION = "20261225000000_plan_features.sql";
const MIGRATIONS = [
  "20261201000000_shop_city_search.sql",
  "20261202000000_shop_order_ledger.sql",
  "20261203000000_shop_fulfillment.sql",
  "20261207000000_shop_order_seller_actions.sql",
  "20261208000000_shop_order_messages_reviews.sql",
  "20261209000000_safety_reports_blocks_suspension.sql",
  "20261212000000_close_shop_and_account_deletion.sql",
  "20261213000000_admin_account_deletions.sql",
  MIGRATION,
];
// Columns production has that the shared stand-in leaves out.
const MORE = `
  alter table public.nexgigs_profiles add column if not exists latitude numeric, add column if not exists longitude numeric;
  alter table public.nexgigs_skills add column if not exists category text;
  alter table public.nexgigs_jobs add column if not exists category text, add column if not exists city text,
    add column if not exists state text, add column if not exists latitude numeric, add column if not exists longitude numeric,
    add column if not exists is_remote boolean default false, add column if not exists applications_count integer default 0,
    add column if not exists created_at timestamptz default now();
  create table if not exists public.nexgigs_subscriptions (
    user_id uuid primary key references public.nexgigs_profiles(id) on delete cascade, tier text not null, status text default 'active'
  );
  create table if not exists public.nexgigs_ai_usage (
    id uuid primary key default gen_random_uuid(), user_id uuid not null, feature text not null, used_at timestamptz not null default now()
  );
`;

let db;
let seq = 0;
const nextId = (prefix) => `${prefix}0000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
async function as(role, userId, sql, params) {
  const claims = JSON.stringify(userId ? { role, sub: userId } : { role });
  await db.exec(`reset role; select set_config('request.jwt.claims', '${claims}', false); set role ${role};`);
  try { return await db.query(sql, params); }
  finally { await db.exec("reset role; select set_config('request.jwt.claims', '', false);"); }
}
const service = (sql, params) => as("service_role", null, sql, params);
async function insert(table, row) {
  const cols = Object.keys(row);
  await db.query(`insert into public.${table} (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(row));
}
async function member({ tier = "pro", categories = ["Cleaning"], ...fields } = {}) {
  const id = nextId("7");
  await insert("nexgigs_profiles", { id, first_name: "Mia", last_initial: "X", city: "Milwaukee", state: "WI", is_gigger: true, ...fields });
  if (tier) await insert("nexgigs_subscriptions", { user_id: id, tier, status: "active" });
  for (const category of categories) await insert("nexgigs_skills", { user_id: id, category, skill_name: `${category} work` });
  return id;
}
let poster;
async function gig(fields = {}) {
  const id = nextId("9");
  await insert("nexgigs_jobs", { id, poster_id: poster, title: "Help", category: "Cleaning", city: "Milwaukee", state: "WI", ...fields });
  return id;
}
const gigs = async (n, fields) => { const ids = []; for (let i = 0; i < n; i++) ids.push(await gig(fields)); return ids; };
const due = async () => (await service("select * from public.nexgigs_demand_due()")).rows;
const claim = async (id, categories) =>
  (await service("select public.nexgigs_demand_claim($1, $2) as c", [id, categories])).rows.map((row) => row.c);

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  await db.exec(MORE);
  for (const name of MIGRATIONS) await db.exec(read(`supabase/migrations/${name}`));
  await db.exec(read(`supabase/migrations/${MIGRATION}`)); // safe to run twice
});
beforeEach(async () => {
  await db.exec("reset role; delete from public.nexgigs_demand_alerts; delete from public.nexgigs_applications; delete from public.nexgigs_jobs; delete from public.nexgigs_skills; delete from public.nexgigs_subscriptions; delete from public.nexgigs_blocks;");
  poster = await member({ tier: null, categories: [] });
});

test("3 gigs that still need people make a category busy; 2 don't", async () => {
  const id = await member();
  await gigs(2);
  assert.deepEqual(await due(), []);
  await gig();
  assert.deepEqual(await due(), [{ user_id: id, category: "Cleaning", gigs: 3 }]);
});

test("only Pro and Elite giggers get alerts, only while the plan is active", async () => {
  await gigs(3);
  const elite = await member({ tier: "elite" });
  await member({ tier: null });
  await member({ tier: "business_growth" });
  const lapsed = await member();
  await db.query("update public.nexgigs_subscriptions set status = 'past_due' where user_id = $1", [lapsed]);
  await member({ is_gigger: false });
  assert.deepEqual((await due()).map((row) => row.user_id), [elite]);
});

test("gigs with 3 applicants, closed, remote, old, or in another category don't count", async () => {
  await member();
  await gigs(2);
  await gig({ applications_count: 3 });
  await gig({ status: "hired" });
  await gig({ is_remote: true });
  await gig({ created_at: new Date(Date.now() - 31 * 864e5).toISOString() });
  await gig({ category: "Moving" });
  assert.deepEqual(await due(), []);
  await gig({ applications_count: 2 });
  assert.equal((await due())[0].gigs, 3);
});

test("a gigger's own gigs and ones they applied to don't count", async () => {
  const id = await member();
  const [first] = await gigs(3);
  await gigs(3, { poster_id: id });
  await insert("nexgigs_applications", { job_id: first, gigger_id: id });
  assert.deepEqual(await due(), []);
});

test("near means 25 miles when both places are known, and the same city when they aren't", async () => {
  const known = await member({ latitude: 43.0389, longitude: -87.9065 });
  const unknown = await member({ city: " milwaukee " });
  // Waukesha is about 17 miles from downtown Milwaukee; Madison is about 75.
  await gigs(3, { city: "Waukesha", latitude: 43.0117, longitude: -88.2315 });
  assert.deepEqual((await due()).map((row) => row.user_id), [known]);
  await db.exec("delete from public.nexgigs_jobs");
  await gigs(3, { city: "Madison", latitude: 43.0731, longitude: -89.4012 });
  assert.deepEqual(await due(), []);
  await gigs(3); // no saved place: matched by city for both
  assert.deepEqual((await due()).map((row) => row.user_id).sort(), [known, unknown].sort());
});

test("suspended members, blocked posters and accounts being deleted are left out", async () => {
  await gigs(3);
  await member({ suspended_at: new Date().toISOString() });
  await member({ deletion_requested_at: new Date().toISOString() });
  const blocked = await member();
  await insert("nexgigs_blocks", { blocker_id: poster, blocked_id: blocked });
  assert.deepEqual(await due(), []);
  const fine = await member();
  assert.deepEqual((await due()).map((row) => row.user_id), [fine]);
  await db.query("update public.nexgigs_profiles set suspended_at = now() where id = $1", [poster]);
  assert.deepEqual(await due(), [], "a suspended poster's gigs aren't open to anyone");
});

test("an alert goes out once a week per category, even if two runs overlap", async () => {
  const id = await member({ categories: ["Cleaning", "Moving"] });
  await gigs(3);
  assert.deepEqual(await claim(id, ["Cleaning"]), ["Cleaning"]);
  assert.deepEqual(await claim(id, ["Cleaning"]), [], "the second run gets nothing to send");
  assert.deepEqual(await due(), []);
  await gigs(3, { category: "Moving" });
  assert.deepEqual((await due()).map((row) => row.category), ["Moving"], "the other category has its own week");
  await db.exec("update public.nexgigs_demand_alerts set sent_at = now() - interval '6 days'");
  assert.equal((await due()).length, 1);
  // The daily run can start a little early, and must still count as a week.
  await db.exec("update public.nexgigs_demand_alerts set sent_at = now() - interval '6 days 23 hours'");
  assert.deepEqual((await due()).map((row) => row.category), ["Cleaning", "Moving"]);
  assert.deepEqual(await claim(id, ["Cleaning", "Moving"]).then((c) => c.sort()), ["Cleaning", "Moving"]);
});

test("two skills in one category still make one row with the right count", async () => {
  await member({ categories: ["Cleaning", "Cleaning"] });
  await gigs(3);
  assert.deepEqual((await due()).map((row) => row.gigs), [3]);
});

test("members can't run the alert functions or see who was alerted", async () => {
  const id = await member();
  for (const [role, who] of [["anon", null], ["authenticated", id]]) {
    await assert.rejects(as(role, who, "select * from public.nexgigs_demand_due()"), /permission denied/);
    await assert.rejects(as(role, who, "select public.nexgigs_demand_claim($1, array['Cleaning'])", [id]), /permission denied/);
    await assert.rejects(as(role, who, "select * from public.nexgigs_demand_alerts"), /permission denied/);
  }
});

const use = async (id, feature, limit) =>
  (await service("select outcome, claim_id, used from public.nexgigs_ai_claim($1, $2, $3)", [id, feature, limit])).rows[0];

test("an AI use is counted until the day's limit, and each feature has its own", async () => {
  const id = await member();
  assert.deepEqual([(await use(id, "pricing", 2)).outcome, (await use(id, "pricing", 2)).used], ["claimed", 2]);
  const full = await use(id, "pricing", 2);
  assert.deepEqual([full.outcome, full.claim_id, full.used], ["full", null, 2]);
  assert.equal((await use(id, "tips", 2)).outcome, "claimed");
  assert.equal((await use(await member(), "pricing", 2)).outcome, "claimed", "another member is separate");
  for (let i = 0; i < 5; i++) assert.equal((await use(id, "rewrite", null)).outcome, "claimed", "no limit");
  await db.query("update public.nexgigs_ai_usage set used_at = now() - interval '25 hours' where user_id = $1", [id]);
  assert.equal((await use(id, "pricing", 2)).used, 1, "yesterday's don't count");
});

test("the same gig counts once a day; a different gig needs another match", async () => {
  const id = await member();
  const first = await use(id, "instant_match:gig-1", 1);
  assert.equal(first.outcome, "claimed");
  assert.deepEqual([(await use(id, "instant_match:gig-1", 1)).outcome, (await use(id, "instant_match:gig-2", 1)).outcome], ["counted", "full"]);
  await service("delete from public.nexgigs_ai_usage where id = $1", [first.claim_id]);
  assert.equal((await use(id, "instant_match:gig-2", 1)).outcome, "claimed", "a match given back can be used");
});

test("members can't count or fake a use themselves", async () => {
  const id = await member();
  await assert.rejects(as("authenticated", id, "select * from public.nexgigs_ai_claim($1, 'tips', null)", [id]), /permission denied/);
  await assert.rejects(as("anon", null, "select * from public.nexgigs_ai_claim($1, 'tips', null)", [id]), /permission denied/);
  await assert.rejects(as("authenticated", id, "select public.record_ai_usage($1, 'instant_match:gig-1')", [id]), /Not allowed/);
  await assert.rejects(as("authenticated", id, "select public.record_ai_usage($1, 'tips')", [await member()]), /Not allowed/);
  // The version of the site that's live while this is applied still uses it.
  await as("authenticated", id, "select public.record_ai_usage($1, 'tips')", [id]);
  assert.equal((await use(id, "tips", 3)).used, 2);
});

const GOALS = "insert into public.nexgigs_earnings_goals (user_id, daily, weekly, monthly) values ($1, $2, 500, 2000)";
test("members read only their own goals and can't write any", async () => {
  const [mine, theirs] = [await member(), await member()];
  await service(GOALS, [mine, 80]);
  await service(GOALS, [theirs, 90]);
  assert.deepEqual((await as("authenticated", mine, "select daily from public.nexgigs_earnings_goals")).rows, [{ daily: 80 }]);
  await assert.rejects(as("anon", null, "select * from public.nexgigs_earnings_goals"), /permission denied/);
  await assert.rejects(as("authenticated", mine, "update public.nexgigs_earnings_goals set daily = 1"), /permission denied/);
  await assert.rejects(as("authenticated", await member(), GOALS, [mine, 1]), /permission denied/);
  await assert.rejects(service(GOALS, [await member(), 0]), /check constraint/);
});

test("erasing an account clears its goals and alert history", async () => {
  const id = await member();
  await service(GOALS, [id, 80]);
  await claim(id, ["Cleaning"]);
  await service("update public.nexgigs_profiles set deletion_requested_at = now(), deletion_scheduled_for = now() - interval '1 minute' where id = $1", [id]);
  assert.equal((await service("select public.nexgigs_erase_account($1) as r", [id])).rows[0].r.outcome, "erased");
  for (const table of ["nexgigs_earnings_goals", "nexgigs_demand_alerts"]) {
    assert.equal((await service(`select 1 from public.${table} where user_id = $1`, [id])).rows.length, 0, table);
  }
});
