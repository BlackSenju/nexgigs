// Error handling and rate limits (refresh phase C1):
//   - raw database and payment error text never reaches a browser;
//   - the rate-limit function counts correctly in real Postgres (PGlite) and
//     only the service role can use it;
//   - the app-side limiter hashes its keys and degrades to memory, not to
//     "no limit", when the database is unreachable.
const assert = require("node:assert/strict");
const { readFileSync, readdirSync, statSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { test, before } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const ROOT = resolve(__dirname, "..");

function load(relativePath, modules = {}, extra = {}) {
  const source = ts.transpileModule(readFileSync(resolve(ROOT, relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const names = ["require", "exports", ...Object.keys(extra)];
  compileFunction(source, names)((name) => modules[name] ?? require(name), exports, ...Object.values(extra));
  return exports;
}

const quiet = { ...console, error() {} };

// ── Safe errors ─────────────────────────────────────────────────────────────

test("safeError returns the plain sentence and logs the detail", () => {
  const logged = [];
  const safe = load("src/lib/safe-error.ts", {}, { console: { ...console, error: (line) => logged.push(line) } });
  const dbError = { code: "42P01", message: 'relation "nexgigs_profiles" does not exist' };

  assert.equal(safe.safeError("profile.update", dbError, "We couldn't save that. Please try again."), "We couldn't save that. Please try again.");
  assert.equal(safe.safeError("profile.update", dbError), safe.GENERIC_ERROR);
  assert.match(logged[0], /^\[profile\.update\] code=42P01 relation "nexgigs_profiles" does not exist$/);
  assert.doesNotMatch(safe.GENERIC_ERROR, /relation|nexgigs_|42P01/);
});

test("describeError copes with anything thrown", () => {
  const { describeError } = load("src/lib/safe-error.ts");
  assert.equal(describeError(null), "no error object");
  assert.equal(describeError("boom"), "boom");
  assert.equal(describeError({}), "unknown error");
  assert.equal(describeError(new TypeError("bad")), "TypeError bad");
  assert.equal(describeError({ status: 429, message: "slow down" }), "status=429 slow down");
  assert.ok(describeError({ message: "x".repeat(5000) }).length <= 500);
});

test("sign-up failures get wording the person can act on, never the provider's text", () => {
  const { signupFailureMessage } = load("src/lib/login-errors.ts");
  assert.match(signupFailureMessage({ code: "user_already_exists" }), /already exists/);
  assert.match(signupFailureMessage({ message: "User already registered" }), /already exists/);
  assert.match(signupFailureMessage({ code: "weak_password" }), /stronger password/);
  assert.match(signupFailureMessage({ status: 429 }), /wait a few minutes/);
  // Supabase's email sending limit is site-wide: don't blame the person's attempts.
  for (const sendLimit of [{ code: "over_email_send_rate_limit", status: 429 }, { status: 429, message: "email rate limit exceeded" }]) {
    assert.match(signupFailureMessage(sendLimit), /couldn't send your confirmation email/);
    assert.doesNotMatch(signupFailureMessage(sendLimit), /Too many/);
  }
  const unknown = signupFailureMessage({ code: "unexpected_failure", message: "Database error saving new user: duplicate key value violates unique constraint" });
  assert.equal(unknown, "We couldn't create your account right now. Please try again.");
});

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

test("no server action or API route hands raw error text to the caller", () => {
  const offenders = [];
  const files = [...sourceFiles(join(ROOT, "src/lib/actions")), ...sourceFiles(join(ROOT, "src/app/api"))];
  // `error: something.message` or `${something.message}` in a returned value,
  // other than validation messages we wrote ourselves.
  const raw = /\b(?:error|reason|message):\s*`?[^,}\n]*\b(?:error|err|e|\w+Error)\.message\b|\$\{\s*(?:error|err|e|\w+Error)\.message\s*\}/;
  for (const file of files) {
    readFileSync(file, "utf8").split("\n").forEach((line, index) => {
      if (raw.test(line) && !/issues\[0\]|safeError\(|describeError\(/.test(line)) {
        offenders.push(`${file.slice(ROOT.length + 1)}:${index + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(offenders, []);
});

test("API errors share one shape: a sentence, a code, and any extras", async () => {
  const fake = { NextResponse: { json: (body, init = {}) => ({ body, status: init.status, headers: init.headers }) } };
  const api = load("src/lib/api-response.ts", { "next/server": fake });
  assert.deepEqual(api.apiError("not_found", "No such listing"), { body: { error: "No such listing", code: "not_found" }, status: 404, headers: undefined });
  assert.equal(api.apiError("server_error", "Could not start checkout", { status: 502 }).status, 502);
  assert.deepEqual(api.apiError("conflict", "Start again", { extra: { restart: true } }).body, { error: "Start again", code: "conflict", restart: true });
  const limited = api.rateLimited(600);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers["Retry-After"], "600");
  assert.equal(api.notAuthenticated().status, 401);
});

// ── Rate limits: the app side ───────────────────────────────────────────────

function loadLimits({ rpc }) {
  const rateLimit = load("src/lib/rate-limit.ts", {}, { setInterval: () => 0 });
  return load("src/lib/request-limits.ts", {
    "@/lib/rate-limit": rateLimit,
    "@/lib/supabase/admin": { createAdminClient: () => ({ rpc }) },
  }, { console: quiet });
}

test("limit keys are hashes: no email, address or user ID is stored", async () => {
  const calls = [];
  const limits = loadLimits({ rpc: async (name, args) => { calls.push({ name, args }); return { data: true, error: null }; } });

  assert.equal(await limits.withinLimit("loginPerEmail", "  Dana@Example.com "), true);
  const { name, args } = calls[0];
  assert.equal(name, "nexgigs_rate_limit_hit");
  assert.match(args.p_key, /^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(args), /dana|example/i);
  assert.equal(args.p_max, limits.LIMITS.loginPerEmail.max);
  assert.equal(args.p_window_seconds, limits.LIMITS.loginPerEmail.windowSeconds);

  // Same person, same key, whatever the capitalisation; a different limit never shares a key.
  assert.equal(limits.limitKey("loginPerEmail", "dana@example.com"), args.p_key);
  assert.notEqual(limits.limitKey("signupPerEmail", "dana@example.com"), args.p_key);
});

test("the database's answer decides, and an unidentified caller is not lumped into one bucket", async () => {
  const calls = [];
  const limits = loadLimits({ rpc: async (name, args) => { calls.push(args); return { data: false, error: null }; } });
  assert.equal(await limits.withinLimit("checkoutPerUser", "user-1"), false);
  assert.equal(await limits.withinLimits([["checkoutPerUser", "user-1"], ["checkoutPerIp", "203.0.113.9"]]), false);
  assert.equal(calls.length, 3, "every listed check is counted");

  for (const nobody of ["", "   ", "unknown", null, undefined]) {
    assert.equal(await limits.withinLimit("checkoutPerIp", nobody), true);
  }
  assert.equal(calls.length, 3, "no shared key is written for callers we can't identify");
});

test("when the database is unreachable the limit holds in memory instead of disappearing", async () => {
  for (const rpc of [
    async () => ({ data: null, error: { code: "PGRST301" } }),
    async () => { throw new Error("fetch failed"); },
  ]) {
    const limits = loadLimits({ rpc });
    const max = limits.LIMITS.subscribePerUser.max;
    const results = [];
    for (let i = 0; i < max + 2; i += 1) results.push(await limits.withinLimit("subscribePerUser", "user-1"));
    assert.deepEqual(results, [...Array(max).fill(true), false, false]);
    assert.equal(await limits.withinLimit("subscribePerUser", "user-2"), true, "another account is unaffected");
  }
});

test("the caller's address comes from the platform's forwarded header", () => {
  const limits = loadLimits({ rpc: async () => ({ data: true, error: null }) });
  const headers = (map) => ({ get: (name) => map[name] ?? null });
  assert.equal(limits.clientAddress(headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" })), "203.0.113.9");
  assert.equal(limits.clientAddress(headers({ "x-real-ip": "198.51.100.4" })), "198.51.100.4");
  assert.equal(limits.clientAddress(headers({})), "unknown");
});

// ── Rate limits: the database side ──────────────────────────────────────────

let db;
const MIGRATION = "supabase/migrations/20261205000000_rate_limits.sql";

async function as(role, sql, params) {
  await db.exec(`reset role; set role ${role};`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec("reset role;");
  }
}
const hit = async (key, windowSeconds, max, role = "service_role") =>
  (await as(role, "select public.nexgigs_rate_limit_hit($1, $2, $3) as ok", [key, windowSeconds, max])).rows[0].ok;

before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  // Supabase's defaults: every new table and function is granted to anon and
  // authenticated, so the migration's own revokes are what keep this private.
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  `);
  const sql = readFileSync(resolve(ROOT, MIGRATION), "utf8");
  await db.exec(sql);
  await db.exec(sql); // safe to apply twice
});

test("allows up to the maximum in a window, then refuses", async () => {
  const results = [];
  for (let i = 0; i < 5; i += 1) results.push(await hit("k-basic", 600, 3));
  assert.deepEqual(results, [true, true, true, false, false]);
  assert.equal(await hit("k-other", 600, 3), true, "keys are independent");
});

test("the count starts again once the window has passed", async () => {
  assert.equal(await hit("k-window", 60, 1), true);
  assert.equal(await hit("k-window", 60, 1), false);
  await db.exec("update public.nexgigs_rate_limits set window_start = now() - interval '61 seconds' where key = 'k-window'");
  assert.equal(await hit("k-window", 60, 1), true);
  const { rows } = await db.query("select hits from public.nexgigs_rate_limits where key = 'k-window'");
  assert.equal(rows[0].hits, 1);
});

test("rejects arguments that would make a limit meaningless", async () => {
  for (const [key, windowSeconds, max] of [["", 60, 1], ["k", 0, 1], ["k", 60, 0], ["k", 90000, 1], ["x".repeat(201), 60, 1], [null, 60, 1]]) {
    await assert.rejects(hit(key, windowSeconds, max), /invalid rate limit arguments/);
  }
});

test("only the service role can count hits or read the table", async () => {
  for (const role of ["anon", "authenticated"]) {
    await assert.rejects(hit("k-private", 60, 5, role), /permission denied/);
    await assert.rejects(as(role, "select * from public.nexgigs_rate_limits"), /permission denied/);
    await assert.rejects(as(role, "delete from public.nexgigs_rate_limits"), /permission denied/);
  }
  assert.equal(await hit("k-private", 60, 5), true);
});

// ── Follow-ups from security review ─────────────────────────────────────────

test("the tight sign-in limit is per email and address, so a stranger can't lock an account out", () => {
  const limits = loadLimits({ rpc: async () => ({ data: true, error: null }) });
  assert.ok(limits.LIMITS.loginPerEmailAndIp.max < limits.LIMITS.loginPerEmail.max);
  const owner = limits.limitKey("loginPerEmailAndIp", "dana@example.com|203.0.113.9");
  const stranger = limits.limitKey("loginPerEmailAndIp", "dana@example.com|198.51.100.4");
  assert.notEqual(owner, stranger, "attempts from elsewhere count against a different key");

  const auth = readFileSync(resolve(ROOT, "src/lib/actions/auth.ts"), "utf8");
  assert.ok(auth.includes('["loginPerEmailAndIp", address === "unknown" ? parsed.data.email : `${parsed.data.email}|${address}`]'));
});

test("the gig feed measures distance to the snapped area, never to stored coordinates", () => {
  const action = readFileSync(resolve(ROOT, "src/lib/actions/gig-feed.ts"), "utf8");
  assert.ok(action.includes("milesBetween(origin, area)"));
  // The feed never holds stored coordinates: its own session can't select
  // them, and the area comes from the service-role helper already snapped.
  assert.ok(action.includes("const area = areas.get(row.id) ?? null;"));
  assert.deepEqual(action.split("\n").filter((line) => /row\.(latitude|longitude)|approximateArea/.test(line)), []);
});
