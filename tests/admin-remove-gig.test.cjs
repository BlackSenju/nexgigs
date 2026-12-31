// An admin taking a gig down must not take its hires, payments and reviews
// with it (review finding H9, Dec 30, 2026).
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8").replace(/\r\n/g, "\n");
function load(path, overrides = {}) {
  const { outputText } = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])((name) => {
    if (name === "server-only") return {};
    return overrides[name] ?? (name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`, overrides) : require(name));
  }, exports);
  return exports;
}
async function quietly(fn) {
  const saved = console.error;
  console.error = () => {};
  try { return await fn(); } finally { console.error = saved; }
}

const { LIVE_HIRE_STATUSES } = load("src/lib/gig-payments.ts");
const ME = "admin-1";

/** A small stand-in database that really filters, updates and refuses to delete. */
function database(tables, failing = {}, onUpdate = () => {}) {
  const from = (table) => {
    let rows = tables[table];
    let change = null;
    const run = () => {
      const error = failing[`${table}:${change ? "update" : "select"}`];
      if (error) return { data: null, error };
      if (change) { rows.forEach((row) => Object.assign(row, change)); onUpdate(table, tables); }
      return { data: rows.map((row) => ({ ...row })), error: null };
    };
    const query = {
      select: () => query,
      eq: (key, value) => { rows = rows.filter((r) => r[key] === value); return query; },
      in: (key, values) => { rows = rows.filter((r) => values.includes(r[key])); return query; },
      limit: () => query,
      update: (values) => { change = values; return query; },
      insert: async (row) => { tables[table].push(row); return { error: null }; },
      delete: () => { throw new Error(`deleted from ${table}`); },
      maybeSingle: async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error }; },
      single: async () => query.maybeSingle(),
      then: (ok, bad) => Promise.resolve(run()).then(ok, bad),
    };
    return query;
  };
  return { from, rpc: async () => ({ error: null }), auth: { getUser: async () => ({ data: { user: { id: ME } } }) } };
}

function world({ admin = true, jobStatus = "open", hire = null, failing, onUpdate } = {}) {
  const tables = {
    nexgigs_profiles: [{ id: ME, is_admin: admin, first_name: "Ann", last_initial: "A" }],
    nexgigs_jobs: [{ id: "g1", title: "Mow", status: jobStatus, poster_id: "p1" }, { id: "g2", title: "Paint", status: "open", poster_id: "p1" }],
    nexgigs_hired_jobs: hire ? [{ id: "h1", job_id: "g1", status: hire }] : [],
    nexgigs_applications: [
      { id: "a1", job_id: "g1", status: "pending" }, { id: "a2", job_id: "g1", status: "accepted" },
      { id: "a3", job_id: "g2", status: "pending" },
    ],
  };
  const audit = [];
  const client = database(tables, failing, onUpdate);
  const overrides = {
    "@/lib/supabase/server": { createClient: () => client },
    "@/lib/supabase/admin": { createAdminClient: () => client },
    "@/lib/audit": { logAuditEvent: async (...entry) => { audit.push(entry); } },
  };
  return { tables, audit, overrides, admin: load("src/lib/actions/admin.ts", overrides) };
}
const status = (w, table, id) => w.tables[table].find((r) => r.id === id).status;

test("removing a gig hides it and keeps every record", async () => {
  const w = world({ jobStatus: "completed", hire: "completed" });
  assert.deepEqual(await w.admin.adminRemoveJob("g1"), { success: true });
  assert.equal(status(w, "nexgigs_jobs", "g1"), "cancelled");
  assert.equal(status(w, "nexgigs_hired_jobs", "h1"), "completed");
  assert.equal(status(w, "nexgigs_applications", "a1"), "rejected");
  assert.equal(status(w, "nexgigs_applications", "a2"), "accepted", "the hired person's application is history, not waiting");
  assert.deepEqual([status(w, "nexgigs_jobs", "g2"), status(w, "nexgigs_applications", "a3")], ["open", "pending"], "other gigs are untouched");
  assert.deepEqual(w.audit, [[ME, "admin.action", "job", "g1", { action: "gig_removed", title: "Mow", previous_status: "completed" }]]);
});

test("a gig with a hire under way is left alone, and the admin is told", async () => {
  // Every state the database counts as unfinished (20261216000000_gig_payment_loop).
  assert.deepEqual([...LIVE_HIRE_STATUSES].sort(), ["active", "awaiting_payment", "cancelling", "done", "problem", "releasing"]);
  for (const hire of LIVE_HIRE_STATUSES) {
    const w = world({ hire });
    assert.match((await w.admin.adminRemoveJob("g1")).error, /Someone is hired/, hire);
    assert.deepEqual([status(w, "nexgigs_jobs", "g1"), status(w, "nexgigs_applications", "a1")], ["open", "pending"]);
  }
});

test("a hire that starts at the same moment wins, and everything goes back as it was", async () => {
  for (const moment of ["nexgigs_jobs", "nexgigs_applications"]) {
    let started = false;
    const w = world({ onUpdate: (table, tables) => {
      if (table !== moment || started) return;
      started = true;
      tables.nexgigs_hired_jobs.push({ id: "h9", job_id: "g1", status: "awaiting_payment" });
    } });
    assert.match((await w.admin.adminRemoveJob("g1")).error, /Someone is hired/, moment);
    assert.deepEqual([status(w, "nexgigs_jobs", "g1"), status(w, "nexgigs_applications", "a1"), status(w, "nexgigs_applications", "a2")],
      ["open", "pending", "accepted"], moment);
    assert.equal(w.audit.length, 0);
  }
});

test("if the hire check fails, nothing is removed", async () => {
  const w = world({ hire: "active", failing: { "nexgigs_hired_jobs:select": { message: "down" } } });
  assert.ok((await quietly(() => w.admin.adminRemoveJob("g1"))).error);
  assert.equal(status(w, "nexgigs_jobs", "g1"), "open");
});

test("a failed save is reported, not shown as removed", async () => {
  const w = world({ failing: { "nexgigs_jobs:update": { message: "down" } } });
  assert.ok((await quietly(() => w.admin.adminRemoveJob("g1"))).error);
  assert.deepEqual([status(w, "nexgigs_applications", "a1"), w.audit.length], ["pending", 0]);
});

test("only admins can remove a gig", async () => {
  const w = world({ admin: false });
  assert.deepEqual(await w.admin.adminRemoveJob("g1"), { error: "Not authorized" });
  assert.equal(status(w, "nexgigs_jobs", "g1"), "open");
});

test("removing twice is fine, and a gig that doesn't exist says so", async () => {
  const w = world({ jobStatus: "cancelled" });
  assert.deepEqual(await w.admin.adminRemoveJob("g1"), { success: true });
  assert.match((await w.admin.adminRemoveJob("nope")).error, /already gone/);
  assert.equal(w.audit.length, 0);
});

test("a closed or removed gig takes no new bids", async () => {
  for (const jobStatus of ["cancelled", "completed", "hired"]) {
    const w = world({ jobStatus });
    const { applyToJob } = load("src/lib/actions/jobs.ts", {
      ...w.overrides,
      "@/lib/email": {}, "@/lib/discord": {}, "@/lib/notifications": {}, "@/lib/geocoding": {}, "@/lib/actions/notifications": {},
    });
    assert.deepEqual(await applyToJob("g1", 50, ""), { error: "This gig is closed" }, jobStatus);
    assert.equal(w.tables.nexgigs_applications.length, 3);
  }
});

test("a removed gig opens only for its poster and the people who applied", () => {
  const { canOpenGig } = load("src/lib/gig-visibility.ts");
  const stranger = { isPoster: false, applied: false };
  assert.equal(canOpenGig({ status: "cancelled" }, stranger), false);
  assert.equal(canOpenGig({ status: "cancelled" }, { isPoster: true, applied: false }), true);
  assert.equal(canOpenGig({ status: "cancelled" }, { isPoster: false, applied: true }), true);
  for (const open of ["open", "hired", "completed", null]) assert.equal(canOpenGig({ status: open }, stranger), true);
  assert.match(source("src/app/(app)/saved/page.tsx"), /filter\(\(job\) => job\.status !== "cancelled"\)/);
  assert.match(source("src/app/(app)/jobs/[id]/page.tsx"), /if \(canOpenGig\(gig, \{ isPoster, applied: hasApplied \}\)\) setJob\(gig\);/);
});

test("a removed gig's words stay out of link previews and search", async () => {
  const gig = { title: "BAD WORDS", description: "BAD WORDS", city: "Milwaukee", state: "WI", status: "cancelled" };
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: gig, error: null }) };
  const { generateMetadata } = load("src/app/(app)/jobs/[id]/layout.tsx", {
    "@/lib/supabase/server": { createClient: () => ({ from: () => query }) },
  });
  const metadata = await generateMetadata({ params: { id: "g1" } });
  assert.doesNotMatch(JSON.stringify(metadata), /BAD WORDS/);
  assert.ok(metadata.robots);
});

test("nothing in the app deletes a gig outright, and admins confirm first", () => {
  for (const path of ["src/lib/actions/admin.ts", "src/lib/actions/jobs.ts"]) {
    assert.doesNotMatch(source(path), /from\("nexgigs_jobs"\)\s*\.delete\(/, path);
  }
  const tab = source("src/app/(app)/admin/jobs-tab.tsx");
  assert.match(tab, /<ConfirmDialog[\s\S]*open=\{removing !== null\}[\s\S]*confirmVariant="danger"/);
  assert.match(tab, /if \(result\.error\) setError\(result\.error\)/);
});
