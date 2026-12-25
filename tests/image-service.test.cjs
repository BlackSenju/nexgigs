// The site doesn't use next/image, so Next's image-resizing service is off.
const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const root = resolve(__dirname, "..");

test("the image-resizing service is off, and no page needs it", () => {
  assert.match(readFileSync(join(root, "next.config.mjs"), "utf8"), /images: \{ unoptimized: true \}/);
  const users = readdirSync(join(root, "src"), { recursive: true })
    .filter((file) => /\.tsx?$/.test(file))
    .filter((file) => /from ["']next\/(legacy\/)?image["']/.test(readFileSync(join(root, "src", file), "utf8")));
  assert.deepEqual(users, []);
});
