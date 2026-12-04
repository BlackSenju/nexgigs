// The welcome email waits until an email sign-up is confirmed. Its buttons
// need a signed-in member, so sending it at sign-up (before the confirmation
// link is clicked) sent people to the sign-in page, where they couldn't get
// in yet. Found in the Dec 3 email sign-up test on the preview.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

function source(relativePath) {
  return readFileSync(resolve(__dirname, "..", relativePath), "utf8");
}

function load(relativePath, overrides) {
  const { outputText } = ts.transpileModule(source(relativePath), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  const localRequire = (name) => {
    if (name in overrides) return overrides[name];
    throw new Error(`unexpected import ${name}`);
  };
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

function setup({ updateError = null, adminThrows = false } = {}) {
  const calls = [];
  const admin = {
    auth: {
      admin: {
        updateUserById: async (id, attrs) => {
          calls.push(["update", id, attrs]);
          return { error: updateError };
        },
      },
    },
  };
  const mod = load("src/lib/welcome-on-confirm.ts", {
    "server-only": {},
    "@/lib/supabase/admin": {
      createAdminClient: () => {
        if (adminThrows) throw new Error("no service role");
        return admin;
      },
    },
    "@/lib/email": {
      welcomeEmail: (name) => ({ subject: `Welcome, ${name}`, html: `<p>${name}</p>` }),
      sendEmail: async (to, subject) => {
        calls.push(["send", to, subject]);
      },
    },
  });
  return { mod, calls };
}

const confirmed = {
  id: "u1",
  email: "new@example.com",
  email_confirmed_at: "2026-12-03T07:41:00Z",
  app_metadata: { provider: "email", welcome_email_pending: true },
};

test("only a confirmed member with the pending mark is owed a welcome email", () => {
  const { mod } = setup();
  assert.equal(mod.welcomeIsPending(confirmed), true);
  assert.equal(mod.welcomeIsPending({ ...confirmed, email_confirmed_at: null }), false, "not confirmed yet");
  assert.equal(mod.welcomeIsPending({ ...confirmed, email: null }), false, "nowhere to send it");
  assert.equal(mod.welcomeIsPending({ ...confirmed, app_metadata: { provider: "email" } }), false, "existing members have no mark");
  assert.equal(mod.welcomeIsPending({ ...confirmed, app_metadata: { welcome_email_pending: false } }), false, "already sent");
  assert.equal(mod.welcomeIsPending({ ...confirmed, app_metadata: undefined }), false);
});

test("the pending mark is cleared before the email goes, so it is sent once", async () => {
  const { mod, calls } = setup();
  assert.equal(await mod.sendPendingWelcome(confirmed, "Ada"), true);
  assert.deepEqual(calls, [
    ["update", "u1", { app_metadata: { welcome_email_pending: false } }],
    ["send", "new@example.com", "Welcome, Ada"],
  ]);
});

test("no email when the mark can't be cleared, or nothing is owed", async () => {
  const failing = setup({ updateError: { message: "boom" } });
  assert.equal(await failing.mod.sendPendingWelcome(confirmed, "Ada"), false);
  assert.deepEqual(failing.calls.map((c) => c[0]), ["update"], "never sends without clearing the mark first");

  const noAdmin = setup({ adminThrows: true });
  assert.equal(await noAdmin.mod.sendPendingWelcome(confirmed, "Ada"), false);
  assert.deepEqual(noAdmin.calls, []);

  const notOwed = setup();
  assert.equal(await notOwed.mod.sendPendingWelcome({ ...confirmed, email_confirmed_at: null }, "Ada"), false);
  assert.deepEqual(notOwed.calls, []);
});

test("a blank first name still gets a friendly greeting", async () => {
  const { mod, calls } = setup();
  await mod.sendPendingWelcome(confirmed, "  ");
  assert.deepEqual(calls[1], ["send", "new@example.com", "Welcome, there"]);
});

test("email sign-up marks the welcome as pending instead of sending it unconfirmed", () => {
  const signup = source("src/lib/actions/auth.ts").split("export async function ensureOAuthProfile")[0];
  assert.match(signup, /markWelcomePending\(admin, newUserId\)/);
  assert.match(signup, /if \(!signedInNow\)/, "the welcome email only goes straight away when sign-up signed them in");
});

test("home and the dashboard send the welcome once the member is confirmed", () => {
  for (const page of ["src/app/(app)/page.tsx", "src/app/(app)/dashboard/page.tsx"]) {
    assert.match(source(page), /sendPendingWelcome\(user, /, page);
  }
});
