// No screen or legal text suggests NexGigs runs background checks, tracks
// GPS or has a panic button: none of those are available to members yet
// (Checkr shows "Coming Soon" in Settings). Owner: "Fix the Terms and
// background check field too" (Dec 3), after the Safety Center fix.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");

test("the Terms say NexGigs doesn't run background checks yet", () => {
  const terms = source("src/app/(app)/terms/page.tsx");
  assert.doesNotMatch(terms, /background-checked/i);
  assert.match(terms, /NexGigs does not currently run background checks on Giggers\./);
  assert.match(terms, /We strongly recommend hiring ID-verified Giggers for in-person services\./);
  assert.match(terms, /Last updated: December 3, 2026/, "a changed Terms page gets a new date");
});

test("gig pages don't show a background check requirement nobody can meet", () => {
  const page = source("src/app/(app)/jobs/[id]/page.tsx");
  const requirements = page.split("const requirements")[1].split("];")[0];
  assert.doesNotMatch(requirements, /Background check/);
  assert.match(requirements, /\["License"/, "the other requirements stay");
});

test("the legal disclaimers only describe what exists", () => {
  const disclaimers = source("src/lib/legal.ts").split("export const VERIFICATION_TIERS")[0];
  for (const claim of [/GPS/i, /panic/i, /background check/i, /authoriz/i, /48 hours/i, /escrow/i]) {
    assert.doesNotMatch(disclaimers, claim, `a disclaimer still says ${claim}`);
  }
  assert.match(disclaimers, /within 3 days/, "the payment note matches the real problem window");
});
