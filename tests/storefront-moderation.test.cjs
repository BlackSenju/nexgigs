// Runs the real storefront migrations in an in-process Postgres (PGlite) with
// a minimal Supabase-style auth shim, then checks the rules as each role.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test, before } = require("node:test");

const MIGRATIONS = [
  "20260424_storefronts_phase_1.sql",
  "20261130000000_storefront_moderation_and_slug_history.sql",
];

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const AUTH_SHIM = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  insert into auth.users (id) values ('${OWNER}'), ('${OTHER}');
`;

const GRANTS = `
  grant usage on schema public to anon, authenticated, service_role;
  grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
`;

let db;

/** Run SQL as a client role, the way PostgREST does: role + JWT claims. */
async function as(role, userId, sql, params) {
  const claims = JSON.stringify(userId ? { role, sub: userId } : { role });
  await db.exec(`reset role; select set_config('request.jwt.claims', '${claims}', false); set role ${role};`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
  }
}

/** Run SQL as a trusted session (migrations, admin tools): no JWT role. */
function asAdmin(sql, params) {
  return db.query(sql, params);
}

async function rejects(promise, pattern) {
  await assert.rejects(promise, (error) => {
    assert.match(String(error.message), pattern);
    return true;
  });
}

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(AUTH_SHIM);
  for (const file of MIGRATIONS) {
    await db.exec(readFileSync(resolve(__dirname, "../supabase/migrations", file), "utf8"));
  }
  await db.exec(GRANTS);
  // Running the new migration twice must be safe.
  await db.exec(readFileSync(resolve(__dirname, "../supabase/migrations", MIGRATIONS[1]), "utf8"));
});

test("owners create drafts and can publish and unpublish, but cannot self-suspend", async () => {
  await rejects(
    as("authenticated", OWNER, `insert into nexgigs_storefronts (user_id, slug, status) values ($1, 'early-bird', 'published')`, [OWNER]),
    /start as drafts/,
  );
  await as("authenticated", OWNER, `insert into nexgigs_storefronts (user_id, slug) values ($1, 'oak-soap')`, [OWNER]);

  // Publishing needs the minimum content even through the raw API.
  await rejects(
    as("authenticated", OWNER, `update nexgigs_storefronts set status = 'published' where user_id = $1`, [OWNER]),
    /tagline and about section/,
  );
  await as("authenticated", OWNER,
    `update nexgigs_storefronts set tagline = 'Small-batch soap', about_html = '<p>Oak Creek</p>' where user_id = $1`, [OWNER]);
  await as("authenticated", OWNER, `update nexgigs_storefronts set status = 'published' where user_id = $1`, [OWNER]);
  await as("authenticated", OWNER, `update nexgigs_storefronts set status = 'draft' where user_id = $1`, [OWNER]);
  await rejects(
    as("authenticated", OWNER, `update nexgigs_storefronts set status = 'suspended' where user_id = $1`, [OWNER]),
    /Only NexGigs can suspend/,
  );
  await rejects(
    as("authenticated", OWNER, `update nexgigs_storefronts set user_id = $2 where user_id = $1`, [OWNER, OTHER]),
    /ownership|row-level security/,
  );
});

test("client requests stay untrusted even with missing or empty JWT claims", async () => {
  for (const claims of ["{}", ""]) {
    await db.exec(`reset role; select set_config('request.jwt.claims', '${claims}', false); set role authenticated;`);
    try {
      const { rows } = await db.query(`select public.nexgigs_is_privileged_request() as trusted`);
      assert.equal(rows[0].trusted, false, `claims=${JSON.stringify(claims)}`);
    } finally {
      await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
    }
  }
  const service = await as("service_role", null, `select public.nexgigs_is_privileged_request() as trusted`);
  assert.equal(service.rows[0].trusted, true);
});

test("other members cannot change someone else's storefront", async () => {
  const result = await as("authenticated", OTHER,
    `update nexgigs_storefronts set tagline = 'hijacked' where user_id = $1 returning id`, [OWNER]);
  assert.equal(result.rows.length, 0);
  const { rows } = await asAdmin(`select tagline from nexgigs_storefronts where user_id = $1`, [OWNER]);
  assert.notEqual(rows[0].tagline, "hijacked");
});

test("a suspended store stays suspended until NexGigs restores it", async () => {
  await asAdmin(`update nexgigs_storefronts set status = 'suspended' where user_id = $1`, [OWNER]);

  await rejects(
    as("authenticated", OWNER, `update nexgigs_storefronts set status = 'published' where user_id = $1`, [OWNER]),
    /under review/,
  );
  await rejects(
    as("authenticated", OWNER, `delete from nexgigs_storefronts where user_id = $1`, [OWNER]),
    /cannot be deleted/,
  );
  // Editing content is still allowed while under review.
  await as("authenticated", OWNER, `update nexgigs_storefronts set tagline = 'Handmade in Oak Creek' where user_id = $1`, [OWNER]);

  const anon = await as("anon", null, `select id from nexgigs_storefronts where slug = 'oak-soap'`);
  assert.equal(anon.rows.length, 0, "suspended stores are hidden from the public");

  await asAdmin(`update nexgigs_storefronts set status = 'published' where user_id = $1`, [OWNER]);
});

test("renamed stores keep their old URL, and nobody else can take it", async () => {
  await as("authenticated", OWNER, `update nexgigs_storefronts set slug = 'oak-creek-soap' where user_id = $1`, [OWNER]);

  const resolved = await as("anon", null, `select public.nexgigs_resolve_storefront_slug('oak-soap') as slug`);
  assert.equal(resolved.rows[0].slug, "oak-creek-soap");

  // Clients can't read the history table directly (RLS with no policies).
  const direct = await as("anon", null, `select * from public.nexgigs_storefront_slug_history`);
  assert.equal(direct.rows.length, 0);

  await as("authenticated", OTHER, `insert into nexgigs_storefronts (user_id, slug) values ($1, 'cudahy-candles')`, [OTHER]);
  await rejects(
    as("authenticated", OTHER, `update nexgigs_storefronts set slug = 'oak-soap' where user_id = $1`, [OTHER]),
    /already taken/,
  );

  // Hidden stores don't reveal where an old slug points.
  await as("authenticated", OWNER, `update nexgigs_storefronts set status = 'draft' where user_id = $1`, [OWNER]);
  const hidden = await as("anon", null, `select public.nexgigs_resolve_storefront_slug('oak-soap') as slug`);
  assert.equal(hidden.rows[0].slug, null);

  // Switching back to your own earlier slug makes it current again.
  await as("authenticated", OWNER, `update nexgigs_storefronts set slug = 'oak-soap' where user_id = $1`, [OWNER]);
  const { rows } = await asAdmin(
    `select old_slug from nexgigs_storefront_slug_history order by old_slug`);
  assert.deepEqual(rows.map((r) => r.old_slug), ["oak-creek-soap"]);
});

test("a store can reserve at most 5 old slugs", async () => {
  for (let i = 1; i <= 8; i++) {
    await as("authenticated", OTHER, `update nexgigs_storefronts set slug = $2 where user_id = $1`, [OTHER, `cudahy-${i}`]);
  }
  const { rows } = await asAdmin(
    `select h.old_slug from nexgigs_storefront_slug_history h
     join nexgigs_storefronts s on s.id = h.storefront_id where s.user_id = $1 order by h.old_slug`, [OTHER]);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((r) => r.old_slug), ["cudahy-3", "cudahy-4", "cudahy-5", "cudahy-6", "cudahy-7"]);
  // Slugs that aged out are free again.
  await as("authenticated", OWNER, `update nexgigs_storefronts set slug = 'cudahy-candles' where user_id = $1`, [OWNER]);
});
