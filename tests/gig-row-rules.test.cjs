// What a member can do to a gig's own row by calling the database directly
// (20261231040000_gig_row_rules). The site's real migrations run in PGlite
// with production's grants, so posting, hiring, refunds and erasing an
// account are the real functions, not stand-ins.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test, before, after } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");
const { SETUP } = require("./fixtures/marketplace-schema.cjs");

const read = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");
const migration = (name) => read(`supabase/migrations/${name}`);
const RULES = "20261231040000_gig_row_rules.sql";

// Production's version of the tables the fixture keeps small (checked
// read-only on Dec 30, 2026): deletes cascade, and members read a gig column
// by column.
const LIKE_PRODUCTION = `
  alter table public.nexgigs_jobs
    add column description text, add column category text, add column duration_type text, add column is_urgent boolean,
    add column city text, add column state text, add column zip_code text, add column neighborhood text,
    add column is_remote boolean, add column price numeric, add column price_min numeric, add column price_max numeric,
    add column hourly_rate numeric, add column team_size_needed int, add column start_date date;
  alter table public.nexgigs_applications add column bid_amount numeric, add unique (job_id, gigger_id),
    drop constraint nexgigs_applications_job_id_fkey,
    add foreign key (job_id) references public.nexgigs_jobs(id) on delete cascade;
  alter table public.nexgigs_hired_jobs add column agreed_price numeric, add column escrow_amount numeric,
    add column started_at timestamptz, add column created_at timestamptz default now(),
    drop constraint nexgigs_hired_jobs_job_id_fkey,
    add foreign key (job_id) references public.nexgigs_jobs(id) on delete cascade;
  create policy "Giggers manage own applications" on public.nexgigs_applications for all using (auth.uid() = gigger_id);
  create policy "Applications visible to participants" on public.nexgigs_applications for select
    using (auth.uid() = gigger_id or auth.uid() in (select poster_id from public.nexgigs_jobs where id = job_id));
  create policy "Hired jobs visible to participants" on public.nexgigs_hired_jobs for select
    using (auth.uid() = poster_id or auth.uid() = gigger_id);
  create table public.nexgigs_ratings (
    id uuid primary key default gen_random_uuid(), job_id uuid references public.nexgigs_hired_jobs(id) on delete cascade,
    rater_id uuid, ratee_id uuid, rater_type text, quality_score int, punctuality_score int, communication_score int,
    would_hire_again boolean, review_text text, overall_score numeric, created_at timestamptz default now());
  alter table public.nexgigs_ratings enable row level security;
  create table public.nexgigs_user_ratings (
    user_id uuid primary key, average_rating numeric, total_ratings int, five_star_count int, one_star_count int,
    would_hire_again_percentage numeric, badge_tier text, last_updated timestamptz);
  create table public.nexgigs_saved_jobs (
    job_id uuid references public.nexgigs_jobs(id) on delete cascade, user_id uuid, primary key (job_id, user_id));
  alter table public.nexgigs_saved_jobs enable row level security;
  create policy "Users manage own saved jobs" on public.nexgigs_saved_jobs for all using (auth.uid() = user_id);
  revoke select on public.nexgigs_jobs from anon, authenticated;
  grant select (id, poster_id, title, description, category, duration_type, is_urgent, city, state, neighborhood, is_remote,
    price, price_min, price_max, hourly_rate, team_size_needed, start_date, status, views_count, updated_at)
    on public.nexgigs_jobs to anon, authenticated;
`;

const BEFORE_RULES = [
  "20261201000000_shop_city_search.sql",
  "20261202000000_shop_order_ledger.sql",
  "20261203000000_shop_fulfillment.sql",
  "20261207000000_shop_order_seller_actions.sql",
  "20261208000000_shop_order_messages_reviews.sql",
  "20261209000000_safety_reports_blocks_suspension.sql",
  "20261212000000_close_shop_and_account_deletion.sql",
  "20261216000000_gig_payment_loop.sql",
  "20261231010000_guard_open_gig_edits.sql",
  "20261231020000_recheck_gig_quote.sql",
];

let db;
let seq = 0;

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  await db.exec(LIKE_PRODUCTION);
  for (const name of BEFORE_RULES) await db.exec(migration(name));
  await db.exec(migration(RULES));
  // Safe to run twice.
  await db.exec(migration(RULES));
});
after(() => db?.close());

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
const member = (userId, sql, params) => as("authenticated", userId, sql, params);
const anon = (sql, params) => as("anon", null, sql, params);
const root = async (sql, params) => (await db.query(sql, params)).rows;
const refused = (promise, code, message) => assert.rejects(promise, { code }, message);

async function person(name = "Pat") {
  const id = `70000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
  await service("insert into public.nexgigs_profiles (id, first_name, last_initial) values ($1, $2, 'X')", [id, name]);
  return id;
}
async function gig(poster, status = "open") {
  return (await root(`insert into public.nexgigs_jobs (poster_id, title, description, price, status)
    values ($1, 'Mow the lawn', 'The words', 100, $2) returning id`, [poster, status]))[0].id;
}
const apply = (who, jobId) => member(who, `insert into public.nexgigs_applications (job_id, gigger_id, bid_amount, message)
  values ($1, $2, 100, 'Hi') returning id`, [jobId, who]);
const setStatus = (jobId, status) => service("update public.nexgigs_jobs set status = $2 where id = $1", [jobId, status]);
const status = async (jobId) => (await root("select status from public.nexgigs_jobs where id = $1", [jobId]))[0]?.status;
const canRead = async (who, jobId) => {
  const sql = "select title, description from public.nexgigs_jobs where id = $1";
  return (await (who ? member(who, sql, [jobId]) : anon(sql, [jobId]))).rows.length === 1;
};

async function hire(poster, appId, { paid = true } = {}) {
  const started = (await service(`select public.nexgigs_gig_start_hire($1, $2, 10000, 11000, 10000, 1000, 0.1, 0,
    now() + interval '1 hour') as r`, [poster, appId])).rows[0].r;
  const id = started.hired_job_id;
  if (paid) {
    await service("select public.nexgigs_gig_set_checkout_session($1, $2)", [id, `cs_${id}`]);
    const { rows: [{ r }] } = await service(`select public.nexgigs_gig_apply_stripe_event($1, 'test', 'paid', $2, $3, $4, $5, 11000) as r`,
      [`evt_${id}`, id, `cs_${id}`, `pi_${id}`, `ch_${id}`]);
    assert.equal(r.outcome, "applied");
  }
  return id;
}

// ── 1. Nobody deletes a gig's row ───────────────────────────────────────

test("members can't delete a gig, so its hire and payment records stay", async () => {
  const [poster, gigger] = [await person(), await person()];
  const jobId = await gig(poster);
  const hireId = await hire(poster, (await apply(gigger, jobId)).rows[0].id);

  await refused(member(poster, "delete from public.nexgigs_jobs where id = $1", [jobId]), "42501");
  await refused(member(gigger, "delete from public.nexgigs_jobs where id = $1", [jobId]), "42501");
  await refused(anon("delete from public.nexgigs_jobs where id = $1", [jobId]), "42501");
  assert.equal(await status(jobId), "hired");
  assert.equal((await root("select 1 from public.nexgigs_gig_stripe_events where hired_job_id = $1", [hireId])).length, 1);
  // The server keeps the right.
  const spare = await gig(poster);
  await service("delete from public.nexgigs_jobs where id = $1", [spare]);
  assert.equal(await status(spare), undefined);
});

// ── 2. A removed gig stays removed ──────────────────────────────────────

test("a poster can't bring a removed gig back, whatever else they change with it", async () => {
  const poster = await person();
  const jobId = await gig(poster, "cancelled");
  for (const change of ["status = 'open'", "status = 'hired'", "status = 'completed'", "status = null", "status = 'Cancelled'",
    "title = 'New words', status = 'open'"]) {
    await refused(member(poster, `update public.nexgigs_jobs set ${change} where id = $1`, [jobId]), "42501", change);
  }
  await refused(member(poster, `insert into public.nexgigs_jobs (id, poster_id, title) values ($1, $2, 'Again')
    on conflict (id) do update set status = 'open'`, [jobId, poster]), "42501");
  assert.deepEqual(await root("select status, title from public.nexgigs_jobs where id = $1", [jobId]),
    [{ status: "cancelled", title: "Mow the lawn" }]);
  // Saving it as removed again is not a move, so a repeated delete is harmless.
  await member(poster, "update public.nexgigs_jobs set status = 'cancelled' where id = $1", [jobId]);
});

test("the server can still put a gig back, as admin removal does when a hire starts at the same moment", async () => {
  const jobId = await gig(await person(), "cancelled");
  await setStatus(jobId, "open");
  assert.equal(await status(jobId), "open");
});

test("a function the database owns can still move a removed gig when a member calls it", async () => {
  const poster = await person();
  const jobId = await gig(poster, "cancelled");
  await db.exec(`create function public.test_reopen(p uuid) returns void language sql security definer set search_path = '' as
    $$ update public.nexgigs_jobs set status = 'open' where id = p $$`);
  await member(poster, "select public.test_reopen($1)", [jobId]);
  assert.equal(await status(jobId), "open");
});

// ── 3. A removed gig's words are private ────────────────────────────────

test("a removed gig is readable only by its poster, the people who applied and whoever was hired", async () => {
  const [poster, waiting, rejected, hired, stranger] = [await person(), await person(), await person(), await person(), await person()];
  const jobId = await gig(poster);
  await apply(waiting, jobId);
  await apply(rejected, jobId);
  await root("update public.nexgigs_applications set status = 'rejected' where gigger_id = $1", [rejected]);
  await root(`insert into public.nexgigs_hired_jobs (job_id, poster_id, gigger_id, agreed_price, status)
    values ($1, $2, $3, 100, 'completed')`, [jobId, poster, hired]);
  for (const who of [null, stranger]) assert.equal(await canRead(who, jobId), true, "open to all while it's up");

  await setStatus(jobId, "cancelled");
  for (const who of [null, stranger]) assert.equal(await canRead(who, jobId), false);
  for (const who of [poster, waiting, rejected, hired]) assert.equal(await canRead(who, jobId), true);
  assert.equal((await service("select id from public.nexgigs_jobs where id = $1", [jobId])).rows.length, 1);
});

test("the database and the gig page agree on who may open a gig, whatever its status", async () => {
  const exports = {};
  compileFunction(ts.transpileModule(read("src/lib/gig-visibility.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, ["exports"])(exports);
  const [poster, applicant, stranger] = [await person(), await person(), await person()];
  for (const state of ["open", "hired", "completed", "cancelled", null]) {
    const jobId = await gig(poster);
    await apply(applicant, jobId);
    await setStatus(jobId, state);
    for (const [who, viewer] of [
      [poster, { isPoster: true, applied: false }], [applicant, { isPoster: false, applied: true }],
      [stranger, { isPoster: false, applied: false }], [null, { isPoster: false, applied: false }],
    ]) {
      assert.equal(await canRead(who, jobId), exports.canOpenGig({ status: state }, viewer), `${state} ${JSON.stringify(viewer)}`);
    }
  }
});

test("a suspended poster's gigs stay hidden from everyone but themselves and their applicants", async () => {
  const [poster, applicant, stranger] = [await person(), await person(), await person()];
  const jobId = await gig(poster);
  await apply(applicant, jobId);
  await service("update public.nexgigs_profiles set suspended_at = now() where id = $1", [poster]);
  for (const state of ["open", null, "cancelled"]) {
    await setStatus(jobId, state);
    assert.deepEqual([await canRead(null, jobId), await canRead(stranger, jobId), await canRead(applicant, jobId), await canRead(poster, jobId)],
      [false, false, true, true], String(state));
  }
  await setStatus(jobId, "open");
  await refused(apply(stranger, jobId), "P0001", "a hidden gig takes no bids either");
});

test("nobody can read a removed gig by applying to it afterwards", async () => {
  const [poster, stranger] = [await person(), await person()];
  const removed = await gig(poster, "cancelled");
  const open = await gig(poster);
  await refused(apply(stranger, removed), "P0001");
  // Nor by pointing a bid they already have at it.
  const { rows: [{ id }] } = await apply(stranger, open);
  await refused(member(stranger, "update public.nexgigs_applications set job_id = $2 where id = $1", [id, removed]), "P0001");
  await refused(member(stranger, `insert into public.nexgigs_applications (job_id, gigger_id) values ($1, $2)
    on conflict (job_id, gigger_id) do update set job_id = $3`, [open, stranger, removed]), "P0001");
  assert.equal(await canRead(stranger, removed), false);
  assert.equal(await canRead(stranger, open), true);
});

test("someone who applied before a gig was removed can still change or withdraw their bid", async () => {
  const [poster, applicant] = [await person(), await person()];
  const jobId = await gig(poster);
  const { rows: [{ id }] } = await apply(applicant, jobId);
  await setStatus(jobId, "cancelled");
  assert.equal((await member(applicant, "update public.nexgigs_applications set message = 'Never mind', job_id = job_id where id = $1 returning id", [id])).rows.length, 1);
  assert.equal((await member(applicant, "delete from public.nexgigs_applications where id = $1 returning id", [id])).rows.length, 1);
});

// ── What must keep working ──────────────────────────────────────────────

test("posting, editing and deleting your own gig work as before", async () => {
  const [poster, stranger] = [await person(), await person()];
  const { rows: [{ id }] } = await member(poster, `insert into public.nexgigs_jobs (poster_id, title, price)
    values ($1, 'Rake leaves', 50) returning id, status`, [poster]);
  await member(poster, "update public.nexgigs_jobs set title = 'Rake all the leaves', price = 60 where id = $1", [id]);
  // deleteJob, src/lib/actions/jobs.ts
  await member(poster, "update public.nexgigs_jobs set status = 'cancelled' where id = $1", [id]);
  assert.deepEqual(await root("select title, price::int as price, status from public.nexgigs_jobs where id = $1", [id]),
    [{ title: "Rake all the leaves", price: 60, status: "cancelled" }]);
  const other = await gig(poster);
  await member(stranger, "update public.nexgigs_jobs set status = 'cancelled' where id = $1", [other]);
  assert.equal(await status(other), "open", "someone else's gig is out of reach");
});

test("hiring, paying out and refunding still move the gig along", async () => {
  const [poster, first, second] = [await person(), await person(), await person()];
  const jobId = await gig(poster);
  const { rows: [{ id: firstBid }] } = await apply(first, jobId);
  const { rows: [{ id: secondBid }] } = await apply(second, jobId);

  const refundedHire = await hire(poster, firstBid);
  assert.equal(await status(jobId), "hired");
  await service("select public.nexgigs_gig_claim_cancel($1, 'member', $2)", [refundedHire, poster]);
  await service("select public.nexgigs_gig_finish_cancel($1, 're_1', $2, 'hirer')", [refundedHire, poster]);
  assert.equal(await status(jobId), "open", "a refund opens the gig again");

  const paidHire = await hire(poster, secondBid);
  await member(second, "select public.nexgigs_gig_mark_done($1)", [paidHire]);
  await service("select public.nexgigs_gig_claim_release($1, 'hirer', $2)", [paidHire, poster]);
  await service("select public.nexgigs_gig_finish_release($1, 'tr_1', 'hirer')", [paidHire]);
  assert.equal(await status(jobId), "completed");
});

test("a payment that lands on a gig just removed still counts, and its refund works", async () => {
  const [poster, gigger] = [await person(), await person()];
  const jobId = await gig(poster);
  const { rows: [{ id: bid }] } = await apply(gigger, jobId);
  const id = await hire(poster, bid, { paid: false });
  await service("select public.nexgigs_gig_set_checkout_session($1, 'cs_late')", [id]);
  await member(poster, "update public.nexgigs_jobs set status = 'cancelled' where id = $1", [jobId]);
  const { rows: [{ r }] } = await service(`select public.nexgigs_gig_apply_stripe_event('evt_late', 'test', 'paid', $1, 'cs_late',
    'pi_late', 'ch_late', 11000) as r`, [id]);
  assert.equal(r.outcome, "applied");
  assert.equal(await status(jobId), "hired");
  await service("select public.nexgigs_gig_claim_cancel($1, 'member', $2)", [id, poster]);
  await service("select public.nexgigs_gig_finish_cancel($1, 're_late', $2, 'hirer')", [id, poster]);
  assert.equal((await root("select status from public.nexgigs_hired_jobs where id = $1", [id]))[0].status, "cancelled");
});

test("My gigs still lists what each person posted, applied to and was hired for", async () => {
  const [poster, applicant, hired] = [await person(), await person(), await person()];
  const [up, removed, finished] = [await gig(poster), await gig(poster), await gig(poster)];
  await apply(applicant, up);
  await apply(applicant, removed);
  await setStatus(removed, "cancelled");
  // A finished gig an admin took down later keeps its title for both sides.
  await root(`insert into public.nexgigs_hired_jobs (job_id, poster_id, gigger_id, agreed_price, status)
    values ($1, $2, $3, 100, 'completed')`, [finished, poster, hired]);
  await setStatus(finished, "cancelled");

  const posted = await member(poster, "select id from public.nexgigs_jobs where poster_id = $1", [poster]);
  assert.deepEqual(posted.rows.map((r) => r.id).sort(), [up, removed, finished].sort());
  const applied = await member(applicant, `select j.title from public.nexgigs_applications a
    left join public.nexgigs_jobs j on j.id = a.job_id where a.gigger_id = $1`, [applicant]);
  assert.deepEqual(applied.rows, [{ title: "Mow the lawn" }, { title: "Mow the lawn" }]);
  for (const who of [poster, hired]) {
    const hires = await member(who, `select j.title from public.nexgigs_hired_jobs h
      left join public.nexgigs_jobs j on j.id = h.job_id`);
    assert.deepEqual(hires.rows, [{ title: "Mow the lawn" }]);
  }
  // The poster still sees who applied, on both kinds of gig.
  assert.equal((await member(poster, "select id from public.nexgigs_applications")).rows.length, 2);
});

test("Saved keeps open gigs, and a removed one comes back without its words", async () => {
  const [poster, saver] = [await person(), await person()];
  const [up, removed] = [await gig(poster), await gig(poster)];
  for (const jobId of [up, removed]) await member(saver, "insert into public.nexgigs_saved_jobs values ($1, $2)", [jobId, saver]);
  await setStatus(removed, "cancelled");
  const { rows } = await member(saver, `select s.job_id, j.title from public.nexgigs_saved_jobs s
    left join public.nexgigs_jobs j on j.id = s.job_id`);
  assert.deepEqual(new Map(rows.map((r) => [r.job_id, r.title])), new Map([[up, "Mow the lawn"], [removed, null]]));
  // The page skips a saved row that arrives without its gig.
  assert.match(read("src/app/(app)/saved/page.tsx"), /flatMap\(\(\{ job \}\) => job \?\? \[\]\)/);
});

test("erasing an account still closes its open gigs and keeps the finished records", async () => {
  const [poster, gigger] = [await person(), await person()];
  const [open, removed, finished] = [await gig(poster), await gig(poster, "cancelled"), await gig(poster)];
  await root(`insert into public.nexgigs_hired_jobs (job_id, poster_id, gigger_id, agreed_price, status)
    values ($1, $2, $3, 100, 'completed')`, [finished, poster, gigger]);
  await setStatus(finished, "completed");
  await member(poster, "select public.nexgigs_request_account_deletion()");
  await service("update public.nexgigs_profiles set deletion_scheduled_for = now() - interval '1 minute' where id = $1", [poster]);
  const { rows: [{ r }] } = await service("select public.nexgigs_erase_account($1) as r", [poster]);
  assert.equal(r.outcome, "erased");
  assert.deepEqual([await status(open), await status(removed), await status(finished)], ["cancelled", "cancelled", "completed"]);
  assert.equal((await root("select 1 from public.nexgigs_hired_jobs where job_id = $1", [finished])).length, 1);
});
