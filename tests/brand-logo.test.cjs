// The site logo is the Connected N with the NexGigs wordmark (owner, Dec 3:
// "the upgraded logo is the N and then NexGigs"). The old fist mark is gone
// from the header, tab icon and install icons. The Android app's own icon files
// are checked in android-app.test.cjs.
const assert = require("node:assert/strict");
const { readFileSync, existsSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");

const root = resolve(__dirname, "..");
const source = (path) => readFileSync(resolve(root, path), "utf8");

test("the header logo is the Connected N, then NexGigs", () => {
  const link = source("src/components/layout/brand-link.tsx");
  assert.match(link, /<ConnectedN /);
  assert.match(link, />NexGigs<\/span>/);
  assert.doesNotMatch(link, /icon-192\.png|<img/);
  const mark = source("src/components/layout/connected-n.tsx");
  assert.match(mark, /M50 460V60L470 460V60/);
  assert.equal((mark.match(/<circle /g) || []).length, 4);
});

test("tab, home-screen and notification icons use the Connected N", () => {
  for (const file of ["connected-n.svg", "connected-n-192.png", "connected-n-512.png", "connected-n-maskable-512.png", "connected-n-apple-180.png"]) {
    assert.ok(existsSync(resolve(root, "public/icons", file)), file);
  }
  const manifest = JSON.parse(source("public/manifest.json"));
  for (const icon of manifest.icons) assert.match(icon.src, /^\/icons\/connected-n-/);
  assert.equal(manifest.icons.find((i) => i.purpose === "maskable").src, "/icons/connected-n-maskable-512.png");
  for (const shortcut of manifest.shortcuts) assert.match(shortcut.icons[0].src, /connected-n-192\.png$/);
  assert.match(source("src/app/layout.tsx"), /apple-touch-icon" href="\/icons\/connected-n-apple-180\.png"/);
  assert.match(source("src/components/ui/pwa-install.tsx"), /\/icons\/connected-n-192\.png/);
  assert.doesNotMatch(source("src/lib/push.ts"), /icon-192\.png/);
});
