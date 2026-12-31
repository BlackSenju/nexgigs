// XP is hidden and paused (owner, Dec 30), with its data kept so it can come back.
// This runs the real migrations on top of the gig payment loop in PGlite, with
// Supabase's default grants and production's old XP policies: first giving XP
// as 20261226000000 does, so bringing it back is known to work, then paused.
const assert = require("node:assert/strict");
const { existsSync, readFileSync, readdirSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { test, before } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const root = (path) => resolve(__dirname, "..", path);
const source = (path) => readFileSync(root(path), "utf8");
function load(path) {
  const { outputText } = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  const localRequire = (name) => name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`) : require(name);
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}
/** What 20261226000000_xp_awards.sql gives. */
const XP_ACTIONS = {
  first_gig_ever: 500, gig_complete: 100, five_star_rating: 75, five_gigs_milestone: 200, ten_gigs_milestone: 500,
  twentyfive_gigs_milestone: 1500, fifty_gigs_milestone: 3000, detailed_review_left: 50,
};

const HIRER = "b0000000-0000-4000-8000-000000000001";
const GIGGER = "c0000000-0000-4000-8000-000000000002";
const BUSY = "d0000000-0000-4000-8000-000000000003";
const ERASED = "e0000000-0000-4000-8000-000000000004";
const HIRER2 = "f0000000-0000-4000-8000-000000000005";
const FAKER = "a0000000-0000-4000-8000-000000000006";

const SETUP = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

  create table public.nexgigs_profiles (id uuid primary key, first_name text, suspended_at timestamptz, erased_at timestamptz);
  create table public.nexgigs_jobs (id uuid primary key default gen_random_uuid(), poster_id uuid, title text, status text default 'open', price numeric);
  create table public.nexgigs_applications (id uuid primary key default gen_random_uuid(), job_id uuid, gigger_id uuid, bid_amount numeric, status text);
  create table public.nexgigs_hired_jobs (
    id uuid primary key default gen_random_uuid(), job_id uuid references public.nexgigs_jobs(id),
    poster_id uuid references public.nexgigs_profiles(id), gigger_id uuid references public.nexgigs_profiles(id),
    agreed_price numeric not null, escrow_payment_intent_id text, escrow_amount numeric, status text default 'active',
    started_at timestamptz, completed_at timestamptz, payment_released_at timestamptz, created_at timestamptz default now());
  create table public.nexgigs_ratings (
    id uuid primary key default gen_random_uuid(), job_id uuid references public.nexgigs_hired_jobs(id),
    rater_id uuid, ratee_id uuid, rater_type text not null, quality_score integer, punctuality_score integer,
    communication_score integer, would_hire_again boolean, review_text text,
    overall_score numeric generated always as ((quality_score + punctuality_score + communication_score)::numeric / 3.0) stored,
    created_at timestamptz default now(), unique (job_id, rater_id));
  alter table public.nexgigs_ratings enable row level security;
  create table public.nexgigs_user_ratings (
    user_id uuid primary key references public.nexgigs_profiles(id), average_rating numeric default 0, total_ratings integer default 0,
    five_star_count integer default 0, one_star_count integer default 0, would_hire_again_percentage numeric default 0,
    badge_tier text default 'new', last_updated timestamptz default now());

  -- XP as production has it on Dec 22, 2026: members could write their own total.
  create table public.nexgigs_user_xp (
    user_id uuid primary key references public.nexgigs_profiles(id) on delete cascade, total_xp integer default 0,
    current_level integer default 1, level_title text default 'Task Starter', xp_to_next_level integer default 500,
    gigs_completed integer default 0, jobs_posted integer default 0, total_earned numeric default 0,
    streak_days integer default 0, last_gig_date date, last_updated timestamptz default now());
  alter table public.nexgigs_user_xp enable row level security;
  create policy "User XP publicly readable" on public.nexgigs_user_xp for select using (true);
  create policy "Users manage own XP" on public.nexgigs_user_xp for all using (auth.uid() = user_id);
  create table public.nexgigs_xp (
    id uuid primary key default gen_random_uuid(), user_id uuid references public.nexgigs_profiles(id) on delete cascade,
    xp_amount integer not null, action_type text not null, job_id uuid, description text, created_at timestamptz default now());
  alter table public.nexgigs_xp enable row level security;
  create policy "Users view own XP" on public.nexgigs_xp for select using (auth.uid() = user_id);
  create table public.nexgigs_credits (
    id uuid primary key default gen_random_uuid(), user_id uuid not null, amount numeric not null default 0, type text not null,
    description text, xp_spent integer default 0, created_at timestamptz not null default now());
  alter table public.nexgigs_credits enable row level security;
  create policy "Users can view own credits" on public.nexgigs_credits for select using (auth.uid() = user_id);
  create policy "Users can add own credits" on public.nexgigs_credits for insert to authenticated with check (user_id = auth.uid());

  insert into public.nexgigs_profiles (id, first_name, erased_at) values
    ('${HIRER}', 'Pat', null), ('${GIGGER}', 'Gil', null), ('${BUSY}', 'Bo', null), ('${ERASED}', 'Gone', now()), ('${HIRER2}', 'Hal', null), ('${FAKER}', 'Fay', null);
  -- Not everyone has an XP row: 4 of 18 live members didn't.
  insert into public.nexgigs_user_xp (user_id) values ('${HIRER}'), ('${GIGGER}');
  -- Someone who gave themselves the top level while the table still let them.
  insert into public.nexgigs_user_xp (user_id, total_xp, current_level, level_title, gigs_completed) values ('${FAKER}', 99999, 8, 'NexGigs Elite', 999);
`;
const MIGRATION = "supabase/migrations/20261226000000_xp_awards.sql";
const PAUSE = "supabase/migrations/20261230000000_pause_xp_awards.sql";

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
const service = (sql, params) => as("service_role", null, sql, params);
const member = (userId, sql, params) => as("authenticated", userId, sql, params);

/** A hire whose payout is on its way, then finished by the real function. */
async function claimedHire(gigger = GIGGER, hirer = HIRER) {
  const { rows: [job] } = await db.query(`insert into public.nexgigs_jobs (poster_id, title) values ($1, 'Mow') returning id`, [hirer]);
  const { rows: [hire] } = await db.query(
    `insert into public.nexgigs_hired_jobs (job_id, poster_id, gigger_id, agreed_price, status) values ($1, $2, $3, 50, 'releasing') returning id`,
    [job.id, hirer, gigger]);
  return hire.id;
}
const finish = (hire) => service(`select public.nexgigs_gig_finish_release($1, 'tr', 'hirer')`, [hire]);
async function finishedHire(gigger, hirer) {
  const hire = await claimedHire(gigger, hirer);
  await finish(hire);
  return hire;
}
const rate = (userId, hire, scores, review) => member(userId,
  `select public.nexgigs_gig_submit_rating($1, $2, $3, $4, true, $5) as r`, [hire, ...scores, review]);
const ledger = async (userId) => (await db.query(
  `select action_type, xp_amount from public.nexgigs_xp where user_id = $1 order by action_type, created_at`, [userId]))
  .rows.map((r) => `${r.action_type} ${r.xp_amount}`);
const totals = async (userId) => (await db.query(`select * from public.nexgigs_user_xp where user_id = $1`, [userId])).rows[0];
const clear = () => db.exec(`delete from public.nexgigs_xp; delete from public.nexgigs_ratings; delete from public.nexgigs_hired_jobs;
  update public.nexgigs_user_xp set total_xp = 0, current_level = 1, level_title = 'Task Starter', gigs_completed = 0;`);

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  await db.exec(source("supabase/migrations/20261216000000_gig_payment_loop.sql"));
  await db.exec(source(MIGRATION));
  await db.exec(source(MIGRATION)); // applying it twice changes nothing
});

test("a level someone gave themselves before this is taken back", async () => {
  const row = await totals(FAKER);
  assert.deepEqual([row.total_xp, row.current_level, row.level_title, row.gigs_completed], [0, 1, "Task Starter", 0]);
});

test("a paid-out gig gives both people XP, and the gigger their first-gig bonus", async () => {
  await clear();
  await finishedHire();
  assert.deepEqual(await ledger(GIGGER), [`first_gig_ever ${XP_ACTIONS.first_gig_ever}`, `gig_complete ${XP_ACTIONS.gig_complete}`]);
  assert.deepEqual(await ledger(HIRER), [`gig_complete ${XP_ACTIONS.gig_complete}`]);
  const gigger = await totals(GIGGER);
  assert.deepEqual([gigger.total_xp, gigger.current_level, gigger.level_title, gigger.xp_to_next_level, gigger.gigs_completed],
    [600, 2, "Side Hustler", 900, 1]);
  assert.ok(gigger.last_gig_date);
  const hirer = await totals(HIRER);
  assert.deepEqual([hirer.total_xp, hirer.current_level, hirer.gigs_completed], [100, 1, 0], "hiring isn't a gig completed");
  assert.equal(Number(gigger.total_earned), 0, "earnings stay out of a row anyone can read");
});

test("a gig that isn't paid out gives nothing", async () => {
  await clear();
  const hire = await claimedHire();
  await service(`select public.nexgigs_xp_for_hire($1)`, [hire]);
  await db.query(`update public.nexgigs_hired_jobs set status = 'cancelled' where id = $1`, [hire]);
  await service(`select public.nexgigs_xp_for_hire($1)`, [hire]);
  assert.deepEqual(await ledger(GIGGER), []);
});

test("bonuses come at 1, 5, 10, 25 and 50 gigs, once each, even for someone with no XP row yet", async () => {
  await clear();
  for (let i = 0; i < 50; i++) await finishedHire(BUSY, i % 2 ? HIRER : HIRER2);
  const entries = await ledger(BUSY);
  for (const action of ["first_gig_ever", "five_gigs_milestone", "ten_gigs_milestone", "twentyfive_gigs_milestone", "fifty_gigs_milestone"]) {
    assert.deepEqual(entries.filter((e) => e.startsWith(`${action} `)), [`${action} ${XP_ACTIONS[action]}`]);
  }
  const row = await totals(BUSY);
  assert.deepEqual([row.gigs_completed, row.total_xp], [50, 50 * 100 + 500 + 200 + 500 + 1500 + 3000]);
});

test("a written review earns XP; 20 characters or fewer, or spaces, don't", async () => {
  await clear();
  const hire = await finishedHire();
  await rate(HIRER, hire, [3, 3, 3], "x".repeat(20) + "   ");
  assert.ok(!(await ledger(HIRER)).some((e) => e.startsWith("detailed_review_left")));
  await rate(GIGGER, hire, [3, 3, 3], "x".repeat(21));
  assert.ok((await ledger(GIGGER)).includes(`detailed_review_left ${XP_ACTIONS.detailed_review_left}`));
});

test("5-star XP waits until the review shows, so it can't give a hidden review away", async () => {
  await clear();
  const hire = await finishedHire();
  const before = (await totals(GIGGER)).total_xp;
  await rate(HIRER, hire, [5, 5, 4], "");
  assert.equal((await totals(GIGGER)).total_xp, before, "nothing yet: the other side hasn't reviewed");
  await rate(GIGGER, hire, [4, 4, 5], "");
  assert.ok((await ledger(GIGGER)).includes(`five_star_rating ${XP_ACTIONS.five_star_rating}`), "4.5 or more, as profiles count 5-star reviews");
  assert.ok(!(await ledger(HIRER)).some((e) => e.startsWith("five_star_rating")), "4.3 isn't 5 stars");

  const lone = await finishedHire();
  await rate(GIGGER, lone, [5, 5, 5], "");
  await db.query(`update public.nexgigs_hired_jobs set confirmed_at = now() - interval '15 days' where id = $1`, [lone]);
  await service(`select public.nexgigs_gig_reveal_due_ratings()`);
  assert.ok((await ledger(HIRER)).includes(`five_star_rating ${XP_ACTIONS.five_star_rating}`), "a one-sided review counts when it shows after 14 days");
});

test("the same gig never pays XP twice", async () => {
  await clear();
  const hire = await finishedHire();
  const before = await totals(GIGGER);
  for (let i = 0; i < 3; i++) await service(`select public.nexgigs_xp_for_hire($1)`, [hire]);
  await db.query(`update public.nexgigs_hired_jobs set status = 'active' where id = $1`, [hire]);
  await db.query(`update public.nexgigs_hired_jobs set status = 'completed' where id = $1`, [hire]);
  assert.equal((await totals(GIGGER)).total_xp, before.total_xp);
});

test("a problem giving XP never stops a payout or a review, and the daily job makes it up", async () => {
  await clear();
  await db.exec(`alter table public.nexgigs_xp add constraint broken check (xp_amount < 0) not valid;`);
  const hire = await claimedHire();
  await finish(hire);
  await rate(GIGGER, hire, [5, 5, 5], "A review of more than 20 characters");
  const { rows: [{ status }] } = await db.query(`select status from public.nexgigs_hired_jobs where id = $1`, [hire]);
  assert.equal(status, "completed");
  assert.deepEqual(await ledger(GIGGER), []);
  await db.exec(`alter table public.nexgigs_xp drop constraint broken;`);

  const { rows: [{ n }] } = await service(`select public.nexgigs_xp_catch_up() as n`);
  assert.equal(n, 4, "gig for both, first gig, review");
  assert.equal((await totals(GIGGER)).total_xp, 650);
  const { rows: [{ n: again }] } = await service(`select public.nexgigs_xp_catch_up() as n`);
  assert.equal(again, 0);
});

test("a deleted account earns nothing and gets no XP row back", async () => {
  await clear();
  await finishedHire(ERASED);
  assert.deepEqual(await ledger(ERASED), []);
  assert.equal(await totals(ERASED), undefined);
  assert.deepEqual(await ledger(HIRER), ["gig_complete 100"], "the other person still earns theirs");
});

test("members can read XP but never write it, or call what gives it", async () => {
  await clear();
  const hire = await finishedHire();
  const denied = async (promise) => assert.rejects(promise, /permission denied/);
  for (const role of ["authenticated", "anon"]) {
    const user = role === "anon" ? null : GIGGER;
    await denied(as(role, user, `update public.nexgigs_user_xp set total_xp = 99999, current_level = 8 where user_id = $1`, [GIGGER]));
    await denied(as(role, user, `insert into public.nexgigs_user_xp (user_id, total_xp) values ($1, 99999)`, [BUSY]));
    await denied(as(role, user, `delete from public.nexgigs_user_xp where user_id = $1`, [GIGGER]));
    await denied(as(role, user, `insert into public.nexgigs_xp (user_id, xp_amount, action_type) values ($1, 99999, 'gift')`, [GIGGER]));
    await denied(as(role, user, `insert into public.nexgigs_credits (user_id, amount, type) values ($1, 99999, 'earned')`, [GIGGER]));
    await denied(as(role, user, `select public.nexgigs_xp_for_hire($1)`, [hire]));
    await denied(as(role, user, `select public.nexgigs_xp_catch_up()`));
    await denied(as(role, user, `select public.nexgigs_xp_recompute($1)`, [GIGGER]));
    assert.equal((await as(role, user, `select total_xp from public.nexgigs_user_xp where user_id = $1`, [GIGGER])).rows[0].total_xp, 600);
  }
  assert.equal((await member(GIGGER, `select id from public.nexgigs_xp`)).rows.length, 2, "their own history only");
  // Sign-up still creates the starting row, from the server.
  await service(`insert into public.nexgigs_user_xp (user_id) values ($1) on conflict do nothing`, [HIRER2]);
});

test("paused: no new XP, nothing already earned is lost, and gigs completed stays right", async () => {
  await clear();
  await finishedHire();
  const [ledgerBefore, before] = [await ledger(GIGGER), await totals(GIGGER)];
  await db.exec(source(PAUSE));
  await db.exec(source(PAUSE)); // applying it twice changes nothing

  const hire = await finishedHire();
  await rate(HIRER, hire, [5, 5, 5], "A review of more than 20 characters");
  await rate(GIGGER, hire, [5, 5, 5], "A review of more than 20 characters");
  assert.deepEqual(await ledger(GIGGER), ledgerBefore);
  const after = await totals(GIGGER);
  assert.deepEqual([after.total_xp, after.current_level, after.level_title], [before.total_xp, before.current_level, before.level_title]);
  assert.deepEqual([before.gigs_completed, after.gigs_completed], [1, 2]);

  // The daily job still repairs a count the trigger missed, and gives no XP.
  await db.query(`update public.nexgigs_user_xp set gigs_completed = 0 where user_id = $1`, [GIGGER]);
  assert.equal((await service(`select public.nexgigs_xp_catch_up() as n`)).rows[0].n, 0);
  assert.equal((await totals(GIGGER)).gigs_completed, 2);
  assert.deepEqual(await ledger(GIGGER), ledgerBefore);
  for (const role of ["authenticated", "anon"]) {
    await assert.rejects(as(role, GIGGER, `select public.nexgigs_xp_for_hire($1)`, [hire]), /permission denied/);
  }
});

test("running the awards migration again brings XP back, with what was missed", async () => {
  await db.exec(source(MIGRATION));
  assert.equal((await totals(GIGGER)).total_xp, 100 + 500 + 100 + 50 + 75);
  await db.exec(source(PAUSE));
});

test("the pause only changes one function: no table, row or trigger", () => {
  const sql = source(PAUSE).replace(/--.*$/gm, "");
  assert.doesNotMatch(sql, /\b(drop|delete|truncate|alter|update|insert)\b/i);
  assert.equal(sql.match(/create or replace function/g).length, 1);
});

// ── The site ────────────────────────────────────────────────────────────────
test("only the database gives XP: no app code writes it", () => {
  assert.ok(!existsSync(root("src/lib/actions/xp.ts")));
  const files = (dir) => readdirSync(root(dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);
  for (const path of files("src")) {
    const text = source(path);
    assert.doesNotMatch(text, /awardXP|checkMilestones/, path);
    assert.doesNotMatch(text, /from\("nexgigs_(user_xp|xp|credits)"\)\s*\.(update|upsert|delete)\(/, path);
  }
  assert.match(source("src/app/api/cron/gig-payments/route.ts"), /rpc\("nexgigs_xp_catch_up"/, "it keeps gigs completed right");
});

test("no page, email, plan or tour mentions XP, levels or rewards", () => {
  const files = (dir) => readdirSync(root(dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);
  for (const path of files("src").filter((p) => !p.endsWith("database.types.ts"))) {
    const text = source(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(text, /\bXP\b|LevelBadge|level_title|current_level|total_xp|href="\/rewards/, path);
  }
  assert.ok(!existsSync(root("src/app/(app)/rewards/page.tsx")));
  assert.match(source("next.config.mjs"), /source: "\/rewards\/:path\*", destination: "\/dashboard", permanent: false/);
});

test("total earned is added up from the member's own finished gigs, never from the public XP row", async () => {
  const { totalEarned } = load("src/lib/gig-payments.ts");
  assert.equal(totalEarned([]), 0);
  assert.equal(totalEarned([
    { agreed_price: "50.10", gigger_commission_rate: 0, gigger_payout_cents: 5010 },
    { agreed_price: 20.2, gigger_commission_rate: null, gigger_payout_cents: null },
  ]), 70.3);
  for (const path of ["src/app/(app)/dashboard/page.tsx", "src/app/(app)/profile/me/page.tsx"]) {
    assert.doesNotMatch(source(path), /total_earned/, path);
    assert.match(source(path), /fetchTotalEarned\(/, path);
  }
  const { fetchTotalEarned } = load("src/lib/total-earned.ts");
  const client = (result) => {
    const calls = [];
    const query = { select: () => query, eq: (...a) => { calls.push(a); return query; }, in: async (...a) => { calls.push(a); return result; } };
    return { calls, from: () => query };
  };
  const ok = client({ data: [{ agreed_price: 50, gigger_commission_rate: 0, gigger_payout_cents: 5000 }], error: null });
  assert.equal(await fetchTotalEarned(ok, GIGGER), 50);
  assert.deepEqual(ok.calls, [["gigger_id", GIGGER], ["status", ["completed", "payment_released"]]]);
  const realError = console.error;
  console.error = () => {};
  try {
    assert.equal(await fetchTotalEarned(client({ data: null, error: { message: "down" } }), GIGGER), null, "unknown isn't $0");
  } finally { console.error = realError; }
});
