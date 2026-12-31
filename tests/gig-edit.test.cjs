// Editing a posted gig: what can change, when, and who is told.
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

const rules = load("src/lib/gig-edit.ts");
const NOW = new Date("2026-12-30T18:00:00Z");
const JOB_ID = "11111111-1111-4111-8111-111111111111";

/** A gig as the database holds it. */
const ROW = {
  id: JOB_ID, poster_id: "u1", status: "open",
  title: "Mow the lawn", description: "Front and back", category: "Home & Yard", duration_type: "One-time",
  price: 75, price_min: null, price_max: null, hourly_rate: null,
  city: "Milwaukee", state: "WI", zip_code: "53202", neighborhood: "Bay View", is_remote: false,
  is_urgent: false, team_size_needed: 1, start_date: null,
};
const FORM = rules.editFromRow(ROW);
const read = (changes = {}) => rules.readGigEdit({ ...FORM, ...changes }, FORM, NOW);

// ── Reading the form ───────────────────────────────────────────────────

test("an unchanged gig reads back as itself", () => {
  const result = read();
  assert.equal(result.error, undefined);
  assert.deepEqual(result.edit, FORM);
  assert.deepEqual(rules.changedParts(FORM, result.edit), []);
});

test("each kind of pay is read from the gig the way the gig page shows it", () => {
  const kind = (pay) => rules.editFromRow({ ...ROW, price: null, ...pay }).pay;
  assert.deepEqual(kind({ price: "80.50" }), { type: "fixed", price: 80.5 });
  assert.deepEqual(kind({ price_min: 50, price_max: 150 }), { type: "range", min: 50, max: 150 });
  assert.deepEqual(kind({ hourly_rate: 25 }), { type: "hourly", rate: 25 });
  assert.deepEqual(kind({ price: 80, hourly_rate: 25 }), { type: "hourly", rate: 25 });
  assert.deepEqual(kind({}), { type: "open" });
});

test("the form refuses what a gig can't be", () => {
  for (const [changes, message] of [
    [{ title: "   " }, /title/i],
    [{ title: "x".repeat(rules.MAX_TITLE + 1) }, /title/i],
    [{ description: "x".repeat(rules.MAX_DESCRIPTION + 1) }, /description/i],
    [{ category: "Moon landings" }, /category/i],
    [{ durationType: "Forever" }, /type/i],
    [{ city: "" }, /city/i],
    [{ state: "Wisconsin" }, /state/i],
    [{ zipCode: "5320" }, /ZIP/],
    [{ pay: { type: "fixed", price: 0 } }, /price/i],
    [{ pay: { type: "fixed", price: NaN } }, /price/i],
    [{ pay: { type: "fixed", price: rules.MAX_PAY + 1 } }, /price/i],
    [{ pay: { type: "range", min: 100, max: 50 } }, /maximum/i],
    [{ pay: { type: "hourly", rate: -1 } }, /rate/i],
    [{ pay: { type: "trade" } }, /pay/i],
    [{ teamSize: 0 }, /people/i],
    [{ teamSize: 1.5 }, /people/i],
    [{ startDate: "2026-12-01" }, /date/i],
    [{ startDate: "2026-02-31" }, /date/i],
  ]) {
    const result = read(changes);
    assert.match(result.error ?? "accepted", message, JSON.stringify(changes).slice(0, 80));
  }
  for (const junk of [null, undefined, "x", {}, { title: 5 }]) assert.ok(rules.readGigEdit(junk, FORM, NOW).error);
});

test("a gig keeps values it already has, even ones that couldn't be picked today", () => {
  const old = rules.editFromRow({ ...ROW, category: "Old category", duration_type: "Ongoing", start_date: "2026-11-01" });
  const result = rules.readGigEdit({ ...old, title: "New title here" }, old, NOW);
  assert.equal(result.error, undefined);
  assert.equal(result.edit.startDate, "2026-11-01");
});

test("whatever a gig was posted with, its title can still be fixed", () => {
  for (const odd of [
    { city: "" }, { state: "" }, { zip_code: "12" }, { price: 90000 }, { price: null, price_min: 50 }, { price: null, price_max: 80 },
    { neighborhood: "n".repeat(140) }, { team_size_needed: 500 },
  ]) {
    const old = rules.editFromRow({ ...ROW, ...odd });
    const result = rules.readGigEdit({ ...old, title: "New title here" }, old, NOW);
    assert.equal(result.error, undefined, JSON.stringify(odd).slice(0, 60));
    assert.equal(rules.refuseEdit(old, result.edit, true), null);
    assert.deepEqual(rules.changedParts(old, result.edit), ["title"]);
  }
  const halfRange = rules.editColumns(rules.editFromRow({ ...ROW, price: null, price_min: 50 }));
  assert.deepEqual([halfRange.price_min, halfRange.price_max], [50, null]);
});

// ── What can change once people have applied ───────────────────────────

test("nobody has applied: everything can change", () => {
  const next = read({ category: "Events", city: "Madison", pay: { type: "hourly", rate: 5 } }).edit;
  assert.equal(rules.refuseEdit(FORM, next, false), null);
});

test("someone has applied: category, place and pay type stay, and pay only goes up", () => {
  const refused = (changes, from = FORM) =>
    rules.refuseEdit(from, rules.readGigEdit({ ...from, ...changes }, from, NOW).edit, true);
  assert.match(refused({ category: "Events" }), /category/);
  for (const place of [{ city: "Madison" }, { state: "IL" }, { zipCode: "53703" }, { neighborhood: "Third Ward" }, { isRemote: true }]) {
    assert.match(refused(place), /place/, JSON.stringify(place));
  }
  assert.match(refused({ pay: { type: "hourly", rate: 500 } }), /pay/);
  assert.match(refused({ pay: { type: "fixed", price: 74.99 } }), /up/);
  assert.equal(refused({ pay: { type: "fixed", price: 75 } }), null);
  assert.equal(refused({ pay: { type: "fixed", price: 90 } }), null);

  const range = { ...FORM, pay: { type: "range", min: 50, max: 150 } };
  assert.match(refused({ pay: { type: "range", min: 40, max: 200 } }, range), /up/);
  assert.match(refused({ pay: { type: "range", min: 60, max: 140 } }, range), /up/);
  assert.equal(refused({ pay: { type: "range", min: 60, max: 150 } }, range), null);
  const hourly = { ...FORM, pay: { type: "hourly", rate: 25 } };
  assert.match(refused({ pay: { type: "hourly", rate: 24 } }, hourly), /up/);

  assert.equal(refused({ title: "Mow and rake", description: "And bag it", startDate: "2027-01-10", teamSize: 2, isUrgent: true, durationType: "Project" }), null);
});

test("what changed is named in plain words", () => {
  const next = read({ title: "Mow and rake", pay: { type: "fixed", price: 90 }, startDate: "2027-01-10" }).edit;
  assert.deepEqual(rules.changedParts(FORM, next), ["title", "pay", "start date"]);
  assert.equal(rules.listInWords(["title", "pay", "start date"]), "title, pay and start date");
  assert.equal(rules.listInWords(["pay"]), "pay");
});

// ── Saving ─────────────────────────────────────────────────────────────

/** A stand-in Supabase. `answer(table, op)` gives each query's result. */
function fakeDb({ user = { id: "u1" }, row = ROW, applicants = [], hire = null, saved = [{ id: JOB_ID }], errors = {} } = {}) {
  const calls = [];
  const from = (table) => {
    const steps = [];
    const chain = new Proxy({}, {
      get(_, name) {
        if (name === "then") {
          const op = steps.some(([step]) => step === "update") ? "update" : "select";
          calls.push({ table, op, steps });
          const data = table === "nexgigs_hired_jobs" ? hire
            : table === "nexgigs_applications" ? (typeof applicants === "function" ? applicants() : applicants)
            : op === "update" ? saved
            // Rows only come back when every filter matches, as in the real database.
            : row && steps.every(([step, column, value]) => step !== "eq" || row[column] === value) ? row : null;
          const error = errors[`${table}.${op}`] ?? null;
          return (ok, bad) => Promise.resolve({ data: error ? null : data, error }).then(ok, bad);
        }
        return (...args) => { steps.push([name, ...args]); return chain; };
      },
    });
    return chain;
  };
  return {
    calls, from,
    auth: { getUser: async () => ({ data: { user } }) },
    rpc: async (name) => ({
      data: name === "nexgigs_my_jobs_private" ? [{ id: JOB_ID, zip_code: ROW.zip_code }] : null,
      error: errors[name] ?? null,
    }),
  };
}

async function save(changes, options = {}) {
  const db = fakeDb(options);
  const log = { notices: [], audits: [], geocoded: [], moderated: 0 };
  const { saveGigEdit } = load("src/lib/actions/gig-edit.ts", {
    "@/lib/supabase/server": { createClient: () => db },
    "@/lib/request-limits": { withinLimits: async () => options.allowed ?? true },
    "@/lib/geocode": { geocodeAddress: async (q) => { log.geocoded.push(q); return options.geo ?? null; } },
    "@/lib/ai": { aiModerateContent: async () => { log.moderated += 1; if (options.aiDown) throw new Error("AI down"); return { safe: true, issues: [] }; } },
    "@/lib/discord": { notifyDiscord: async () => {} },
    "@/lib/audit": { logAuditEvent: async (...args) => { log.audits.push(args); } },
    "@/lib/notifications": { sendNotification: async (n) => { if (options.noticesDown) throw new Error("down"); log.notices.push(n); } },
  });
  const original = console.error;
  console.error = () => {};
  try {
    const result = await saveGigEdit(options.jobId ?? JOB_ID, { ...rules.editFromRow(options.row ?? ROW), ...changes });
    const update = db.calls.find((call) => call.table === "nexgigs_jobs" && call.op === "update");
    return { result, log, update, written: update?.steps.find(([name]) => name === "update")?.[1] };
  } finally { console.error = original; }
}

test("the poster can edit an open gig, and only the gig's own columns are written", async () => {
  const { result, written, update, log } = await save({ title: "  Mow and rake the lawn ", pay: { type: "hourly", rate: 25 }, status: "completed", poster_id: "u2" });
  assert.equal(result.ok, true);
  assert.equal(written.title, "Mow and rake the lawn");
  assert.deepEqual([written.price, written.price_min, written.price_max, written.hourly_rate], [null, null, null, 25]);
  for (const column of ["status", "poster_id", "id", "applications_count", "requires_license", "latitude"]) {
    assert.ok(!(column in written), column);
  }
  // Only while it is still open and still theirs, even if that changed a moment ago.
  assert.deepEqual(update.steps.filter(([name]) => name === "eq").map(([, ...rest]) => rest),
    [["id", JOB_ID], ["poster_id", "u1"], ["status", "open"]]);
  assert.equal(log.audits[0][1], "job.updated");
  assert.equal(log.moderated, 1);
});

test("nobody else can edit it, and a gig that isn't open can't be edited", async () => {
  for (const options of [
    { user: null }, { user: { id: "u2" } }, { row: null }, { jobId: "not-an-id" }, { allowed: false },
    { row: { ...ROW, status: "hired" } }, { row: { ...ROW, status: "cancelled" } }, { row: { ...ROW, status: "completed" } },
    { hire: { id: "h1" } },
  ]) {
    const { result, update } = await save({ title: "Mow and rake the lawn" }, { ...options, row: options.row === null ? null : options.row });
    assert.equal(result.ok, false, JSON.stringify(options));
    assert.equal(update, undefined);
  }
});

test("if the checks can't be read, nothing is saved", async () => {
  for (const key of ["nexgigs_jobs.select", "nexgigs_hired_jobs.select", "nexgigs_applications.select", "nexgigs_my_jobs_private"]) {
    const { result, update } = await save({ title: "Mow and rake the lawn" }, { errors: { [key]: { code: "500" } } });
    assert.equal(result.ok, false, key);
    assert.equal(update, undefined, key);
  }
});

test("a gig hired between the check and the save isn't changed, and the poster is told", async () => {
  const { result, log } = await save({ title: "Mow and rake the lawn" }, { saved: [], applicants: [{ gigger_id: "g1" }] });
  assert.equal(result.ok, false);
  assert.equal(log.notices.length, 0);
});

test("applicants are told what changed, once each, and pay can't be cut under them", async () => {
  const applicants = [{ gigger_id: "g1" }, { gigger_id: "g2" }, { gigger_id: null }];
  const { result, log } = await save({ pay: { type: "fixed", price: 90 }, teamSize: 2 }, { applicants });
  assert.equal(result.ok, true);
  assert.equal(result.told, 2);
  assert.deepEqual(log.notices.map((n) => n.userId), ["g1", "g2"]);
  assert.match(log.notices[0].body, /Mow the lawn.*pay and people needed/);
  assert.equal(log.notices[0].link, `/jobs/${JOB_ID}`);

  const cut = await save({ pay: { type: "fixed", price: 50 } }, { applicants });
  assert.equal(cut.result.ok, false);
  assert.equal(cut.update, undefined);
});

test("someone who applies while it's being saved is told too", async () => {
  let reads = 0;
  const { log } = await save({ pay: { type: "fixed", price: 90 } }, { applicants: () => (reads++ === 0 ? [] : [{ gigger_id: "g9" }]) });
  assert.deepEqual(log.notices.map((n) => n.userId), ["g9"]);
});

test("saving with no changes writes nothing and tells nobody", async () => {
  const { result, update, log } = await save({}, { applicants: [{ gigger_id: "g1" }] });
  assert.equal(result.ok, true);
  assert.equal(update, undefined);
  assert.equal(log.notices.length + log.moderated, 0);
});

test("a new place gets new map coordinates; the old ones never stay behind", async () => {
  const moved = await save({ city: "Madison", zipCode: "53703" }, { geo: { latitude: 43, longitude: -89, neighborhood: "Capitol" } });
  assert.deepEqual([moved.written.latitude, moved.written.longitude, moved.written.neighborhood], [43, -89, "Capitol"]);
  const lookupFailed = await save({ city: "Madison", zipCode: "53703" });
  assert.deepEqual([lookupFailed.written.latitude, lookupFailed.written.longitude, lookupFailed.written.neighborhood], [null, null, null]);
  const typed = await save({ city: "Madison", neighborhood: "Willy Street" }, { geo: { latitude: 43, longitude: -89, neighborhood: "Capitol" } });
  assert.equal(typed.written.neighborhood, "Willy Street");
  const stayed = await save({ title: "Mow and rake the lawn" });
  assert.equal(stayed.log.geocoded.length, 0);
});

test("blocked words are refused, and a failed notice or AI check doesn't lose the edit", async () => {
  const blocked = await save({ description: "Send a wire transfer first" });
  assert.equal(blocked.result.ok, false);
  assert.equal(blocked.update, undefined);
  const { result } = await save({ title: "Mow and rake the lawn" }, { applicants: [{ gigger_id: "g1" }], noticesDown: true, aiDown: true });
  assert.equal(result.ok, true);
  assert.equal(result.told, 0);
});

// ── Pages ──────────────────────────────────────────────────────────────

test("the edit page needs an account, and only the poster of an open gig gets the link", () => {
  const { isProtectedPath } = load("src/lib/route-access.ts");
  assert.equal(isProtectedPath("/jobs/123/edit"), true);
  assert.equal(isProtectedPath("/jobs/123/editor"), false);
  const page = source("src/app/(app)/jobs/[id]/page.tsx");
  assert.match(page, /job\.status === "open" && \(\s*<ButtonLink href=\{`\/jobs\/\$\{id\}\/edit`\}/);
});

const postForm = load("src/app/(app)/jobs/post/form.ts", { "@/components/ui/price": { formatDollars: (n) => `$${n}` } });
const values = load("src/app/(app)/jobs/[id]/edit/form-values.ts", { "../../post/form": postForm });

test("the form sends back exactly the gig it was given", () => {
  for (const pay of [{}, { price: null }, { price: null, hourly_rate: 25.5 }, { price: null, price_min: 50, price_max: 150 }, { price: null, price_min: 50 }]) {
    const gig = rules.editFromRow({ ...ROW, ...pay, start_date: "2027-01-10", team_size_needed: 3 });
    assert.deepEqual(values.toEdit(values.toForm(gig)), gig);
  }
  // A cleared amount is refused, not saved as nothing.
  const cleared = values.toEdit({ ...values.toForm(FORM), price: "" });
  assert.match(rules.readGigEdit(cleared, FORM, NOW).error, /price/);
});

test("the old ZIP code doesn't follow a gig to a new city", () => {
  const apply = (form, updates) => values.applyUpdate(FORM, form, updates);
  const moved = apply(values.toForm(FORM), { city: "Madison" });
  assert.equal(moved.zipCode, "");
  assert.equal(apply(moved, { zipCode: "53703" }).zipCode, "53703");
  assert.equal(apply(moved, { city: "Milwaukee" }).zipCode, "53202");
  assert.equal(apply({ ...moved, zipCode: "53703" }, { city: "Madison WI" }).zipCode, "53703");
  assert.equal(apply(values.toForm(FORM), { title: "x" }).zipCode, "53202");
});

test("only the button saves: Enter in a box, or closing the AI tips, doesn't", () => {
  assert.match(source("src/app/(app)/jobs/[id]/edit/edit-form.tsx"), /onKeyDown=\{keepEnterFromSaving\}/);
  const buttons = source("src/components/ui/ai-assist.tsx").match(/<(?:button|Button)\b[\s\S]*?>/g);
  for (const button of buttons) assert.match(button, /type="button"/);
});

test("posting saves only the kind of pay that was picked", () => {
  const typed = { ...postForm.INITIAL_FORM, price: "75", priceMin: "50", priceMax: "150", hourlyRate: "25" };
  const saved = (pricingType) => JSON.parse(JSON.stringify(postForm.chosenPay({ ...typed, pricingType })));
  assert.deepEqual(saved("fixed"), { price: 75 });
  assert.deepEqual(saved("range"), { priceMin: 50, priceMax: 150 });
  assert.deepEqual(saved("hourly"), { hourlyRate: 25 });
  assert.deepEqual(saved("open"), {});
});
