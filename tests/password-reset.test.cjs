// Forgot password: the sign-in page links to it, the request never says
// whether an email has an account, and the reset page only works from a link.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const loaded = new Map();
function load(relativePath) {
  if (loaded.has(relativePath)) return loaded.get(relativePath);
  const { outputText } = ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  loaded.set(relativePath, exports);
  const localRequire = (name) => (name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`) : require(name));
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}
const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");

const { passwordResetUrl, authCallbackUrl, isAuthPage, isProtectedPath, FORGOT_PASSWORD_PATH, RESET_PASSWORD_PATH } = load("src/lib/route-access.ts");
const { forgotPasswordSchema, resetPasswordSchema, signupSchema } = load("src/lib/validations/auth.ts");
const { passwordUpdateFailureMessage } = load("src/lib/login-errors.ts");
const { LIMITS } = load("src/lib/request-limits.ts");

test("a reset link opens the reset page on the site it was asked from", () => {
  assert.equal(passwordResetUrl("nexgigs.com", "https"), "https://nexgigs.com/reset-password");
  assert.equal(passwordResetUrl("nexgigs-git-x-team.vercel.app", null), "https://nexgigs-git-x-team.vercel.app/reset-password");
  assert.equal(passwordResetUrl("localhost:3000", "http"), "http://localhost:3000/reset-password");
  for (const bad of [null, undefined, "", "evil.example", "evil.example/path", "a@evil.example", "x.com?y", "nexgigs.com.evil.example", "evil.vercel.app", "nexgigs-x.vercel.app.evil.example"]) {
    assert.equal(passwordResetUrl(bad, "https"), undefined, String(bad));
    assert.equal(authCallbackUrl(bad, "https"), undefined, String(bad));
  }
  assert.equal(passwordResetUrl("www.nexgigs.com", null), "https://www.nexgigs.com/reset-password");
  assert.equal(passwordResetUrl("nexgigs.vercel.app", null), "https://nexgigs.vercel.app/reset-password");
  // The shared host check didn't change the sign-up link.
  assert.equal(authCallbackUrl("nexgigs.com", "https"), "https://nexgigs.com/auth/callback");
});

test("the forgot and reset pages are open to everyone, including a signed-in reset link", () => {
  for (const path of [FORGOT_PASSWORD_PATH, RESET_PASSWORD_PATH]) {
    assert.equal(isProtectedPath(path), false, path);
    // Not an "auth page": the middleware would send a signed-in person away,
    // and a reset link signs them in before the form shows.
    assert.equal(isAuthPage(path), false, path);
  }
});

test("the sign-in page links to Forgot password", () => {
  const page = source("src/app/(auth)/login/page.tsx");
  assert.match(page, /href=\{FORGOT_PASSWORD_PATH\}[^>]*>Forgot password\?<\/Link>/);
});

test("a new password follows the sign-up rules and must be typed twice", () => {
  const ok = { password: "Harbor2026", confirmPassword: "Harbor2026" };
  assert.equal(resetPasswordSchema.safeParse(ok).success, true);
  const mismatch = resetPasswordSchema.safeParse({ ...ok, confirmPassword: "Harbor2027" });
  assert.equal(mismatch.success, false);
  assert.equal(mismatch.error.issues[0].path[0], "confirmPassword");
  for (const weak of ["short1A", "nouppercase1", "NoNumberHere"]) {
    assert.equal(resetPasswordSchema.safeParse({ password: weak, confirmPassword: weak }).success, false, weak);
    assert.equal(signupSchema.shape.password.safeParse(weak).success, false, weak);
  }
  assert.equal(forgotPasswordSchema.safeParse({ email: "dana@example.com" }).success, true);
  assert.equal(forgotPasswordSchema.safeParse({ email: "not-an-email" }).success, false);
  assert.equal(forgotPasswordSchema.safeParse({}).error.issues[0].message, "Enter your email");
});

test("asking for a reset is limited and never says whether the email has an account", () => {
  assert.ok(LIMITS.passwordResetPerEmail.max <= 5, "low, so nobody can flood an inbox");
  assert.ok(LIMITS.passwordResetPerIp.max >= LIMITS.passwordResetPerEmail.max);
  const action = source("src/lib/actions/auth.ts");
  const fn = action.slice(action.indexOf("export async function requestPasswordReset"));
  assert.match(fn, /\["passwordResetPerEmail", email\]/);
  assert.match(fn, /\["passwordResetPerIp", clientAddress\(requestHeaders\)\]/);
  assert.match(fn, /redirectTo: passwordResetUrl\(/);
  // Supabase's error is only logged; the answer is the same either way.
  assert.match(fn, /if \(error\) \{\s*\/\/[^\n]*\n\s*console\.error\(.*\);\s*\}\s*return \{ sent: true \};/);
  const page = source("src/app/(auth)/forgot-password/page.tsx");
  assert.match(page, /If \{sentTo\} has a NexGigs account/);
});

test("the reset page only works from a link, and signs out other devices after", () => {
  const page = source("src/app/(auth)/reset-password/page.tsx");
  assert.match(page, /verifyOtp\(\{ token_hash: tokenHash, type: "recovery" \}\)/);
  assert.match(page, /exchangeCodeForSession\(code\)/);
  // An existing session alone (someone at an unlocked phone) never shows the form.
  assert.doesNotMatch(page, /getSession|getUser/);
  assert.match(page, /updateUser\(\{ password: data\.password \}\)/);
  assert.match(page, /signOut\(\{ scope: "others" \}\)/);
  assert.match(page, /window\.history\.replaceState\(null, "", window\.location\.pathname\)/);
  // The form names the account the link signed in to.
  assert.match(page, /email = data\.user\?\.email;[\s\S]*email = data\.user\?\.email;/);
  assert.match(page, /For the account <span[^>]*>\{accountEmail\}<\/span>/);
});

test("refused new passwords get a plain reason", () => {
  assert.match(passwordUpdateFailureMessage({ code: "same_password" }), /current password/);
  assert.match(passwordUpdateFailureMessage({ code: "weak_password" }), /stronger password/);
  assert.match(passwordUpdateFailureMessage({ status: 401 }), /expired/);
  assert.match(passwordUpdateFailureMessage({ status: 429 }), /Too many/);
  assert.match(passwordUpdateFailureMessage({ message: "boom" }), /couldn't change your password/);
});
