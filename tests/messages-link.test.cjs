// /messages is prerendered, so a searchParams prop is frozen to {} on
// deploy; the page must read ?to= / ?order= / ?conversation= from the address.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");

test("the messages page reads its link from the address, not a build-time prop", () => {
  const page = readFileSync(resolve(__dirname, "..", "src/app/(app)/messages/page.tsx"), "utf8");
  assert.doesNotMatch(page, /MessagesPage\(\s*\{\s*searchParams/);
  assert.match(page, /readMessagesLink\(window\.location\.search\)/);
});
