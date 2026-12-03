// The Safety Center only promises what NexGigs actually does (plan item 3,
// docs/plans/platform-ideas.md). Before 2.0 it listed live GPS tracking, a
// panic button, Checkr background checks and "no phone number exchange",
// none of which exist. Owner: "Fix both" (Dec 3).
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");

const page = readFileSync(resolve(__dirname, "..", "src/app/(app)/safety/page.tsx"), "utf8");

test("the safety page makes no promise the app can't keep", () => {
  for (const claim of [/GPS/i, /panic/i, /Checkr/i, /background check/i, /emergency contact/i, /tracking/i, /No phone number exchange/i, /escrow/i]) {
    assert.doesNotMatch(page, claim, `still promises ${claim}`);
  }
});

test("it describes the safety tools that do exist", () => {
  assert.match(page, /Persona/, "ID check");
  assert.match(page, /ID verified/, "the badge members see");
  assert.match(page, /Report/, "report");
  assert.match(page, /Block/, "block");
  assert.match(page, /hidden until you've both/, "blind reviews");
  assert.match(page, /within 3 days/, "the problem window on paid gigs");
  assert.match(page, /outside NexGigs/, "the pay-in-the-app warning");
});

test("the emergency card still calls 911, without the panic button", () => {
  assert.match(page, /href="tel:911"/);
  assert.match(page, /call 911/i);
});
