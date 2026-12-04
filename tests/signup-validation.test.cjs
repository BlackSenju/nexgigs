// What the sign-up form says when a field is left empty.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

function load(relativePath) {
  const { outputText } = ts.transpileModule(readFileSync(resolve(__dirname, "..", relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(require, exports);
  return exports;
}

const { signupSchema, loginSchema } = load("src/lib/validations/auth.ts");

const valid = {
  email: "sam@example.test", password: "Password1", firstName: "Sam", lastInitial: "S",
  city: "Milwaukee", state: "WI", zipCode: "53202", accountType: "gigger",
};
const messageFor = (schema, input, field) =>
  schema.safeParse(input).error?.issues.find((issue) => issue.path[0] === field)?.message;

test("a filled-in form passes", () => {
  assert.equal(signupSchema.safeParse(valid).success, true);
});

test("a field the form never set gets a plain sentence, not zod's own wording", () => {
  for (const field of Object.keys(valid)) {
    const { [field]: _left, ...rest } = valid;
    const message = messageFor(signupSchema, rest, field);
    assert.ok(message, field);
    assert.doesNotMatch(message, /invalid input|expected|received|undefined/i, `${field}: ${message}`);
  }
  assert.equal(messageFor(signupSchema, { ...valid, state: undefined }, "state"), "Choose your state");
  assert.equal(messageFor(signupSchema, { ...valid, state: "" }, "state"), "Choose your state");
  for (const field of ["email", "password"]) {
    const { [field]: _left, ...rest } = { email: "a@b.test", password: "x" };
    assert.doesNotMatch(messageFor(loginSchema, rest, field), /expected|received/i, field);
  }
});

test("the usual checks still apply once something is typed", () => {
  assert.equal(messageFor(signupSchema, { ...valid, zipCode: "5320a" }, "zipCode"), "Invalid zip code");
  assert.equal(messageFor(signupSchema, { ...valid, email: "nope" }, "email"), "Please enter a valid email");
  assert.equal(messageFor(signupSchema, { ...valid, password: "password1" }, "password"), "Password must contain an uppercase letter");
});
