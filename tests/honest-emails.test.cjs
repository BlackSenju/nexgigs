// Marketing emails can be stopped, carry a postal address, and make no
// made-up claims; AI tools say so when they fail instead of inventing an
// answer (review findings H5 and H6, Dec 30, 2026).
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { dirname, resolve } = require("node:path");
const { before, test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const root = (path) => resolve(__dirname, "..", path);
const source = (path) => readFileSync(root(path), "utf8").replace(/\r\n/g, "\n");

function load(relativePath, overrides = {}) {
  const { outputText } = ts.transpileModule(source(relativePath), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  const localRequire = (name) => {
    if (overrides[name]) return overrides[name];
    if (name === "server-only") return {};
    if (name.startsWith("@/")) return load(`src/${name.slice(2)}.ts`, overrides);
    if (name.startsWith("./")) return load(`${dirname(relativePath)}/${name.slice(2)}.ts`, overrides);
    return require(name);
  };
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

async function quietly(fn) {
  const saved = { error: console.error, warn: console.warn };
  const lines = [];
  console.error = (...parts) => { lines.push(parts.join(" ")); };
  console.warn = (...parts) => { lines.push(parts.join(" ")); };
  try { return { result: await fn(), lines }; } finally { Object.assign(console, saved); }
}

const ADA = "a0000000-0000-4000-8000-000000000001";
const BEN = "b0000000-0000-4000-8000-000000000002";
const PO_BOX = "PO Box 1, Testville, WI 00000";

// ── The database ─────────────────────────────────────────────────────────

let db;
before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    grant usage on schema public to anon, authenticated, service_role;
    create schema auth; create table auth.users (id uuid primary key);
    insert into auth.users values ('${ADA}'), ('${BEN}');
  `);
  const migration = source("supabase/migrations/20261231030000_marketing_email_opt_out.sql");
  await db.exec(migration);
  await db.exec(migration);
});

/** The few calls marketing-email.ts makes, run on the real table as the server's role. */
function adminClient({ failOn } = {}) {
  const run = async (step, sql, params) => {
    if (failOn === step) return { data: null, error: { code: "XX000", message: "down" } };
    await db.exec("set role service_role");
    try { return { data: (await db.query(sql, params)).rows, error: null }; } finally { await db.exec("reset role"); }
  };
  const T = "public.nexgigs_email_preferences";
  return { from: () => ({
    upsert: async (rows) => {
      for (const { user_id } of rows) {
        const saved = await run("upsert", `insert into ${T} (user_id) values ($1) on conflict (user_id) do nothing`, [user_id]);
        if (saved.error) return saved;
      }
      return { data: null, error: null };
    },
    select: () => ({ in: (_c, ids) => ({ is: () =>
      run("select", `select user_id, unsubscribe_token from ${T} where user_id = any($1) and marketing_opted_out_at is null`, [ids]) }) }),
    update: (row) => ({ eq: (_c, token) => ({ select: () => ({ maybeSingle: async () => {
      const { data, error } = await run("update", `update ${T} set marketing_opted_out_at = $1 where unsubscribe_token = $2 returning user_id`, [row.marketing_opted_out_at, token]);
      return { data: data?.[0] ?? null, error };
    } }) }) }),
  }) };
}

const marketing = load("src/lib/marketing-email.ts", { "@/lib/supabase/admin": {} });
const tokenIn = (links) => new URL(links.page).searchParams.get("t");

test("nobody but the server can read or change who unsubscribed", async () => {
  for (const role of ["anon", "authenticated"]) {
    for (const sql of ["select * from", "delete from"]) {
      await db.exec(`set role ${role}`);
      await assert.rejects(db.query(`${sql} public.nexgigs_email_preferences`), /permission denied/, `${role} ${sql}`);
      await db.exec("reset role");
    }
  }
});

test("each member gets their own lasting link, and one press stops their emails only", async () => {
  const admin = adminClient();
  const first = await marketing.marketingRecipients(admin, [ADA, BEN]);
  assert.deepEqual([...first.keys()].sort(), [ADA, BEN]);
  assert.notEqual(tokenIn(first.get(ADA)), tokenIn(first.get(BEN)));

  const token = tokenIn(first.get(ADA));
  assert.equal(await marketing.optOutByToken(admin, token), "done");
  assert.equal(await marketing.optOutByToken(admin, token), "done", "pressing twice is fine");
  const after = await marketing.marketingRecipients(admin, [ADA, BEN]);
  assert.deepEqual([...after.keys()], [BEN]);
  assert.equal(tokenIn(after.get(BEN)), tokenIn(first.get(BEN)), "old emails keep working");
});

test("a wrong or malformed token changes nothing", async () => {
  const admin = adminClient();
  for (const bad of [undefined, "", "x", "1 or 1=1", ["a"], "f0000000-0000-4000-8000-00000000dead"]) {
    assert.equal(await marketing.optOutByToken(admin, bad), "bad_link", String(bad));
  }
});

test("if the opt-out list can't be read, nobody is emailed", async () => {
  for (const failOn of ["upsert", "select"]) {
    await assert.rejects(marketing.marketingRecipients(adminClient({ failOn }), [ADA]), (e) => e.code === "XX000", failOn);
  }
});

// ── The mail app's own Unsubscribe button ────────────────────────────────

function unsubscribeRoute(optOutByToken) {
  return load("src/app/api/email/unsubscribe/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => ({ status: init?.status ?? 200, body }), redirect: (url) => ({ status: 307, url }) } },
    "@/lib/supabase/admin": { createAdminClient: () => ({}) },
    "@/lib/marketing-email": { optOutByToken },
  });
}
const request = (query) => ({ nextUrl: new URL(`https://nexgigs.com/api/email/unsubscribe${query}`) });

test("one click needs no sign-in, and opening the link never unsubscribes by itself", async () => {
  const seen = [];
  const route = unsubscribeRoute(async (_admin, token) => { seen.push(token); return token === "good" ? "done" : "bad_link"; });
  assert.equal((await route.POST(request("?t=good"))).status, 200);
  assert.equal((await route.POST(request("?t=nope"))).status, 400);
  assert.equal((await route.POST(request(""))).status, 400);
  assert.deepEqual(seen, ["good", "nope", null]);

  const opened = route.GET(request("?t=a%26b"));
  assert.equal(new URL(opened.url).pathname, "/unsubscribe");
  assert.equal(new URL(opened.url).searchParams.get("t"), "a&b");
  assert.equal(seen.length, 3);

  const { result } = await quietly(() => unsubscribeRoute(async () => { throw new Error("down"); }).POST(request("?t=good")));
  assert.equal(result.status, 500);
});

test("marketing emails carry the headers mail apps look for, others don't", async () => {
  const sent = [];
  const saved = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = "test";
  try {
    const { sendEmail } = load("src/lib/email.ts", {
      resend: { Resend: class { emails = { send: async (message) => { sent.push(message); return { error: null }; } }; } },
    });
    await sendEmail("a@example.com", "s", "h", { oneClickUnsubscribeUrl: "https://nexgigs.com/api/email/unsubscribe?t=1" });
    await sendEmail("a@example.com", "s", "h");
  } finally {
    if (saved === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = saved;
  }
  assert.deepEqual(sent[0].headers, {
    "List-Unsubscribe": "<https://nexgigs.com/api/email/unsubscribe?t=1>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  });
  assert.equal("headers" in sent[1], false);
});

// ── The two scheduled emails ─────────────────────────────────────────────

const tables = {
  nexgigs_jobs: { data: [{ id: "j1", title: "Rake", category: "lawn", city: "Milwaukee", state: "WI", price: 40, hourly_rate: null,
    latitude: null, longitude: null, created_at: new Date().toISOString() }], count: 1, error: null },
  nexgigs_skills: { data: [{ user_id: ADA, category: "lawn" }, { user_id: BEN, category: "lawn" }], error: null },
  nexgigs_profiles: { data: [ADA, BEN].map((id) => ({ id, first_name: "Ada", city: "Milwaukee", state: "WI", latitude: null, longitude: null })), count: 2, error: null },
};
function query(result) {
  const q = new Proxy({}, { get: (_t, key) => key === "then" ? (ok, no) => Promise.resolve(result).then(ok, no)
    : key === "maybeSingle" ? async () => ({ data: result.data[0], error: null }) : () => q });
  return q;
}

async function runCron(name, { address, wanted, recipientsFail = false }) {
  const sent = [];
  const eightDaysAgo = new Date(Date.now() - 8 * 86_400_000).toISOString();
  const admin = {
    from: (table) => query(tables[table]),
    auth: { admin: {
      getUserById: async (id) => ({ data: { user: { email: `${id[0]}@example.com` } } }),
      listUsers: async () => ({ data: { users: [ADA, BEN].map((id) => ({ id, email: `${id[0]}@example.com`, last_sign_in_at: eightDaysAgo })) }, error: null }),
    } },
  };
  const templates = load("src/lib/emails/templates.ts");
  const saved = { secret: process.env.CRON_SECRET, address: process.env.EMAIL_POSTAL_ADDRESS };
  process.env.CRON_SECRET = "test-secret";
  if (address) process.env.EMAIL_POSTAL_ADDRESS = address; else delete process.env.EMAIL_POSTAL_ADDRESS;
  try {
    const { GET } = load(`src/app/api/cron/${name}/route.ts`, {
      "next/server": { NextResponse: { json: (body, init) => ({ status: init?.status ?? 200, body }) } },
      "@/lib/supabase/admin": { createAdminClient: () => admin },
      "@/lib/email": { ...templates, sendEmail: async (...args) => { sent.push(args); return { success: true }; } },
      "@/lib/marketing-email": { ...marketing, marketingRecipients: async (_admin, ids) => {
        if (recipientsFail) throw new Error("list unavailable");
        return new Map(ids.filter((id) => wanted.includes(id)).map((id) => [id, marketing.unsubscribeLinks(id)]));
      } },
    });
    const { result, lines } = await quietly(() => GET({ headers: { get: () => "Bearer test-secret" } }));
    return { ...result, sent, lines };
  } finally {
    for (const [key, value] of [["CRON_SECRET", saved.secret], ["EMAIL_POSTAL_ADDRESS", saved.address]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

for (const name of ["job-matches", "reengagement"]) {
  test(`${name}: skips members who unsubscribed, and the rest get a working link and the address`, async () => {
    const run = await runCron(name, { address: PO_BOX, wanted: [BEN] });
    assert.equal(run.status, 200);
    assert.deepEqual([run.sent.length, run.body.emailsSent, run.body.skippedOptedOut], [1, 1, 1]);
    const [to, , html, options] = run.sent[0];
    assert.equal(to, "b@example.com");
    const links = marketing.unsubscribeLinks(BEN);
    assert.ok(html.split(links.page).length >= 3, "in the text and the footer");
    assert.ok(html.includes(PO_BOX));
    assert.equal(options.oneClickUnsubscribeUrl, links.oneClick);
  });

  test(`${name}: sends nothing without a postal address, or when the opt-out list is unavailable`, async () => {
    const noAddress = await runCron(name, { address: "  ", wanted: [ADA, BEN] });
    assert.equal(noAddress.sent.length, 0);
    assert.match(noAddress.lines.join("\n"), /EMAIL_POSTAL_ADDRESS/);
    const noList = await runCron(name, { address: PO_BOX, wanted: [ADA, BEN], recipientsFail: true });
    assert.deepEqual([noList.status, noList.sent.length], [500, 0]);
  });
}

// ── What the emails say ──────────────────────────────────────────────────

const t = load("src/lib/emails/templates.ts");
const links = { unsubscribeUrl: "https://nexgigs.com/unsubscribe?t=1", postalAddress: PO_BOX };
const job = { id: "j", title: "Rake", category: "lawn", city: "Milwaukee", price: 40 };
const personal = {
  welcome: t.welcomeEmail("Ada"),
  application: t.newApplicationEmail({ posterFirstName: "Ada", giggerFirstName: "Gil", giggerLastInitial: "B", jobTitle: "Rake", bidAmount: 40, jobId: "j" }),
  message: t.newMessageEmail({ recipientFirstName: "Ada", senderFirstName: "Gil", senderLastInitial: "B", messagePreview: "Hi", conversationId: "c" }),
  posted: t.jobPostedEmail({ posterFirstName: "Ada", jobTitle: "Rake", jobCategory: "lawn", jobId: "j", price: 40 }),
  hired: t.hiredEmail({ giggerFirstName: "Gil", jobTitle: "Rake", jobId: "j", posterFirstName: "Ada", agreedPrice: 40 }),
};
const promotional = {
  matches: t.jobMatchesDigestEmail({ firstName: "Ada", matches: [job], ...links }),
  missed: t.reengagementEmail({ firstName: "Ada", newJobsCount: 1, newGiggersCount: 2, highlightedJobs: [job], ...links }),
};

test("no email claims a statistic, a paid boost or a Discord ping", () => {
  const madeUp = /\b\d+x\b|top posters|get hired more|seen more|boost|\$2\.99|discord|within (an|\d+) hours?|60 seconds|single tap|escrow/i;
  for (const [name, email] of Object.entries({ ...personal, ...promotional })) {
    const words = `${email.subject} ${email.preheader ?? ""} ${email.html.replace(/<[^>]+>/g, " ")}`;
    assert.doesNotMatch(words, madeUp, name);
  }
});

test("only emails you can stop show Unsubscribe, and no link points at a setting that isn't there", () => {
  for (const [name, { html }] of Object.entries(personal)) assert.doesNotMatch(html, /unsubscribe/i, name);
  for (const { html } of Object.values(promotional)) assert.match(html, /unsubscribe\?t=1/);
  for (const file of ["base", "templates"]) assert.doesNotMatch(source(`src/lib/emails/${file}.ts`), /settings\?tab/);
  assert.match(source("src/app/(app)/settings/page.tsx"), /<EmailPreferences \/>/);
});

// ── AI tools that fail ───────────────────────────────────────────────────

function ai(answer) {
  class Fake { messages = { create: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: answer }] }) }; }
  const { outputText } = ts.transpileModule(source("src/lib/ai.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports", "process"])(() => ({ default: Fake }), exports, { env: { ANTHROPIC_API_KEY: "test" } });
  return exports;
}
const PERSON = { name: "Ada", skills: ["Mowing"], experience: "10 years", city: "Milwaukee", isGigger: true, isPoster: false };

test("an AI answer that can't be used is a failure, never a made-up price, reply or bio", async () => {
  await quietly(async () => {
    for (const answer of ["not json", "{}", "[]", '{"suggestions":[]}', '{"suggestedPrice":"50"}', '{"bio":"Hi"}']) {
      await assert.rejects(ai(answer).suggestPricing({ title: "Lawn", description: "", category: "lawn", listingType: "service" }), Error, answer);
      await assert.rejects(ai(answer).suggestReply({ conversationContext: "Me: hi", userRole: "gigger" }), Error, answer);
      await assert.rejects(ai(answer).buildProfile(PERSON), Error, answer);
    }
  });
});

test("good AI answers still come through, minus anything unusable in a list", async () => {
  const price = { suggestedPrice: 50, priceRange: { low: 30, high: 80 }, reasoning: "r", tips: ["a", 5, ""] };
  assert.deepEqual(await ai(JSON.stringify(price)).suggestPricing({ title: "Lawn", description: "", category: "lawn", listingType: "service" }), { ...price, tips: ["a"] });
  assert.deepEqual(await ai('{"suggestions":["Yes",null,"Tomorrow works"]}').suggestReply({ conversationContext: "x", userRole: "gigger" }), { suggestions: ["Yes", "Tomorrow works"] });
  assert.deepEqual(await ai('{"bio":"b","serviceDescription":"s","suggestedHourlyRate":40}').buildProfile(PERSON),
    { bio: "b", serviceDescription: "s", suggestedHourlyRate: 40, suggestedCategories: [], profileTips: [] });
});

test("a failed reply request says so, and the messages page shows it", () => {
  const route = source("src/app/api/ai/suggest/route.ts");
  assert.doesNotMatch(route, /happy to discuss this further/);
  assert.match(route, /Reply ideas aren't available right now\. This one wasn't counted/);
  assert.match(source("src/app/(app)/messages/page.tsx"), /setNotice\(typeof data\.error === "string"/);
});

// ── Review follow-ups ────────────────────────────────────────────────────

test("the Settings switch and the unsubscribe button really save the choice", async () => {
  const T = "public.nexgigs_email_preferences";
  const row = async (id) => (await db.query(`select * from ${T} where user_id = $1`, [id])).rows[0];
  await db.query(`delete from ${T}`);
  let failing = false;
  let signedIn = { id: ADA };
  const down = { data: null, error: { code: "XX000", message: "down" } };
  const table = {
    ...adminClient().from(),
    select: () => ({ eq: (_c, id) => ({ maybeSingle: async () => (failing ? down : { data: await row(id) ?? null, error: null }) }) }),
    upsert: async (value) => {
      if (failing) return down;
      await db.query(`insert into ${T} (user_id, marketing_opted_out_at) values ($1, $2)
        on conflict (user_id) do update set marketing_opted_out_at = excluded.marketing_opted_out_at`, [value.user_id, value.marketing_opted_out_at]);
      return { data: null, error: null };
    },
  };
  const actions = load("src/lib/actions/email-preferences.ts", {
    "@/lib/supabase/admin": { createAdminClient: () => ({ from: () => table }) },
    "@/lib/supabase/server": { createClient: () => ({ auth: { getUser: async () => ({ data: { user: signedIn } }) } }) },
  });

  assert.deepEqual(await actions.getMarketingEmails(), { ok: true, on: true }, "on until turned off");
  assert.deepEqual(await actions.setMarketingEmails(false), { ok: true, on: false });
  assert.ok((await row(ADA)).marketing_opted_out_at);
  assert.equal(await row(BEN), undefined, "nobody else changes");
  assert.deepEqual(await actions.getMarketingEmails(), { ok: true, on: false });
  assert.deepEqual(await actions.setMarketingEmails(true), { ok: true, on: true });
  assert.equal((await row(ADA)).marketing_opted_out_at, null);

  assert.deepEqual(await actions.stopMarketingEmails((await row(ADA)).unsubscribe_token), { ok: true });
  assert.ok((await row(ADA)).marketing_opted_out_at);
  assert.equal((await actions.stopMarketingEmails("not-a-code")).ok, false);

  failing = true;
  const { result } = await quietly(async () => [await actions.getMarketingEmails(), await actions.setMarketingEmails(true)]);
  assert.deepEqual(result.map((r) => r.ok), [false, false], "a failure is never shown as saved");
  signedIn = null;
  assert.equal((await actions.setMarketingEmails(false)).ok, false);
});

test("the Settings switch never shows off before the choice is known", () => {
  const settings = source("src/components/settings/email-preferences.tsx");
  assert.match(settings, /on === null \?/);
  assert.doesNotMatch(settings, /on \?\? false/);
});

test("the private code in an unsubscribe link never reaches visit counts", () => {
  const { analyticsUrl } = load("src/lib/analytics-url.ts");
  assert.equal(analyticsUrl("https://nexgigs.com/unsubscribe?t=secret"), "https://nexgigs.com/unsubscribe");
  assert.equal(analyticsUrl("https://nexgigs.com/signup?src=flyer"), "https://nexgigs.com/signup?src=flyer");
  assert.doesNotMatch(source("src/app/layout.tsx"), /@vercel\/analytics/);
  assert.match(source("src/components/site-analytics.tsx"), /beforeSend=\{\(event\) => \(\{ \.\.\.event, url: analyticsUrl\(event\.url\) \}\)\}/);
});

test("asking for reply ideas again clears the last error", () => {
  const ask = source("src/app/(app)/messages/page.tsx").split("const handleAiSuggest")[1].split("await fetch(")[0];
  assert.match(ask, /setNotice\(null\)/);
});
