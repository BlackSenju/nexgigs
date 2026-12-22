// NexGigs moves from the NexPaths Stripe account to its own (owner: "Move to
// NexGigs", Dec 3). Payout accounts and customers saved under the old account
// don't exist for the new key, so the app treats them as never set up instead
// of failing.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");
function load(path) {
  const { outputText } = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(require, exports);
  return exports;
}
const { isMissingStripeObject } = load("src/lib/stripe.ts");

test("ids from the old Stripe account count as missing", () => {
  // The two shapes Stripe returned for the old account's ids (checked Dec 3).
  assert.equal(isMissingStripeObject({
    type: "StripePermissionError",
    message: "The provided key does not have access to account 'acct_1' (or that account does not exist).",
  }), true);
  assert.equal(isMissingStripeObject({ type: "StripeInvalidRequestError", code: "resource_missing", message: "No such customer: 'cus_1'" }), true);
  assert.equal(isMissingStripeObject({ type: "StripeInvalidRequestError", code: "account_invalid" }), true);
});

test("other errors are not mistaken for a missing id", () => {
  for (const error of [
    null,
    new Error("No such customer"),
    { type: "StripeConnectionError", message: "network down" },
    { type: "StripeInvalidRequestError", code: "parameter_invalid_integer" },
    { type: "StripeAuthenticationError", message: "Invalid API key provided" },
  ]) assert.equal(isMissingStripeObject(error), false);
});

test("payout setup makes a new account when the saved one is gone", () => {
  const route = source("src/app/api/stripe/connect/route.ts");
  assert.match(route, /await knownAccountStatus\(profile\.stripe_connect_account_id\)/);
  assert.match(route, /if \(status && profile\.stripe_connect_account_id\)/);
  assert.match(route, /if \(!status\) return NextResponse\.json\(\{ status: "not_connected" \}\)/);
  assert.doesNotMatch(route, /checkAccountStatus/);
});

test("plan checkout starts a fresh customer when the saved one is gone", () => {
  const route = source("src/app/api/stripe/subscribe/route.ts");
  // planCustomer gives null for a customer that isn't on this Stripe account.
  assert.match(source("src/lib/plan-store.ts"), /savedCustomerId && \(await customerExists\(savedCustomerId\)\) \? savedCustomerId : null/);
  assert.ok(route.indexOf("await planCustomer(") > 0);
  assert.ok(route.indexOf("await planCustomer(") < route.indexOf("if (!customerId) {"));
});
