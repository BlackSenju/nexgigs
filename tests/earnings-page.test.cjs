// The yearly earnings summary: on the page, printable, and as a CSV.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8").replace(/\r\n/g, "\n");
function load(path, modules = {}) {
  const { outputText } = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  const localRequire = (name) => {
    if (modules[name]) return modules[name];
    if (name === "server-only") return {};
    return name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`, modules) : require(name);
  };
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

const { yearlyEarnings, earningsCsv, earningsYears } = load("src/lib/earnings.ts");
/** A gig finished at a time on the reader's own clock. */
const gig = (year, month, day, hour, more = {}) => ({
  id: `${year}-${month}-${day}-${hour}`, title: "Mow the lawn", category: "Home & Yard", city: "Milwaukee", client: "Sam P.",
  grossCents: 10000, feeCents: 0, netCents: 10000, completedAt: new Date(year, month - 1, day, hour).toISOString(), ...more,
});

test("a year runs from its first minute to its last, on the member's own clock", () => {
  const gigs = [gig(2025, 12, 31, 23), gig(2026, 1, 1, 0), gig(2026, 12, 31, 23), gig(2027, 1, 1, 0)];
  const summary = yearlyEarnings(gigs, 2026);
  assert.deepEqual(summary.gigs.map((g) => g.id), ["2026-12-31-23", "2026-1-1-0"]);
  assert.equal(summary.months[0].gigs, 1);
  assert.equal(summary.months[11].gigs, 1);
});

test("the totals add up, by month and for the year, to the cent", () => {
  const summary = yearlyEarnings([
    gig(2026, 3, 2, 9, { grossCents: 1010, feeCents: 30, netCents: 980 }),
    gig(2026, 3, 9, 9, { grossCents: 2020, feeCents: 0, netCents: 2020 }),
    gig(2026, 7, 1, 9),
  ], 2026);
  assert.deepEqual([summary.grossCents, summary.feeCents, summary.netCents, summary.gigs.length], [13030, 30, 13000, 3]);
  assert.equal(summary.months.length, 12);
  assert.deepEqual([summary.months[2].netCents, summary.months[2].gigs, summary.months[6].netCents], [3000, 2, 10000]);
  assert.equal(summary.months.reduce((sum, m) => sum + m.netCents, 0), summary.netCents);
});

test("a year with nothing in it is a summary of zero, not an error", () => {
  const summary = yearlyEarnings([], 2026);
  assert.deepEqual([summary.netCents, summary.gigs.length, summary.months.length], [0, 0, 12]);
});

test("this year can always be picked", () => {
  assert.deepEqual(earningsYears(new Date(2027, 0, 1)), [2027, 2026, 2025, 2024]);
  assert.equal(earningsYears(new Date(2031, 5, 1))[0], 2031);
});

test("the CSV holds the same gigs and totals, and a title can't run as a formula", () => {
  const csv = earningsCsv(yearlyEarnings([gig(2026, 3, 2, 9, { title: "=HYPERLINK(1)", client: 'Jo "JJ" K.', grossCents: 1010, feeCents: 30, netCents: 980 })], 2026));
  const lines = csv.split("\n");
  assert.equal(lines[1], `2026-03-02,"'=HYPERLINK(1)","Home & Yard","Milwaukee","Jo ""JJ"" K.",10.10,0.30,9.80`);
  assert.ok(lines.includes("Total paid to you,9.80"));
  assert.ok(lines.includes("Gigs completed,1"));
});

// ── Loading ────────────────────────────────────────────────────────────

function fakeDb({ user = { id: "g1" }, hires = [], error = null, profile = { first_name: "Ada", last_initial: "L" } } = {}) {
  const calls = [];
  const from = (table) => new Proxy({}, {
    get(_, name, self) {
      if (name === "then") {
        const start = calls.findLast(([, method]) => method === "range")?.[2] ?? 0;
        const result = table === "nexgigs_hired_jobs" ? { data: error ? null : hires.slice(start, start + 2), count: hires.length, error } : { data: profile, error: null };
        return (ok, bad) => Promise.resolve(result).then(ok, bad);
      }
      return (...args) => { calls.push([table, name, ...args]); return self; };
    },
  });
  return { calls, from, auth: { getUser: async () => ({ data: { user } }) } };
}
async function finished(year, options) {
  const db = fakeDb(options);
  const { getFinishedGigs } = load("src/lib/actions/earnings.ts", { "@/lib/supabase/server": { createClient: () => db } });
  const original = console.error;
  console.error = () => {};
  try { return { db, result: await getFinishedGigs(year) }; } finally { console.error = original; }
}

test("only the member's own finished gigs are read, with a day to spare on each side of the year", async () => {
  const hire = {
    id: "h1", agreed_price: "50.00", gigger_commission_rate: 0, gigger_payout_cents: 5000, completed_at: "2026-12-31T20:00:00Z",
    job: { title: "Rake leaves", category: "Home & Yard", city: "Milwaukee" }, poster: null,
  };
  const { db, result } = await finished(2026, { hires: [hire] });
  assert.equal(result.ok, true);
  assert.equal(result.name, "Ada L.");
  assert.deepEqual(result.gigs[0], {
    id: "h1", completedAt: "2026-12-31T20:00:00Z", title: "Rake leaves", category: "Home & Yard", city: "Milwaukee",
    client: "A former member", grossCents: 5000, feeCents: 0, netCents: 5000,
  });
  const has = (...call) => assert.ok(db.calls.some((c) => JSON.stringify(c) === JSON.stringify(["nexgigs_hired_jobs", ...call])), call.join());
  has("eq", "gigger_id", "g1");
  has("in", "status", ["completed", "payment_released"]);
  has("gte", "completed_at", "2025-12-31T00:00:00.000Z");
  has("lt", "completed_at", "2027-01-02T00:00:00.000Z");
});

test("the yearly total includes every page even when the server caps results", async () => {
  const hires = Array.from({ length: 5 }, (_, i) => ({
    id: String(i), agreed_price: 10, gigger_commission_rate: 0, gigger_payout_cents: 1000, completed_at: "2026-05-01T15:00:00Z",
  }));
  const { result } = await finished(2026, { hires });
  assert.deepEqual(result.gigs.map((g) => g.id), ["0", "1", "2", "3", "4"]);
});

test("a failed load says so instead of showing $0", async () => {
  assert.equal((await finished(2026, { error: { code: "500" } })).result.ok, false);
  assert.equal((await finished(2026, { user: null })).result.ok, false);
  for (const year of [1999, 2026.5, NaN, "2026", 99999]) {
    const { db, result } = await finished(year);
    assert.equal(result.ok, false, String(year));
    assert.equal(db.calls.length, 0);
  }
});

test("the summary is on the page itself, prints on its own, and keeps the CSV", () => {
  const page = source("src/app/(app)/earnings/page.tsx");
  assert.match(page, /<YearlySummary /);
  assert.match(page, /window\.print\(\)/);
  assert.match(page, /earningsCsv\(/);
  assert.match(page, /if \(!result\.ok\)/);
  // Not while the page is being built: that may have been last year.
  assert.match(page, /useEffect\(\(\) => \{\s*const options = earningsYears\(new Date\(\)\)/);
  assert.match(source("src/components/earnings/printed-summary.tsx"), /data-print-root/);
});

test("the tax tips don't promise a form or repeat the old figures", () => {
  const tips = source("src/components/earnings/tax-tips.tsx");
  assert.doesNotMatch(tips, /automatically|\$0\.70|\$600\+/);
  assert.match(tips, /For 2026[^"]*\$2,000/);
  assert.doesNotMatch(tips, /cents a mile/);
});
