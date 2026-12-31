// Alerts that reach someone (review findings H1 to H4, Dec 30, 2026):
// support tickets alert NexGigs and show in admin, a dead Discord webhook
// never breaks an action, the new-message email is waited for, and the
// new-applicant email opens the applicants page.
const assert = require("node:assert/strict");
const { existsSync, readFileSync } = require("node:fs");
const { dirname, resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const root = (path) => resolve(__dirname, "..", path);
const source = (path) => readFileSync(root(path), "utf8");

function load(relativePath, overrides = {}) {
  const { outputText } = ts.transpileModule(source(relativePath), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  const localRequire = (name) => overrides[name]
    ?? (name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`, overrides)
      : name.startsWith("./") ? load(`${dirname(relativePath)}/${name.slice(2)}.ts`, overrides) : require(name));
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

const ME = "b0000000-0000-4000-8000-000000000001";
const THEM = "c0000000-0000-4000-8000-000000000002";
const CONVERSATION = "d0000000-0000-4000-8000-000000000003";

/** A stand-in for a Supabase query: every filter returns itself, and it resolves to `result`. */
function query(result) {
  const q = new Proxy({}, {
    get: (_t, key) => key === "then" ? (ok, no) => Promise.resolve(result).then(ok, no) : () => q,
  });
  return q;
}

async function quietly(fn) {
  const saved = { error: console.error, info: console.info };
  const lines = [];
  console.error = (...parts) => { lines.push(parts.join(" ")); };
  console.info = () => {};
  try { return { result: await fn(), lines }; } finally { Object.assign(console, saved); }
}

// ── Support tickets (H1) ─────────────────────────────────────────────────

function support({ tickets = [], ticketsError = null, profiles = [], isAdmin = true, allowed = true, alert, insertError = null } = {}) {
  const calls = { alerts: [], inserted: [], selected: [] };
  const session = {
    auth: { getUser: async () => ({ data: { user: { id: ME, email: "me@example.com" } } }) },
    from: (table) => table === "nexgigs_support_tickets"
      ? { insert: (row) => { calls.inserted.push(row); return query({ data: insertError ? null : { id: "t1", ...row }, error: insertError }); } }
      : query({ data: table === "nexgigs_profiles" ? { is_admin: isAdmin } : null, error: null }),
  };
  const admin = { from: (table) => ({ select: (columns) => {
    calls.selected.push([table, columns]);
    return query(table === "nexgigs_support_tickets"
      ? { data: ticketsError ? null : tickets, error: ticketsError } : { data: profiles, error: null });
  } }) };
  const mod = load("src/lib/actions/support.ts", {
    "@/lib/supabase/server": { createClient: () => session },
    "@/lib/supabase/admin": { createAdminClient: () => admin },
    "@/lib/notifications": { sendNotification: async () => {} },
    "@/lib/request-limits": { withinLimit: async () => allowed },
    "@/lib/admin-notify": { notifyAdmin: async (n) => {
      calls.alerts.push(n);
      return alert ?? { discord: { sent: true }, email: { sent: true } };
    } },
  });
  return { ...mod, calls };
}

const TICKET = { subject: "Refund", description: "I paid twice", category: "payment" };

test("a new support ticket alerts NexGigs once, with what was asked", async () => {
  const s = support();
  const result = await s.createTicket(TICKET);
  assert.equal(result.ticket.id, "t1");
  assert.equal(s.calls.alerts.length, 1);
  assert.equal(s.calls.alerts[0].eventType, "support_ticket");
  assert.match(JSON.stringify(s.calls.alerts[0]), /I paid twice/);
});

test("a failed alert is logged and the ticket is still saved", async () => {
  const s = support({ alert: { discord: { sent: false, error: "401" }, email: { sent: false, error: "no key" } } });
  const { result, lines } = await quietly(() => s.createTicket(TICKET));
  assert.equal(result.ticket.id, "t1");
  assert.equal(lines.filter((l) => /support\.alert/.test(l)).length, 2);
});

test("a ticket that wasn't saved, or one too many, alerts nobody", async () => {
  const broken = support({ insertError: { code: "XX000", message: "down" } });
  const { result } = await quietly(() => broken.createTicket(TICKET));
  assert.ok(result.error);
  assert.equal(broken.calls.alerts.length, 0);

  const tooMany = support({ allowed: false });
  assert.match((await tooMany.createTicket(TICKET)).error, /wait/i);
  assert.equal(tooMany.calls.inserted.length, 0);
});

test("a category that isn't on the list is refused, since it goes to Discord", async () => {
  const s = support();
  assert.ok((await s.createTicket({ ...TICKET, category: "see https://spam.example" })).error);
  assert.deepEqual([s.calls.inserted.length, s.calls.alerts.length], [0, 0]);
});

test("admin sees every ticket with its member, even one whose profile is gone", async () => {
  const s = support({
    tickets: [{ id: "t1", user_id: ME }, { id: "t2", user_id: THEM }],
    profiles: [{ id: ME, first_name: "Ada", last_initial: "L" }],
  });
  const { tickets, error } = await s.getAllTickets();
  assert.equal(error, undefined);
  assert.deepEqual(tickets.map((t) => [t.id, t.user?.first_name ?? null]), [["t1", "Ada"], ["t2", null]]);
  // The live database has no link from tickets to profiles, so asking for both at once fails there.
  assert.doesNotMatch(s.calls.selected.find(([table]) => table === "nexgigs_support_tickets")[1], /nexgigs_profiles|\(/);
});

test("tickets that can't be loaded say so instead of showing an empty list", async () => {
  const s = support({ ticketsError: { code: "PGRST200", message: "no relationship" } });
  const { result } = await quietly(() => s.getAllTickets());
  assert.ok(result.error);
  assert.deepEqual((await support({ isAdmin: false, tickets: [{ id: "t1" }] }).getAllTickets()).tickets, []);
});

test("the ticket's words stay out of Discord", async () => {
  const posted = [];
  const { notifyAdmin } = load("src/lib/admin-notify.ts", {
    "@/lib/email": { sendEmail: async () => ({ success: true }) },
    "@/lib/discord": { postToDiscord: async (event, data) => { posted.push([event, data]); } },
  });
  await quietly(() => notifyAdmin({ eventType: "support_ticket", title: "New support ticket",
    metadata: { Priority: "high", Category: "billing", Subject: "Refund", Message: "I paid twice", From: "me@example.com" } }));
  assert.equal(posted[0][0], "support_ticket");
  assert.doesNotMatch(JSON.stringify(posted), /paid twice|Refund|example\.com/);
});

// ── Discord (H2) ─────────────────────────────────────────────────────────

const HOOK = "https://discord.example/api/webhooks/1/very-secret-token";
const HOOK_NAMES = ["URL", "SIGNUPS", "JOBS", "PAYMENTS", "SECURITY"].map((n) => `DISCORD_WEBHOOK_${n}`);

async function withDiscord(env, fetchFake, fn) {
  const saved = Object.fromEntries([...HOOK_NAMES, "ADMIN_ALERTS"].map((k) => [k, process.env[k]]));
  const realFetch = globalThis.fetch;
  for (const k of Object.keys(saved)) delete process.env[k];
  Object.assign(process.env, env);
  globalThis.fetch = fetchFake;
  try { return await quietly(() => fn(load("src/lib/discord.ts"))); } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

test("a dead Discord webhook never throws, and the log names the setting to replace", async () => {
  const dead = async () => ({ ok: false, status: 401, text: async () => '{"message":"Invalid Webhook Token"}' });
  const { lines } = await withDiscord({ DISCORD_WEBHOOK_JOBS: HOOK }, dead,
    (d) => d.notifyDiscord("job_posted", { title: "Rake", category: "lawn", price: "40", city: "Milwaukee", state: "WI", poster: "A L." }));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /job_posted/);
  assert.match(lines[0], /DISCORD_WEBHOOK_JOBS/);
  assert.match(lines[0], /new webhook/i);
  assert.doesNotMatch(lines[0], /very-secret-token/);
});

test("no webhook, or Discord unreachable, is logged without the address", async () => {
  const none = await withDiscord({}, async () => assert.fail("nothing to post to"),
    (d) => d.notifyDiscord("security_alert", { message: "x" }));
  assert.match(none.lines[0], /DISCORD_WEBHOOK_SECURITY/);

  const down = await withDiscord({ DISCORD_WEBHOOK_URL: HOOK }, async (url) => { throw new TypeError(`Failed to fetch ${url}`); },
    (d) => d.notifyDiscord("security_alert", { message: "x" }));
  assert.match(down.lines[0], /security_alert/);
  assert.doesNotMatch(down.lines[0], /very-secret-token/);
});

test("a Discord that never answers is given up on", async () => {
  let signal;
  await withDiscord({ DISCORD_WEBHOOK_URL: HOOK }, async (_url, init) => { signal = init.signal; return { ok: true }; },
    (d) => d.notifyDiscord("security_alert", { message: "x" }));
  assert.ok(signal instanceof AbortSignal);
});

test("an email service that never answers can't hold a member up", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const saved = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = "test";
  try {
    const { sendEmail } = load("src/lib/email.ts", {
      resend: { Resend: class { emails = { send: () => new Promise(() => {}) }; } },
    });
    const { result } = await quietly(async () => {
      const sending = sendEmail("them@example.com", "s", "h");
      t.mock.timers.tick(10_000);
      return sending;
    });
    assert.equal(result.success, false);
  } finally {
    if (saved === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = saved;
  }
});

test("Discord never gets an empty field, which it refuses", async () => {
  let body;
  await withDiscord({ DISCORD_WEBHOOK_SIGNUPS: HOOK }, async (_url, init) => { body = JSON.parse(init.body); return { ok: true }; },
    (d) => d.notifyDiscord("new_signup", { name: "Ada", accountType: "member", city: "", state: "  " }));
  for (const field of body.embeds[0].fields) assert.ok(field.value.trim().length > 0, field.name);
});

// ── New message email (H3) ───────────────────────────────────────────────

function messages({ email, notify = async () => {} }) {
  const convo = { participant_1_id: ME, participant_2_id: THEM };
  const session = {
    auth: { getUser: async () => ({ data: { user: { id: ME } } }) },
    from: (table) => query(table === "nexgigs_conversations"
      ? { data: convo, error: null } : { data: { id: "m1", conversation_id: CONVERSATION }, error: null }),
  };
  const admin = {
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "them@example.com" } } }) } },
    from: (table) => query({ data: table === "nexgigs_messages" ? [] : { first_name: "Ada", last_initial: "L" }, error: null }),
  };
  return load("src/lib/actions/messages.ts", {
    "@/lib/supabase/server": { createClient: () => session },
    "@/lib/supabase/admin": { createAdminClient: () => admin },
    "@/lib/email": { sendEmail: email, newMessageEmail: () => ({ subject: "s", html: "h" }) },
    "@/lib/request-limits": { withinLimit: async () => true },
    "@/lib/notifications": { sendNotification: notify },
  });
}

test("sending a message waits for the email, so the server can't stop before it goes", async () => {
  let sent = false;
  const m = messages({ email: async () => { await new Promise((r) => setTimeout(r, 25)); sent = true; return { success: true }; } });
  const result = await m.sendMessage(CONVERSATION, "Hi");
  assert.equal(result.message.id, "m1");
  assert.equal(sent, true);
});

test("a failed email still leaves the in-app alert, and the other way round", async () => {
  let alerted = 0;
  let emailed = 0;
  const noEmail = messages({ email: async () => { throw new Error("down"); }, notify: async () => { alerted += 1; } });
  const noAlert = messages({ email: async () => { emailed += 1; return { success: true }; }, notify: async () => { throw new Error("down"); } });
  await quietly(async () => {
    assert.equal((await noEmail.sendMessage(CONVERSATION, "Hi")).message.id, "m1");
    assert.equal((await noAlert.sendMessage(CONVERSATION, "Hi")).message.id, "m1");
  });
  assert.deepEqual([alerted, emailed], [1, 1]);
});

// ── New applicant email (H4) ─────────────────────────────────────────────

test("Review & Hire opens the applicants page for that gig, and the page exists", () => {
  const { newApplicationEmail } = load("src/lib/emails/templates.ts");
  const { html } = newApplicationEmail({ posterFirstName: "Ada", giggerFirstName: "Gil", giggerLastInitial: "B",
    jobTitle: "Rake", bidAmount: 40, jobId: "job-1" });
  assert.match(html, /href="[^"]*\/gigs\/applicants\?jobId=job-1"/);
  assert.ok(existsSync(root("src/app/(app)/gigs/applicants/page.tsx")));
});
