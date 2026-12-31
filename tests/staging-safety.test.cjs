const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

function load(relativePath, modules = {}) {
  const source = ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  compileFunction(source, ["require", "exports"])((name) => modules[name] ?? require(name), exports);
  return exports;
}

const alerts = load("src/lib/admin-alerts.ts");
const discord = load("src/lib/discord.ts", { "@/lib/admin-alerts": alerts });
const login = load("src/lib/login-errors.ts");

/** Runs fn with the given env vars set (undefined = removed), then restores them. */
async function withEnv(vars, fn) {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function withFetch(fake, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = fake;
  try {
    return await fn();
  } finally {
    globalThis.fetch = real;
  }
}

const NO_WEBHOOKS = {
  DISCORD_WEBHOOK_URL: undefined, DISCORD_WEBHOOK_SIGNUPS: undefined, DISCORD_WEBHOOK_JOBS: undefined,
  DISCORD_WEBHOOK_PAYMENTS: undefined, DISCORD_WEBHOOK_SECURITY: undefined,
};

// ── Admin alerts switch ─────────────────────────────────────────

test("admin alerts are only muted by ADMIN_ALERTS=off", () => {
  assert.equal(alerts.adminAlertsMuted({ ADMIN_ALERTS: "off" }), true);
  assert.equal(alerts.adminAlertsMuted({ ADMIN_ALERTS: " OFF " }), true);
  for (const value of [undefined, "", "on", "false", "0", "no"]) {
    assert.equal(alerts.adminAlertsMuted({ ADMIN_ALERTS: value }), false, `ADMIN_ALERTS=${value}`);
  }
});

test("with alerts muted, Discord is never called, even with a webhook set", async () => {
  await withEnv({ ADMIN_ALERTS: "off", DISCORD_WEBHOOK_SIGNUPS: "https://discord.example/hook" }, () =>
    withFetch(async () => assert.fail("posted to Discord while muted"), async () => {
      const originalInfo = console.info;
      console.info = () => {};
      try {
        await discord.notifyDiscord("new_signup", { name: "Test", accountType: "member", city: "", state: "" });
      } finally {
        console.info = originalInfo;
      }
    }));
});

test("with alerts muted, a missing webhook no longer throws, so webhooks and sign-ups keep working", async () => {
  await withEnv({ ADMIN_ALERTS: "off", ...NO_WEBHOOKS }, async () => {
    const originalInfo = console.info;
    console.info = () => {};
    try {
      await discord.notifyDiscord("security_alert", { message: "x", user: "system" });
    } finally {
      console.info = originalInfo;
    }
  });
});

test("with alerts on, Production behaviour is unchanged: it posts, and postToDiscord still reports a missing webhook", async () => {
  let posted;
  await withEnv({ ADMIN_ALERTS: undefined, DISCORD_WEBHOOK_SIGNUPS: "https://discord.example/hook" }, () =>
    withFetch(async (url) => { posted = url; return { ok: true }; }, () =>
      discord.notifyDiscord("new_signup", { name: "Test", accountType: "member", city: "", state: "" })));
  assert.equal(posted, "https://discord.example/hook");

  await withEnv({ ADMIN_ALERTS: undefined, ...NO_WEBHOOKS }, () =>
    assert.rejects(discord.postToDiscord("security_alert", { message: "x", user: "system" }),
      /No Discord webhook configured/));
});

test("the admin email is skipped when alerts are muted", () => {
  const source = readFileSync(resolve(__dirname, "..", "src/lib/admin-notify.ts"), "utf8");
  const emailFn = source.slice(source.indexOf("async function sendAdminEmail"));
  assert.ok(emailFn.indexOf("adminAlertsMuted()") < emailFn.indexOf("sendEmail("),
    "sendAdminEmail must check adminAlertsMuted() before sending");
});

// ── Sign-in error messages ──────────────────────────────────────

test("an unconfirmed email says so instead of 'invalid email or password'", () => {
  const reason = login.loginFailureReason({ code: "email_not_confirmed", status: 400, message: "Email not confirmed" });
  assert.equal(reason, "email_not_confirmed");
  assert.match(login.LOGIN_FAILURE_MESSAGES[reason], /confirm your email/i);
  assert.equal(login.loginFailureReason({ message: "Email not confirmed" }), "email_not_confirmed");
});

test("a wrong password still gets the generic message", () => {
  const reason = login.loginFailureReason({ code: "invalid_credentials", status: 400, message: "Invalid login credentials" });
  assert.equal(reason, "invalid_credentials");
  assert.equal(login.LOGIN_FAILURE_MESSAGES[reason], "Invalid email or password");
  assert.equal(login.loginFailureReason({ message: "Invalid login credentials" }), "invalid_credentials");
});

test("rate limits and unexpected errors get their own plain messages, never the raw text", () => {
  assert.equal(login.loginFailureReason({ status: 429, message: "Request rate limit reached" }), "rate_limited");
  assert.equal(login.loginFailureReason({ code: "over_request_rate_limit" }), "rate_limited");
  const reason = login.loginFailureReason({ status: 500, message: "connect ECONNREFUSED 10.0.0.1:5432" });
  assert.equal(reason, "unknown");
  assert.doesNotMatch(login.LOGIN_FAILURE_MESSAGES[reason], /ECONNREFUSED|10\.0\.0\.1/);
});

test("the login action uses these messages", () => {
  const source = readFileSync(resolve(__dirname, "..", "src/lib/actions/auth.ts"), "utf8");
  assert.match(source, /LOGIN_FAILURE_MESSAGES\[reason\]/);
  assert.match(source, /loginFailureReason\(error\)/);
});
