// Loads production's legacy objects (copied from staging, holes included), the
// storefront migrations and the RLS hardening migration into PGlite with
// Supabase's default grants, then checks each hole is closed while the app's
// own paths (owner reads and writes, server actions using the user's session,
// the service role, triggers) still work.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test, before } = require("node:test");

const ALICE = "a0000000-0000-4000-8000-000000000001"; // free gigger
const BOB = "b0000000-0000-4000-8000-000000000002"; // business growth
const CAROL = "c0000000-0000-4000-8000-000000000003"; // unrelated user
const POSTER = "d0000000-0000-4000-8000-000000000004"; // job poster
const USERS = [ALICE, BOB, CAROL, POSTER];

const SHIM = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  insert into auth.users (id) values ${USERS.map((id) => `('${id}')`).join(", ")};
`;

const MIGRATIONS = [
  "20260424_storefronts_phase_1.sql",
  "20261130000000_storefront_moderation_and_slug_history.sql",
];
const HARDENING = "20261204000000_prod_rls_hardening.sql";
const migration = (name) => readFileSync(resolve(__dirname, "../supabase/migrations", name), "utf8");

const JOB = "e0000000-0000-4000-8000-000000000001";
const HIRED = "f0000000-0000-4000-8000-000000000001";
const ITEM = "90000000-0000-4000-8000-000000000001";

let db;

async function as(role, userId, sql, params) {
  const claims = JSON.stringify(userId ? { role, sub: userId } : { role });
  await db.exec(`reset role; select set_config('request.jwt.claims', '${claims}', false); set role ${role};`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
  }
}
const user = (id, sql, params) => as("authenticated", id, sql, params);
const anon = (sql, params) => as("anon", null, sql, params);
const service = (sql, params) => as("service_role", null, sql, params);
const admin = (sql, params) => db.query(sql, params);

async function rejects(promise, pattern) {
  await assert.rejects(promise, (error) => { assert.match(String(error.message), pattern); return true; });
}
const DENIED = /permission denied|row-level security|Not allowed/;

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SHIM);
  await db.exec(readFileSync(resolve(__dirname, "fixtures/prod-legacy-schema.sql"), "utf8"));
  for (const file of MIGRATIONS) await db.exec(migration(file));
  await db.exec(migration(HARDENING));
  // Running it twice must be safe.
  await db.exec(migration(HARDENING));

  await admin(`insert into public.nexgigs_profiles (id, first_name) values
    ('${ALICE}', 'Alice'), ('${BOB}', 'Bob'), ('${CAROL}', 'Carol'), ('${POSTER}', 'Pat')`);
  await admin(`insert into public.nexgigs_jobs (id, poster_id, title) values ('${JOB}', '${POSTER}', 'Fix fence')`);
  await service(`insert into public.nexgigs_subscriptions (user_id, tier, price_monthly, stripe_subscription_id, status)
    values ('${BOB}', 'business_growth', 49, 'sub_secret_bob', 'active'),
           ('${CAROL}', 'pro', 9, 'sub_secret_carol', 'cancelled')`);
});

test("users can no longer set their own subscription tier", async () => {
  await rejects(user(ALICE, `insert into nexgigs_subscriptions (user_id, tier, status) values ($1, 'elite', 'active')`, [ALICE]), DENIED);
  await rejects(user(BOB, `update nexgigs_subscriptions set tier = 'enterprise' where user_id = $1`, [BOB]), DENIED);
  await rejects(user(ALICE, `delete from nexgigs_subscriptions where user_id = $1`, [BOB]), DENIED);
  await rejects(anon(`insert into nexgigs_subscriptions (user_id, tier) values ($1, 'elite')`, [ALICE]), DENIED);

  const { rows: [alice] } = await admin(`select verification_tier, is_business from nexgigs_profiles where id = $1`, [ALICE]);
  assert.deepEqual(alice, { verification_tier: "basic", is_business: false });
});

test("the service role still writes subscriptions and the tier trigger still fires", async () => {
  const { rows: [bob] } = await admin(`select verification_tier, is_business from nexgigs_profiles where id = $1`, [BOB]);
  assert.deepEqual(bob, { verification_tier: "premium", is_business: true });

  await service(`insert into nexgigs_subscriptions (user_id, tier, status) values ($1, 'pro', 'active')`, [ALICE]);
  const { rows: [alice] } = await admin(`select verification_tier from nexgigs_profiles where id = $1`, [ALICE]);
  assert.equal(alice.verification_tier, "verified");
  await service(`update nexgigs_subscriptions set status = 'cancelled' where user_id = $1`, [ALICE]);
  const { rows: [after] } = await admin(`select verification_tier from nexgigs_profiles where id = $1`, [ALICE]);
  assert.equal(after.verification_tier, "basic");
});

test("active tiers stay public for badges, but Stripe IDs and prices do not", async () => {
  const { rows: publicTiers } = await anon(`select user_id, tier from nexgigs_subscriptions order by tier`);
  assert.deepEqual(publicTiers, [{ user_id: BOB, tier: "business_growth" }]);

  const { rows: carolOwn } = await user(CAROL, `select tier, status from nexgigs_subscriptions where user_id = $1`, [CAROL]);
  assert.deepEqual(carolOwn, [{ tier: "pro", status: "cancelled" }]);
  const { rows: carolSeenByBob } = await user(BOB, `select tier from nexgigs_subscriptions where user_id = $1`, [CAROL]);
  assert.deepEqual(carolSeenByBob, []);

  await rejects(anon(`select stripe_subscription_id from nexgigs_subscriptions`), /permission denied/);
  await rejects(user(BOB, `select price_monthly from nexgigs_subscriptions where user_id = $1`, [BOB]), /permission denied/);
});

test("credits: owners read and add their own, nobody touches anyone else's", async () => {
  await user(ALICE, `insert into nexgigs_credits (user_id, amount, type, description) values ($1, 5, 'earned', 'reward')`, [ALICE]);
  await user(ALICE, `insert into nexgigs_credits (user_id, amount, type, description) values ($1, 0, 'redeemed', 'badge')`, [ALICE]);
  const { rows: own } = await user(ALICE, `select amount::int from nexgigs_credits where user_id = $1 order by amount`, [ALICE]);
  assert.deepEqual(own, [{ amount: 0 }, { amount: 5 }]);

  await rejects(user(CAROL, `insert into nexgigs_credits (user_id, amount, type) values ($1, 100, 'earned')`, [ALICE]), DENIED);
  await rejects(user(ALICE, `insert into nexgigs_credits (user_id, amount, type) values ($1, -5, 'earned')`, [ALICE]), DENIED);
  await rejects(user(ALICE, `update nexgigs_credits set amount = 1000 where user_id = $1`, [ALICE]), DENIED);
  await rejects(user(CAROL, `delete from nexgigs_credits where user_id = $1`, [ALICE]), DENIED);
  await rejects(anon(`select * from nexgigs_credits`), DENIED);
  const { rows: seenByCarol } = await user(CAROL, `select id from nexgigs_credits`);
  assert.deepEqual(seenByCarol, []);
});

test("support tickets: users open their own, only staff respond", async () => {
  await user(ALICE, `insert into nexgigs_support_tickets (user_id, subject, description, category, priority, status)
    values ($1, 'Help', 'Payout question', 'payments', 'normal', 'open')`, [ALICE]);
  const { rows: own } = await user(ALICE, `select subject from nexgigs_support_tickets`);
  assert.deepEqual(own, [{ subject: "Help" }]);

  await rejects(user(ALICE, `insert into nexgigs_support_tickets (user_id, subject, description, admin_response)
    values ($1, 'x', 'y', 'Resolved!')`, [ALICE]), DENIED);
  await rejects(user(ALICE, `insert into nexgigs_support_tickets (user_id, subject, description) values ($1, 'x', 'y')`, [CAROL]), DENIED);
  await rejects(user(ALICE, `update nexgigs_support_tickets set status = 'resolved'`), DENIED);
  await rejects(anon(`insert into nexgigs_support_tickets (user_id, subject, description) values ($1, 'x', 'y')`, [ALICE]), DENIED);
  const { rows: seenByCarol } = await user(CAROL, `select id from nexgigs_support_tickets`);
  assert.deepEqual(seenByCarol, []);

  await service(`update nexgigs_support_tickets set admin_response = 'Done', status = 'resolved' where user_id = $1`, [ALICE]);
});

test("talent pool: business users manage their own pool, others cannot", async () => {
  // The app's upsert, note/tag edits and removal, all with the user's session.
  const upsert = `insert into nexgigs_talent_pool (business_user_id, gigger_id, note, tags) values ($1, $2, $3, '{}')
    on conflict (business_user_id, gigger_id) do update set note = excluded.note`;
  await user(BOB, upsert, [BOB, ALICE, "Great fence work"]);
  await user(BOB, upsert, [BOB, ALICE, "Hire again"]);
  await user(BOB, `update nexgigs_talent_pool set tags = '{fencing}' where business_user_id = $1`, [BOB]);
  const { rows } = await user(BOB, `select note, tags from nexgigs_talent_pool`);
  assert.deepEqual(rows, [{ note: "Hire again", tags: ["fencing"] }]);

  // Free users can't add, and nobody can see or edit another business's pool.
  await rejects(user(ALICE, upsert, [ALICE, CAROL, null]), DENIED);
  await rejects(user(CAROL, upsert, [BOB, CAROL, null]), DENIED);
  const { rows: seenByCarol } = await user(CAROL, `select id from nexgigs_talent_pool`);
  assert.deepEqual(seenByCarol, []);
  const { rows: edited } = await user(CAROL, `update nexgigs_talent_pool set note = 'hacked' returning id`);
  assert.deepEqual(edited, []);
  const { rows: deleted } = await user(CAROL, `delete from nexgigs_talent_pool returning id`);
  assert.deepEqual(deleted, []);
  await rejects(anon(`select * from nexgigs_talent_pool`), DENIED);

  await user(BOB, `delete from nexgigs_talent_pool where business_user_id = $1 and gigger_id = $2`, [BOB, ALICE]);
  const { rows: left } = await admin(`select id from nexgigs_talent_pool`);
  assert.deepEqual(left, []);
});

test("beta testers: only the service role reads or writes", async () => {
  await rejects(anon(`insert into nexgigs_beta_testers (email) values ('a@example.com')`), DENIED);
  await rejects(user(ALICE, `select * from nexgigs_beta_testers`), DENIED);
  await service(`insert into nexgigs_beta_testers (email) values ('tester@example.com')`);
  const { rows } = await service(`select email from nexgigs_beta_testers`);
  assert.deepEqual(rows, [{ email: "tester@example.com" }]);
});

test("team pay splits are visible to the job's poster and the member, nobody else", async () => {
  await admin(`insert into nexgigs_hired_jobs (id, job_id, poster_id, gigger_id, agreed_price) values ($1, $2, $3, $4, 200)`,
    [HIRED, JOB, POSTER, ALICE]);
  await admin(`insert into nexgigs_team_pay_splits (job_id, member_id, percentage) values ($1, $2, 60), ($1, $3, 40)`,
    [HIRED, ALICE, BOB]);

  const { rows: poster } = await user(POSTER, `select percentage from nexgigs_team_pay_splits order by percentage`);
  assert.deepEqual(poster, [{ percentage: 40 }, { percentage: 60 }]);
  const { rows: member } = await user(BOB, `select percentage from nexgigs_team_pay_splits`);
  assert.deepEqual(member, [{ percentage: 40 }]);
  const { rows: outsider } = await user(CAROL, `select id from nexgigs_team_pay_splits`);
  assert.deepEqual(outsider, []);
});

const REVOKED = [
  "update_user_subscription_tier()",
  "set_updated_at()",
  "nexgigs_storefront_track_slug()",
  "can_user_post_job(uuid)",
  "get_poster_service_fee(uuid)",
  "get_user_commission_rate(uuid)",
  "decrement_applications(uuid)",
];
const SIGNED_IN_ONLY = [
  "check_ai_usage(uuid, text, integer)",
  "record_ai_usage(uuid, text)",
  "toggle_favorite_item(uuid, uuid)",
  "toggle_follow(uuid, uuid)",
  "toggle_save_job(uuid, uuid)",
  "track_unique_view(uuid, uuid)",
  "update_view_duration(uuid, uuid, integer)",
  "increment_applications(uuid)",
];

test("trigger functions and unused RPCs are not executable from the browser", async () => {
  const { rows } = await admin(`select f, has_function_privilege('anon', 'public.' || f, 'execute') as anon,
      has_function_privilege('authenticated', 'public.' || f, 'execute') as authed,
      has_function_privilege('service_role', 'public.' || f, 'execute') as service
    from unnest($1::text[]) f`, [REVOKED]);
  for (const row of rows) {
    assert.equal(row.anon, false, `anon can run ${row.f}`);
    assert.equal(row.authed, false, `authenticated can run ${row.f}`);
  }
  for (const row of rows.filter((r) => !r.f.endsWith("()"))) assert.equal(row.service, true, `service lost ${row.f}`);

  await rejects(anon(`select public.get_poster_service_fee($1)`, [BOB]), /permission denied/);
  await rejects(user(ALICE, `select public.decrement_applications($1)`, [JOB]), /permission denied/);
  await rejects(user(ALICE, `select public.can_user_post_job($1)`, [BOB]), /permission denied/);
});

test("RPCs that take a user ID only act as the caller, and anon cannot call them", async () => {
  const { rows } = await admin(`select f, has_function_privilege('anon', 'public.' || f, 'execute') as anon,
      has_function_privilege('authenticated', 'public.' || f, 'execute') as authed from unnest($1::text[]) f`, [SIGNED_IN_ONLY]);
  for (const row of rows) {
    assert.equal(row.anon, false, `anon can run ${row.f}`);
    assert.equal(row.authed, true, `authenticated lost ${row.f}`);
  }

  // Following: as yourself works and keeps the counts, as someone else fails.
  const { rows: [{ toggle_follow: on }] } = await user(ALICE, `select public.toggle_follow($1, $2)`, [ALICE, POSTER]);
  assert.equal(on, true);
  const { rows: [pat] } = await admin(`select followers_count from nexgigs_profiles where id = $1`, [POSTER]);
  assert.equal(pat.followers_count, 1);
  await rejects(user(CAROL, `select public.toggle_follow($1, $2)`, [BOB, POSTER]), /Not allowed/);
  await rejects(anon(`select public.toggle_follow($1, $2)`, [BOB, POSTER]), /permission denied/);

  // Saving jobs and favoriting items.
  const { rows: [{ toggle_save_job: saved }] } = await user(ALICE, `select public.toggle_save_job($1, $2)`, [JOB, ALICE]);
  assert.equal(saved, true);
  await rejects(user(CAROL, `select public.toggle_save_job($1, $2)`, [JOB, ALICE]), /Not allowed/);
  const { rows: [{ toggle_favorite_item: fav }] } = await user(ALICE, `select public.toggle_favorite_item($1, $2)`, [ALICE, ITEM]);
  assert.equal(fav, true);
  await rejects(user(CAROL, `select public.toggle_favorite_item($1, $2)`, [ALICE, ITEM]), /Not allowed/);

  // AI usage: users can't spend or peek at someone else's quota.
  await user(ALICE, `select public.record_ai_usage($1, 'bio')`, [ALICE]);
  const { rows: [{ check_ai_usage: allowed }] } = await user(ALICE, `select public.check_ai_usage($1, 'bio', 1)`, [ALICE]);
  assert.equal(allowed, false);
  await rejects(user(CAROL, `select public.record_ai_usage($1, 'bio')`, [ALICE]), /Not allowed/);
  await rejects(user(CAROL, `select public.check_ai_usage($1, 'bio', 5)`, [ALICE]), /Not allowed/);

  // Job views: tracked as yourself only; logged-out views still count.
  const { rows: [{ track_unique_view: fresh }] } = await user(ALICE, `select public.track_unique_view($1, $2)`, [JOB, ALICE]);
  assert.equal(fresh, true);
  await user(ALICE, `select public.update_view_duration($1, $2, 30)`, [JOB, ALICE]);
  await rejects(user(CAROL, `select public.track_unique_view($1, $2)`, [JOB, ALICE]), /Not allowed/);
  await rejects(user(CAROL, `select public.update_view_duration($1, $2, 3600)`, [JOB, ALICE]), /Not allowed/);
  await anon(`select public.increment_views($1)`, [JOB]);
  const { rows: [job] } = await admin(`select views_count, unique_views, saves_count from nexgigs_jobs where id = $1`, [JOB]);
  assert.deepEqual(job, { views_count: 2, unique_views: 1, saves_count: 1 });
  const { rows: [view] } = await admin(`select duration_seconds from nexgigs_job_views where viewer_id = $1`, [ALICE]);
  assert.equal(view.duration_seconds, 30);
});

test("only applicants refresh the application count, and repeats do not inflate it", async () => {
  await rejects(user(CAROL, `select public.increment_applications($1)`, [JOB]), /Not allowed/);
  await user(ALICE, `insert into nexgigs_applications (job_id, gigger_id) values ($1, $2)`, [JOB, ALICE]);
  await user(ALICE, `select public.increment_applications($1)`, [JOB]);
  await user(ALICE, `select public.increment_applications($1)`, [JOB]);
  const { rows: [job] } = await admin(`select applications_count from nexgigs_jobs where id = $1`, [JOB]);
  assert.equal(job.applications_count, 1);
});

test("storefront slug history still records renames after the trigger revoke", async () => {
  await user(BOB, `insert into nexgigs_storefronts (user_id, slug) values ($1, 'bobs-fences')`, [BOB]);
  await user(BOB, `update nexgigs_storefronts set slug = 'bob-builds' where user_id = $1`, [BOB]);
  const { rows } = await admin(`select old_slug from nexgigs_storefront_slug_history`);
  assert.deepEqual(rows, [{ old_slug: "bobs-fences" }]);
});

test("every function the advisor flagged has a fixed search_path", async () => {
  const names = ["can_user_post_job", "check_ai_usage", "decrement_applications", "get_poster_service_fee",
    "get_user_commission_rate", "increment_applications", "increment_views", "record_ai_usage", "set_updated_at",
    "toggle_favorite_item", "toggle_follow", "toggle_save_job", "track_unique_view", "update_user_subscription_tier",
    "update_view_duration"];
  const { rows } = await admin(`select proname, proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and proname = any($1::text[])`, [names]);
  assert.equal(rows.length, names.length);
  for (const row of rows) {
    assert.ok((row.proconfig ?? []).some((c) => c.startsWith("search_path=")), `${row.proname} has no search_path`);
  }
});
