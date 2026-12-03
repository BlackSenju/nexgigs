// The messages page: reading ?to= / ?order= / ?conversation= from the
// address, and adding a message to the open thread once whether it comes
// back from sendMessage or from Supabase Realtime.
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

const { readMessagesLink, withMessage } = load("src/lib/messages-thread.ts");

const MEMBER = "feed0000-0000-4000-8000-0000000000b1";

test("a link is read from the address query", () => {
  assert.deepEqual(readMessagesLink(`?to=${MEMBER}`), { to: MEMBER });
  assert.deepEqual(readMessagesLink("?order=abc"), { order: "abc" });
  assert.deepEqual(readMessagesLink("?conversation=xyz&utm_source=email"), { conversation: "xyz" });
  assert.deepEqual(readMessagesLink(""), {});
  assert.deepEqual(readMessagesLink("?"), {});
});

test("empty and repeated values don't count", () => {
  assert.deepEqual(readMessagesLink("?to="), {});
  assert.deepEqual(readMessagesLink("?to=%20%20"), {});
  assert.deepEqual(readMessagesLink(`?to=${MEMBER}&to=other`), { to: MEMBER });
});

const first = { id: "m1", sender_id: "a", content: "hi", created_at: "2026-12-02T10:00:00Z" };
const second = { id: "m2", sender_id: "b", content: "hey", created_at: "2026-12-02T10:01:00Z" };

test("a new message is added at its place in time, without changing the old list", () => {
  const before = [first];
  const after = withMessage(before, second);
  assert.deepEqual(after.map((m) => m.id), ["m1", "m2"]);
  assert.deepEqual(before.map((m) => m.id), ["m1"]);
  // Realtime can deliver an older row after a newer one.
  assert.deepEqual(withMessage([second], first).map((m) => m.id), ["m1", "m2"]);
});

test("the same message from the send result and from Realtime shows once", () => {
  const once = withMessage([first], second);
  const twice = withMessage(once, { ...second });
  assert.equal(twice.length, 2);
  assert.equal(twice, once);
});

test("a message without an id is ignored", () => {
  const list = [first];
  assert.equal(withMessage(list, { ...second, id: "" }), list);
  assert.equal(withMessage(list, null), list);
});

test("the messages page reads its link from the address, not a build-time prop", () => {
  // /messages is prerendered, so a searchParams prop is frozen to {} on deploy.
  const page = readFileSync(resolve(__dirname, "..", "src/app/(app)/messages/page.tsx"), "utf8");
  assert.doesNotMatch(page, /MessagesPage\(\s*\{\s*searchParams/);
  assert.match(page, /readMessagesLink\(window\.location\.search\)/);
});
