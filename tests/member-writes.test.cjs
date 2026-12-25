// Runs the real migration in PGlite, starting from the row policies and grants
// the live database had, and checks who can write and read afterwards.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test, before } = require("node:test");

const MIGRATION = readFileSync(
  resolve(__dirname, "../supabase/migrations/20261227000000_tighten_member_writes.sql"),
  "utf8",
);
const ME = "a0000000-0000-4000-8000-000000000001";
const OTHER = "b0000000-0000-4000-8000-000000000002";

const SETUP = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

  create table public.nexgigs_notifications (user_id uuid, title text);
  create table public.nexgigs_email_log (user_id uuid, title text);
  create table public.nexgigs_audit_log (user_id uuid, action text);
  create table public.nexgigs_shop_reviews (buyer_id uuid, rating int);
  create table public.nexgigs_businesses (owner_user_id uuid, status text);
  create table public.nexgigs_ghost_reports (reporter_id uuid, reported_id uuid);
  alter table public.nexgigs_notifications enable row level security;
  alter table public.nexgigs_email_log enable row level security;
  alter table public.nexgigs_audit_log enable row level security;
  alter table public.nexgigs_shop_reviews enable row level security;
  alter table public.nexgigs_businesses enable row level security;
  alter table public.nexgigs_ghost_reports enable row level security;

  create policy "Authenticated users can insert notifications" on public.nexgigs_notifications for insert with check (auth.uid() is not null);
  create policy "Users view own notifications" on public.nexgigs_notifications for select using (auth.uid() = user_id);
  create policy "Users can update own notifications" on public.nexgigs_notifications for update using (auth.uid() = user_id);
  create policy "Authenticated users can insert email log" on public.nexgigs_email_log for insert with check (auth.uid() is not null);
  create policy "Authenticated users can insert audit log" on public.nexgigs_audit_log for insert with check (auth.uid() is not null);
  create policy "Buyers submit reviews" on public.nexgigs_shop_reviews for insert with check (auth.uid() = buyer_id);
  create policy "Reviews publicly readable" on public.nexgigs_shop_reviews for select using (true);
  create policy business_owner_all on public.nexgigs_businesses for all using (auth.uid() = owner_user_id) with check (auth.uid() = owner_user_id);
  create policy business_public_read on public.nexgigs_businesses for select using (status = 'approved');
  create policy "Ghost reports publicly readable" on public.nexgigs_ghost_reports for select using (true);
  create policy "Users submit ghost reports" on public.nexgigs_ghost_reports for insert with check (auth.uid() = reporter_id);

  insert into public.nexgigs_notifications values ('${ME}', 'hello');
  insert into public.nexgigs_businesses values ('${ME}', 'pending'), ('${OTHER}', 'approved');
  insert into public.nexgigs_ghost_reports values ('${ME}', '${OTHER}'), ('${OTHER}', '${ME}');
`;

const WRITES = [
  `insert into public.nexgigs_notifications values ('${OTHER}', 'x')`,
  `insert into public.nexgigs_email_log values ('${ME}', 'x')`,
  `insert into public.nexgigs_audit_log values ('${ME}', 'x')`,
  `insert into public.nexgigs_shop_reviews values ('${ME}', 5)`,
  `insert into public.nexgigs_businesses values ('${ME}', 'approved')`,
  "update public.nexgigs_businesses set status = 'approved'",
  "delete from public.nexgigs_businesses",
];

let db;
async function as(role, sql, user = ME) {
  await db.exec("begin");
  try {
    await db.query("select set_config('request.jwt.claims', $1, true)", [
      role === "authenticated" ? JSON.stringify({ sub: user }) : "",
    ]);
    await db.exec(`set local role ${role}`);
    return await db.query(sql);
  } finally {
    await db.exec("rollback");
  }
}

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  for (const sql of WRITES) await as("authenticated", sql); // open beforehand
  await db.exec(MIGRATION);
  await db.exec(MIGRATION); // safe to run on a database that already has it
});

test("members and visitors can't make these writes", async () => {
  for (const role of ["anon", "authenticated"]) {
    for (const sql of WRITES) await assert.rejects(as(role, sql), { code: "42501" }, `${role}: ${sql}`);
  }
});

test("the server still can", async () => {
  for (const sql of WRITES) await as("service_role", sql);
});

test("members keep the access the app uses", async () => {
  const count = async (role, sql) => (await as(role, sql)).rows.length;
  assert.equal(await count("authenticated", "select * from public.nexgigs_notifications"), 1);
  assert.equal(await count("authenticated", "update public.nexgigs_notifications set title = 'read' returning *"), 1);
  assert.equal(await count("anon", "select * from public.nexgigs_businesses"), 1);
  assert.equal(await count("authenticated", "select * from public.nexgigs_businesses"), 2);
  await as("authenticated", `insert into public.nexgigs_ghost_reports values ('${ME}', '${OTHER}')`);
});

test("ghost reports show only to the person who filed them", async () => {
  const mine = await as("authenticated", "select reporter_id from public.nexgigs_ghost_reports");
  assert.deepEqual(mine.rows, [{ reporter_id: ME }]);
  assert.equal((await as("anon", "select * from public.nexgigs_ghost_reports")).rows.length, 0);
  assert.equal((await as("service_role", "select * from public.nexgigs_ghost_reports")).rows.length, 2);
});
