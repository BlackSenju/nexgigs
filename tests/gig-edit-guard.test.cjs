const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");

test("the database checks the gig at save time, including a checkout while still open", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns int language sql stable as $$select 7$$;
      create table nexgigs_jobs(id int primary key, poster_id int, status text,
        title text, description text, category text, duration_type text, is_urgent boolean,
        city text, state text, zip_code text, neighborhood text, is_remote boolean,
        price numeric, price_min numeric, price_max numeric, hourly_rate numeric,
        team_size_needed int, start_date date);
      create table nexgigs_applications(job_id int, status text);
      create table nexgigs_hired_jobs(job_id int, status text);
      insert into nexgigs_jobs(id, poster_id, status, price) values (1,7,'open',100);
    `);
    await db.exec(readFileSync(resolve(__dirname, "../supabase/migrations/20261231010000_guard_open_gig_edits.sql"), "utf8"));
    await db.exec("insert into nexgigs_applications values (1,'pending')");
    const edit = (values) => db.exec("update nexgigs_jobs set " + values + " where id=1");
    for (const change of ["price=90", "price=null, hourly_rate=50", "city='Elsewhere'", "category='Other'"]) {
      await assert.rejects(edit(change), { code: "NG002" });
    }
    await edit("price=110, title='New title'");
    await db.exec("insert into nexgigs_hired_jobs values (1,'awaiting_payment')");
    await assert.rejects(edit("title='Too late'"), { code: "NG001" });
    await db.exec("update nexgigs_hired_jobs set status='cancelled'; update nexgigs_applications set status='rejected'");
    await edit("price=null, price_min=50, price_max=90");
    await db.exec("update nexgigs_applications set status='pending'");
    await assert.rejects(edit("price_min=45"), { code: "NG002" });
    await assert.rejects(edit("price_max=null"), { code: "NG002" });
    await edit("status='hired'");
  } finally {
    await db.close();
  }
});
