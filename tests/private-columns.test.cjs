// Private columns on profiles and gigs.
//
// Runs the real migration in PGlite with Supabase's default grants (every new
// table and function granted to anon and authenticated) and the row policies
// staging has, so the migration's own revokes are what keep the columns
// private. Then checks the app's code against what the database now allows.
const assert = require("node:assert/strict");
const { readFileSync, readdirSync, statSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { test, before } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const ROOT = resolve(__dirname, "..");
const MIGRATION = readFileSync(
  resolve(ROOT, "supabase/migrations/20261206000000_private_profile_and_gig_columns.sql"),
  "utf8",
);

function load(relativePath, modules = {}, extra = {}) {
  const source = ts.transpileModule(readFileSync(resolve(ROOT, relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const names = ["require", "exports", ...Object.keys(extra)];
  compileFunction(source, names)((name) => modules[name] ?? require(name), exports, ...Object.values(extra));
  return exports;
}

const OWNER = "a0000000-0000-4000-8000-000000000001";
const OTHER = "b0000000-0000-4000-8000-000000000002";
const ADMIN = "c0000000-0000-4000-8000-000000000003";
const OWNER_GIG = "d0000000-0000-4000-8000-000000000004";
const OTHER_GIG = "e0000000-0000-4000-8000-000000000005";

const PRIVATE = {
  nexgigs_profiles: [
    "contact_phone", "contact_email_public", "contact_social",
    "emergency_contact_name", "emergency_contact_phone",
    "latitude", "longitude", "zip_code",
    "stripe_connect_account_id", "stripe_customer_id",
    "persona_inquiry_id", "checkr_candidate_id", "checkr_report_id", "checkr_status",
  ],
  nexgigs_jobs: ["latitude", "longitude", "address", "zip_code"],
};

// The two tables as staging has them, with staging's row policies.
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
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

  create table public.nexgigs_profiles (
    id uuid primary key, first_name text not null, last_initial text not null,
    city text not null, state text not null, zip_code text not null,
    latitude numeric, longitude numeric, neighborhood text, bio text,
    verification_tier text default 'basic', is_gigger boolean default true, is_poster boolean default true,
    is_business boolean default false, stripe_connect_account_id text, stripe_customer_id text,
    identity_verified boolean default false, background_checked boolean default false,
    languages text[] default array['English'], emergency_contact_name text, emergency_contact_phone text,
    created_at timestamptz default now(), avatar_url text, is_admin boolean default false,
    persona_inquiry_id text, persona_verified_at timestamptz,
    checkr_candidate_id text, checkr_report_id text, checkr_status text, checkr_completed_at timestamptz,
    contact_phone text, contact_email_public text, contact_social text,
    share_phone_enabled boolean default false, share_email_enabled boolean default false,
    share_social_enabled boolean default false, followers_count integer default 0, following_count integer default 0,
    business_name text, business_type text, business_description text, business_website text,
    business_logo_url text, business_verified boolean default false, hiring_categories text[] default '{}',
    team_size text, onboarding_welcomed boolean default false, onboarding_tour_completed boolean default false,
    onboarding_checklist_dismissed boolean default false
  );
  alter table public.nexgigs_profiles enable row level security;
  create policy "Profiles publicly readable" on public.nexgigs_profiles for select using (true);
  create policy "Users manage own profile" on public.nexgigs_profiles for all using (auth.uid() = id);

  create table public.nexgigs_jobs (
    id uuid primary key default gen_random_uuid(), poster_id uuid references public.nexgigs_profiles(id),
    title text not null, description text not null, category text not null, subcategory text,
    job_type text not null, duration_type text not null,
    price numeric, price_min numeric, price_max numeric, hourly_rate numeric, estimated_hours numeric,
    city text not null, state text not null, zip_code text not null,
    latitude numeric, longitude numeric, neighborhood text, address text,
    is_remote boolean default false, requires_license boolean default false,
    requires_background_check boolean default false, verification_required text default 'basic',
    status text default 'open', is_urgent boolean default false, urgent_boost_expires_at timestamptz,
    team_size_needed integer default 1, is_team_job boolean default false, milestone_count integer default 1,
    start_date date, end_date date, views_count integer default 0, applications_count integer default 0,
    created_at timestamptz default now(), updated_at timestamptz default now(),
    unique_views integer default 0, saves_count integer default 0
  );
  alter table public.nexgigs_jobs enable row level security;
  create policy "Jobs publicly readable" on public.nexgigs_jobs for select using (true);
  create policy "Posters manage own jobs" on public.nexgigs_jobs for all using (auth.uid() = poster_id);

  -- Two policies on other tables that read these tables as the caller.
  create table public.nexgigs_audit_log (id serial primary key, action text);
  alter table public.nexgigs_audit_log enable row level security;
  create policy "Admins can read audit log" on public.nexgigs_audit_log for select
    using (auth.uid() in (select id from public.nexgigs_profiles where is_admin = true));
  create table public.nexgigs_job_views (id serial primary key, job_id uuid);
  alter table public.nexgigs_job_views enable row level security;
  create policy "Job views readable by poster" on public.nexgigs_job_views for select
    using (job_id in (select id from public.nexgigs_jobs where poster_id = auth.uid()));

  insert into public.nexgigs_profiles
    (id, first_name, last_initial, city, state, zip_code, latitude, longitude, is_admin,
     contact_phone, contact_email_public, contact_social, emergency_contact_name, emergency_contact_phone,
     stripe_connect_account_id, stripe_customer_id, persona_inquiry_id,
     checkr_candidate_id, checkr_report_id, checkr_status)
  values
    ('${OWNER}', 'Dana', 'D', 'Milwaukee', 'WI', '53202', 43.0412, -87.9071, false,
     '414-555-0101', 'dana@example.com', '@dana', 'Pat D', '414-555-0102',
     'acct_owner', 'cus_owner', 'inq_owner', 'cand_owner', 'rep_owner', 'clear'),
    ('${OTHER}', 'Omar', 'O', 'Racine', 'WI', '53403', 42.7261, -87.7829, false,
     '262-555-0103', 'omar@example.com', '@omar', 'Sam O', '262-555-0104',
     'acct_other', 'cus_other', 'inq_other', 'cand_other', 'rep_other', 'pending'),
    ('${ADMIN}', 'Ada', 'A', 'Madison', 'WI', '53703', null, null, true,
     null, null, null, null, null, null, null, null, null, null, null);
  insert into public.nexgigs_jobs
    (id, poster_id, title, description, category, job_type, duration_type, city, state, zip_code, latitude, longitude, address)
  values
    ('${OWNER_GIG}', '${OWNER}', 'Mow the lawn', 'Front and back', 'Yard Work', 'task', 'one_time',
     'Milwaukee', 'WI', '53202', 43.0412, -87.9071, '12 Example St'),
    ('${OTHER_GIG}', '${OTHER}', 'Fix a fence', 'Two panels', 'Handyman', 'task', 'one_time',
     'Racine', 'WI', '53403', 42.7261, -87.7829, '34 Sample Ave');
  insert into public.nexgigs_audit_log (action) values ('signed in');
  insert into public.nexgigs_job_views (job_id) values ('${OWNER_GIG}'), ('${OTHER_GIG}');
`;

let db;

async function as(target, role, userId, sql, params) {
  const claims = JSON.stringify(userId ? { role, sub: userId } : { role });
  await target.exec(`reset role; select set_config('request.jwt.claims', '${claims}', false); set role ${role};`);
  try {
    return await target.query(sql, params);
  } finally {
    await target.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
  }
}
const anon = (sql, params) => as(db, "anon", null, sql, params);
const member = (userId, sql, params) => as(db, "authenticated", userId, sql, params);
const service = (sql, params) => as(db, "service_role", null, sql, params);

async function denied(promise, what) {
  await assert.rejects(promise, (error) => {
    assert.match(String(error.message), /permission denied/, what);
    return true;
  }, what);
}

async function grantedColumns(target, table, role) {
  const { rows } = await target.query(
    `select column_name from information_schema.column_privileges
     where table_schema = 'public' and table_name = $1 and grantee = $2 and privilege_type = 'SELECT'
     order by column_name`,
    [table, role],
  );
  return rows.map((row) => row.column_name);
}

async function newDatabase() {
  const { PGlite } = await import("@electric-sql/pglite");
  const fresh = new PGlite();
  await fresh.exec(SETUP);
  return fresh;
}

before(async () => {
  db = await newDatabase();
  // Before the migration, the hole is real: this is what it closes.
  const { rows } = await anon(`select contact_phone, latitude from public.nexgigs_profiles where id = '${OWNER}'`);
  assert.equal(rows[0].contact_phone, "414-555-0101");
  await db.exec(MIGRATION);
  await db.exec(MIGRATION);
});

// ── What the public key can no longer read ──────────────────────────────────

test("nobody without the service role can select a private profile column", async () => {
  for (const column of PRIVATE.nexgigs_profiles) {
    const sql = `select ${column} from public.nexgigs_profiles where id = '${OWNER}'`;
    await denied(anon(sql), `anon reading ${column}`);
    await denied(member(OTHER, sql), `another member reading ${column}`);
    // A column grant can't depend on the row, so the owner is refused here too
    // and reads their own through nexgigs_my_profile() instead.
    await denied(member(OWNER, sql), `the owner reading ${column} from the table`);
  }
});

test("nobody without the service role can select a private gig column", async () => {
  for (const column of PRIVATE.nexgigs_jobs) {
    const sql = `select ${column} from public.nexgigs_jobs`;
    await denied(anon(sql), `anon reading ${column}`);
    await denied(member(OTHER, sql), `another member reading ${column}`);
    await denied(member(OWNER, sql), `the poster reading ${column} from the table`);
  }
});

test("select * is refused, and a private column can't be used to filter or sort either", async () => {
  await denied(anon("select * from public.nexgigs_profiles"));
  await denied(member(OTHER, "select * from public.nexgigs_profiles"));
  await denied(anon("select * from public.nexgigs_jobs"));
  await denied(member(OTHER, "select * from public.nexgigs_jobs"));
  // Filtering would let someone confirm a guess one value at a time.
  await denied(anon("select id from public.nexgigs_profiles where contact_phone = '414-555-0101'"));
  await denied(member(OTHER, "select id from public.nexgigs_profiles where zip_code = '53202'"));
  await denied(anon("select id from public.nexgigs_jobs where latitude > 43"));
  await denied(member(OTHER, "select id from public.nexgigs_jobs order by longitude"));
  await denied(anon("select count(*) from public.nexgigs_jobs where address ilike '%Example%'"));
});

// ── What still works ────────────────────────────────────────────────────────

test("the public columns of every profile and gig are still readable", async () => {
  for (const read of [anon, (sql) => member(OTHER, sql)]) {
    const profiles = await read(
      "select id, first_name, last_initial, avatar_url, bio, city, state, languages, identity_verified, is_admin, created_at from public.nexgigs_profiles order by first_name",
    );
    assert.deepEqual(profiles.rows.map((row) => row.first_name), ["Ada", "Dana", "Omar"]);
    const gigs = await read(
      "select id, poster_id, title, description, category, city, state, neighborhood, price, status, created_at from public.nexgigs_jobs order by title",
    );
    assert.deepEqual(gigs.rows.map((row) => row.title), ["Fix a fence", "Mow the lawn"]);
  }
});

test("every column is either granted or on the private list, with nothing in both", async () => {
  for (const [table, privateColumns] of Object.entries(PRIVATE)) {
    const { rows } = await db.query(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = $1",
      [table],
    );
    const all = rows.map((row) => row.column_name).sort();
    for (const role of ["anon", "authenticated"]) {
      const granted = await grantedColumns(db, table, role);
      assert.deepEqual([...granted, ...privateColumns].sort(), all, `${role} on ${table}`);
    }
  }
});

test("row policies on other tables that read these tables as the caller still work", async () => {
  assert.equal((await member(ADMIN, "select action from public.nexgigs_audit_log")).rows.length, 1);
  assert.equal((await member(OWNER, "select action from public.nexgigs_audit_log")).rows.length, 0);
  const views = await member(OWNER, "select job_id from public.nexgigs_job_views");
  assert.deepEqual(views.rows.map((row) => row.job_id), [OWNER_GIG]);
});

test("the service role still reads everything", async () => {
  const profile = await service(`select * from public.nexgigs_profiles where id = '${OTHER}'`);
  assert.equal(profile.rows[0].contact_phone, "262-555-0103");
  assert.equal(profile.rows[0].stripe_connect_account_id, "acct_other");
  const gig = await service(`select * from public.nexgigs_jobs where id = '${OTHER_GIG}'`);
  assert.equal(gig.rows[0].address, "34 Sample Ave");
  assert.equal(Number(gig.rows[0].latitude), 42.7261);
});

// ── The owner's path ────────────────────────────────────────────────────────

test("a member reads their own private profile fields through nexgigs_my_profile()", async () => {
  const { rows } = await member(OWNER, "select * from public.nexgigs_my_profile()");
  assert.equal(rows.length, 1);
  const mine = rows[0];
  assert.equal(mine.id, OWNER);
  assert.equal(mine.contact_phone, "414-555-0101");
  assert.equal(mine.contact_email_public, "dana@example.com");
  assert.equal(mine.contact_social, "@dana");
  assert.equal(mine.emergency_contact_name, "Pat D");
  assert.equal(mine.emergency_contact_phone, "414-555-0102");
  assert.equal(mine.zip_code, "53202");
  assert.equal(Number(mine.latitude), 43.0412);
  assert.equal(Number(mine.longitude), -87.9071);
  assert.equal(mine.stripe_connect_account_id, "acct_owner");
  assert.equal(mine.stripe_customer_id, "cus_owner");
  assert.equal(mine.persona_inquiry_id, "inq_owner");
  assert.equal(mine.checkr_candidate_id, "cand_owner");
  assert.equal(mine.checkr_report_id, "rep_owner");
  assert.equal(mine.checkr_status, "clear");
  assert.equal(mine.first_name, "Dana", "public columns come along, so one call replaces select *");
});

test("nexgigs_my_profile() never returns anyone else's row", async () => {
  const other = await member(OTHER, "select id, contact_phone from public.nexgigs_my_profile()");
  assert.deepEqual(other.rows, [{ id: OTHER, contact_phone: "262-555-0103" }]);
  // No way to ask for a different member: the function takes no argument and
  // a filter only narrows the caller's own row.
  const probe = await member(OTHER, `select id from public.nexgigs_my_profile() where id = '${OWNER}'`);
  assert.equal(probe.rows.length, 0);
  // A signed-in session with no user id gets nothing rather than everything.
  const noUser = await as(db, "authenticated", null, "select id from public.nexgigs_my_profile()");
  assert.equal(noUser.rows.length, 0);
  await denied(anon("select * from public.nexgigs_my_profile()"), "anon calling nexgigs_my_profile");
});

test("a poster reads their own gigs' private fields through nexgigs_my_jobs_private()", async () => {
  const mine = await member(OWNER, "select * from public.nexgigs_my_jobs_private()");
  assert.equal(mine.rows.length, 1);
  assert.equal(mine.rows[0].id, OWNER_GIG);
  assert.equal(mine.rows[0].zip_code, "53202");
  assert.equal(mine.rows[0].address, "12 Example St");
  assert.equal(Number(mine.rows[0].latitude), 43.0412);
  assert.equal(Number(mine.rows[0].longitude), -87.9071);

  const probe = await member(OWNER, `select id from public.nexgigs_my_jobs_private() where id = '${OTHER_GIG}'`);
  assert.equal(probe.rows.length, 0);
  assert.equal((await member(ADMIN, "select id from public.nexgigs_my_jobs_private()")).rows.length, 0);
  await denied(anon("select * from public.nexgigs_my_jobs_private()"), "anon calling nexgigs_my_jobs_private");
});

test("owners can still write their private columns, and only their own", async () => {
  const updated = await member(OWNER, `update public.nexgigs_profiles set contact_phone = '414-555-0199', latitude = null, longitude = null where id = '${OWNER}'`);
  assert.equal(updated.affectedRows, 1);
  const stranger = await member(OTHER, `update public.nexgigs_profiles set contact_phone = 'x' where id = '${OWNER}'`);
  assert.equal(stranger.affectedRows, 0);
  const { rows } = await member(OWNER, "select contact_phone, latitude from public.nexgigs_my_profile()");
  assert.deepEqual(rows, [{ contact_phone: "414-555-0199", latitude: null }]);

  // Posting a gig writes the private location columns and gets its id back.
  const posted = await member(
    OWNER,
    `insert into public.nexgigs_jobs (poster_id, title, description, category, job_type, duration_type, city, state, zip_code, latitude, longitude)
     values ('${OWNER}', 'Rake leaves', 'Back yard', 'Yard Work', 'task', 'one_time', 'Milwaukee', 'WI', '53202', 43.04, -87.9)
     returning id`,
  );
  assert.equal(posted.rows.length, 1);
  // Asking for the whole row back is what a bare .select() after an insert
  // does, and it is refused: the app must name the columns it wants back.
  await denied(member(
    OWNER,
    `insert into public.nexgigs_jobs (poster_id, title, description, category, job_type, duration_type, city, state, zip_code)
     values ('${OWNER}', 'Shovel snow', 'Driveway', 'Yard Work', 'task', 'one_time', 'Milwaukee', 'WI', '53202')
     returning *`,
  ));
  const cancelled = await member(OWNER, `update public.nexgigs_jobs set status = 'cancelled' where id = '${posted.rows[0].id}'`);
  assert.equal(cancelled.affectedRows, 1);
});

// ── The migration itself ────────────────────────────────────────────────────

test("running it again changes nothing, and clears a stray grant on a private column", async () => {
  const snapshot = async () => ({
    profilesAnon: await grantedColumns(db, "nexgigs_profiles", "anon"),
    profilesMember: await grantedColumns(db, "nexgigs_profiles", "authenticated"),
    jobsAnon: await grantedColumns(db, "nexgigs_jobs", "anon"),
    jobsMember: await grantedColumns(db, "nexgigs_jobs", "authenticated"),
  });
  const first = await snapshot();
  await db.exec(MIGRATION);
  assert.deepEqual(await snapshot(), first);

  await db.exec("grant select (contact_phone) on public.nexgigs_profiles to anon; grant select (address) on public.nexgigs_jobs to authenticated;");
  assert.equal((await anon("select contact_phone from public.nexgigs_profiles")).rows.length, 3);
  await db.exec(MIGRATION);
  assert.deepEqual(await snapshot(), first);
  await denied(anon("select contact_phone from public.nexgigs_profiles"));
  await denied(member(OTHER, "select address from public.nexgigs_jobs"));
});

test("it refuses to finish if a private column is still readable some other way", async () => {
  const leaky = await newDatabase();
  // A role the public key inherits from, holding the whole table.
  await leaky.exec("create role reporting nologin; grant select on public.nexgigs_profiles to reporting; grant reporting to anon;");
  await assert.rejects(leaky.exec(MIGRATION), /Private columns are still readable: anon can read nexgigs_profiles\.contact_phone/);
  // The failed run rolled back: nothing was half-applied.
  const { rows } = await leaky.query("select count(*)::int as n from pg_proc where proname = 'nexgigs_my_profile'");
  assert.equal(rows[0].n, 0);
  await leaky.close();
});

// ── The app's code against the grants ───────────────────────────────────────

// The columns this migration grants, plus any a later migration makes public on purpose.
function grantList(table) {
  const pattern = new RegExp(`grant select \\(([^)]+)\\) on public\\.${table} to anon, authenticated;`, "g");
  const dir = resolve(ROOT, "supabase/migrations");
  const later = readdirSync(dir).filter((name) => name > "20261206000000").sort()
    .map((name) => readFileSync(join(dir, name), "utf8"));
  const matches = [MIGRATION, ...later].flatMap((sql) => [...sql.matchAll(pattern)]);
  assert.ok(matches.length > 0, `column grant for ${table}`);
  return matches.flatMap((match) => match[1].split(",").map((name) => name.trim()).filter(Boolean));
}
const GRANTED = { nexgigs_profiles: grantList("nexgigs_profiles"), nexgigs_jobs: grantList("nexgigs_jobs") };

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && name !== "database.types.ts" ? [path] : [];
  });
}

test("the column lists pages share name only granted columns", () => {
  const gigFeed = load("src/lib/gig-feed.ts", { "@/lib/distance-band": load("src/lib/distance-band.ts") });
  const profilePage = readFileSync(resolve(ROOT, "src/app/(app)/profile/[id]/page.tsx"), "utf8");
  const lists = {
    nexgigs_jobs: gigFeed.GIG_PUBLIC_COLUMNS,
    nexgigs_profiles: profilePage.match(/const PUBLIC_PROFILE_COLUMNS =\s*"([^"]+)"/)?.[1] ?? "",
  };
  for (const [table, list] of Object.entries(lists)) {
    const names = list.split(",").map((name) => name.trim());
    assert.ok(names.length > 5, `the ${table} list names its columns`);
    assert.deepEqual(names.filter((name) => !GRANTED[table].includes(name)), [], `${table}: only granted columns`);
  }
});

// ── Other people's locations, read by the service role ──────────────────────

function locationModule({ jobs = [], profiles = [], failing = false, configured = true } = {}) {
  const queries = [];
  const admin = {
    from(table) {
      const query = { table, columns: null, ids: null };
      queries.push(query);
      return {
        select(columns) { query.columns = columns; return this; },
        async in(column, ids) {
          query.ids = ids;
          if (failing) return { data: null, error: { code: "57014" } };
          const rows = table === "nexgigs_jobs" ? jobs : profiles;
          return { data: rows.filter((row) => ids.includes(row.id)), error: null };
        },
      };
    },
  };
  const gigFeed = load("src/lib/gig-feed.ts", { "@/lib/distance-band": load("src/lib/distance-band.ts") });
  const location = load("src/lib/private-location.ts", {
    "@/lib/gig-feed": gigFeed,
    "@/lib/supabase/admin": {
      createAdminClient() {
        if (!configured) throw new Error("Missing Supabase admin credentials");
        return admin;
      },
    },
  }, { console: { ...console, error() {} } });
  return { location, queries };
}

test("gig and member locations leave the helper only as an approximate area", async () => {
  const { location, queries } = locationModule({
    jobs: [
      { id: OWNER_GIG, latitude: "43.0412", longitude: "-87.9071" },
      { id: OTHER_GIG, latitude: null, longitude: null },
    ],
    profiles: [{ id: OTHER, latitude: 42.7261, longitude: -87.7829 }],
  });

  const gigs = await location.gigAreas([OWNER_GIG, OTHER_GIG, OWNER_GIG, null]);
  assert.deepEqual(Array.from(gigs.entries()), [[OWNER_GIG, { latitude: 43.045, longitude: -87.905 }]]);
  assert.deepEqual(queries[0], { table: "nexgigs_jobs", columns: "id, latitude, longitude", ids: [OWNER_GIG, OTHER_GIG] });

  const members = await location.memberAreas([OTHER]);
  assert.deepEqual(Array.from(members.entries()), [[OTHER, { latitude: 42.725, longitude: -87.785 }]]);
  // Nothing returned carries the stored coordinates.
  assert.doesNotMatch(JSON.stringify([...gigs, ...members]), /43\.0412|87\.9071|42\.7261|87\.7829/);
});

test("with nothing to look up, a failed query or no service role, there is simply no location", async () => {
  const empty = locationModule();
  assert.equal((await empty.location.gigAreas([])).size, 0);
  assert.equal(empty.queries.length, 0, "no query for an empty list");

  const failing = locationModule({ failing: true });
  assert.equal((await failing.location.gigAreas([OWNER_GIG])).size, 0);
  assert.equal((await failing.location.memberAreas([OTHER])).size, 0);

  const unconfigured = locationModule({ configured: false });
  assert.equal((await unconfigured.location.gigAreas([OWNER_GIG])).size, 0);
});

test("instant match hands a poster a distance band and nothing finer", () => {
  const action = readFileSync(resolve(ROOT, "src/lib/actions/instant-match.ts"), "utf8");
  // It never holds a stored coordinate, only the helper's approximate areas.
  assert.doesNotMatch(action, /latitude|longitude|calculateDistance/);
  assert.ok(action.includes("milesBetween(jobArea, candidateArea)"));
  // The score goes back to the poster, so it is built from the band too:
  // scoring by miles would return the distance the band is there to hide.
  assert.ok(action.includes("score += BAND_POINTS[distanceBandIndex(distance)] ?? 0;"));
  assert.doesNotMatch(action, /distance\s*\*|distance\.toFixed|^\s*distance,\s*$/m);
  // And it can't be repeated freely from many made-up gigs.
  assert.ok(action.includes('withinLimits([["instantMatchPerUser", user.id]])'));
  const page = readFileSync(resolve(ROOT, "src/app/(app)/jobs/[id]/instant-match/page.tsx"), "utf8");
  assert.doesNotMatch(page, /formatDistance|match\.distance\b/);
});

test("the location helper is not a server action, and only the two lookups use it", () => {
  const helper = readFileSync(resolve(ROOT, "src/lib/private-location.ts"), "utf8");
  // An exported function in a "use server" file is callable by anyone.
  assert.doesNotMatch(helper, /^\s*["']use server["']/m);
  const users = sourceFiles(join(ROOT, "src"))
    .filter((file) => readFileSync(file, "utf8").includes("@/lib/private-location"))
    .map((file) => file.slice(ROOT.length + 1).replaceAll("\\", "/"))
    .sort();
  assert.deepEqual(users, ["src/lib/actions/gig-feed.ts", "src/lib/actions/instant-match.ts"]);
});

test("no query selects every column of a profile or gig, or a private one without the service role", () => {
  const offenders = [];
  const embedStar = /nexgigs_(?:jobs|profiles)(?:![a-z_0-9]+)?\(\s*\*/;
  const fromTable = /(\w+)\s*\.from\(\s*["'`]nexgigs_(profiles|jobs)["'`]\s*\)/g;

  for (const file of sourceFiles(join(ROOT, "src"))) {
    const text = readFileSync(file, "utf8");
    const name = file.slice(ROOT.length + 1).replaceAll("\\", "/");
    const lineOf = (index) => text.slice(0, index).split("\n").length;

    text.split("\n").forEach((line, index) => {
      if (embedStar.test(line)) offenders.push(`${name}:${index + 1}: embeds every column`);
    });

    for (const match of text.matchAll(fromTable)) {
      const [whole, client, table] = match;
      // The rest of this query: up to the next query or the end of the statement.
      const rest = text.slice(match.index + whole.length);
      const chain = rest.slice(0, rest.search(/\.from\(|;/));
      const where = `${name}:${lineOf(match.index)}`;

      if (/\.select\(\s*\)/.test(chain) || /\.select\(\s*["'`]\s*\*/.test(chain)) {
        offenders.push(`${where}: selects every column of ${table}`);
      }
      // Reads through the service role are allowed to name private columns.
      // In these files the client is the service role under another name.
      const serviceRole = client === "admin" || /src\/app\/api\/webhooks\//.test(name);
      const selected = chain.match(/\.select\(\s*(["'`])([\s\S]*?)\1/)?.[2] ?? "";
      const filters = Array.from(chain.matchAll(/\.(?:eq|neq|in|is|ilike|like|gt|gte|lt|lte|order|not)\(\s*["'`](\w+)["'`]/g), (found) => found[1]);
      if (!serviceRole) {
        for (const column of PRIVATE[`nexgigs_${table}`]) {
          if (new RegExp(`\\b${column}\\b`).test(selected)) offenders.push(`${where}: selects private column ${column}`);
          if (filters.includes(column)) offenders.push(`${where}: filters on private column ${column}`);
        }
      }
    }
  }
  assert.deepEqual(offenders, []);
});
