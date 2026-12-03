const test = require("node:test");
const assert = require("node:assert");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

test("every theme colour pair meets its WCAG contrast minimum", () => {
  const result = spawnSync(process.execPath, [path.join(__dirname, "..", "scripts", "check-theme-contrast.cjs")], {
    encoding: "utf8",
  });
  assert.strictEqual(result.status, 0, result.stdout + result.stderr);
});
