// Sending the sign-up confirmation link again: limited, never says whether an
// email has an account, and offered where someone gets stuck without it.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");
function load(path, mocks = {}) {
  const { outputText } = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  const localRequire = (id) => mocks[id] ?? (id.startsWith("@/") ? load(`src/${id.slice(2)}.ts`) : require(id));
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

function setup({ allowed = true, error = null } = {}) {
  const sends = [];
  const checks = [];
  const { resendConfirmation } = load("src/lib/actions/confirm-email.ts", {
    "next/headers": { headers: () => new Headers({ host: "nexgigs.com", "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.9" }) },
    "@/lib/supabase/server": { createClient: () => ({ auth: { resend: async (input) => { sends.push(input); return { error }; } } }) },
    "@/lib/request-limits": {
      clientAddress: (h) => h.get("x-forwarded-for"),
      withinLimits: async (rules) => { checks.push(...rules); return allowed; },
    },
    "@/lib/safe-error": { describeError: () => "refused" },
  });
  return { resendConfirmation, sends, checks };
}

test("the link goes to the address, and comes back to this site", async () => {
  const { resendConfirmation, sends, checks } = setup();
  assert.deepEqual(await resendConfirmation("Dana@Example.com"), { sent: true });
  assert.deepEqual(sends, [{
    type: "signup", email: "dana@example.com", options: { emailRedirectTo: "https://nexgigs.com/auth/callback" },
  }]);
  assert.deepEqual(checks, [["confirmEmailPerEmail", "dana@example.com"], ["confirmEmailPerIp", "203.0.113.9"]]);
});

test("a refusal from Supabase reads the same as a send", async (t) => {
  t.mock.method(console, "error", () => {});
  const { resendConfirmation } = setup({ error: { code: "over_email_send_rate_limit" } });
  assert.deepEqual(await resendConfirmation("dana@example.com"), { sent: true });
  assert.equal(console.error.mock.callCount(), 1);
});

test("nothing is sent past the limit or to a bad address", async () => {
  const limited = setup({ allowed: false });
  assert.match((await limited.resendConfirmation("dana@example.com")).error, /wait 15 minutes/);
  assert.deepEqual(limited.sends, []);
  for (const bad of ["nope", "", undefined, { email: "x" }]) {
    const { resendConfirmation, sends } = setup();
    assert.ok((await resendConfirmation(bad)).error);
    assert.deepEqual(sends, []);
  }
});

test("both places someone gets stuck offer it", () => {
  assert.match(source("src/app/(auth)/signup/page.tsx"), /<ResendConfirmation email=\{sentTo\} next=\{next\} justSent \/>/);
  assert.match(source("src/app/(auth)/login/page.tsx"), /if \(result\.needsConfirmation\) setUnconfirmed\(data\.email\)/);
});
