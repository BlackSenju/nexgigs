// The "Get the NexGigs App" card sits at the bottom of the screen, so it
// stays off pages whose own controls live there. Run: node --test tests/install-prompt.test.cjs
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
  const module = { exports: {} };
  compileFunction(outputText, ["module", "exports", "require"])(module, module.exports, require);
  return module.exports;
}

const { installPromptCoversPage } = load("src/lib/install-prompt.ts");

const JOB = "3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b";

test("chats keep their message box clear", () => {
  assert.equal(installPromptCoversPage("/messages"), true);
  assert.equal(installPromptCoversPage("/messages/"), true);
});

test("a gig's page keeps its Apply bar clear", () => {
  assert.equal(installPromptCoversPage(`/jobs/${JOB}`), true);
  assert.equal(installPromptCoversPage(`/jobs/${JOB.toUpperCase()}/`), true);
});

test("other pages still show the card", () => {
  for (const path of [
    "/dashboard", "/jobs", "/jobs/post", "/jobs/ai-matches", `/jobs/${JOB}/instant-match`,
    "/messagesx", "/settings", "/", "",
  ]) {
    assert.equal(installPromptCoversPage(path), false, path);
  }
});

test("no path yet means no decision to hide", () => {
  assert.equal(installPromptCoversPage(null), false);
  assert.equal(installPromptCoversPage(undefined), false);
});
