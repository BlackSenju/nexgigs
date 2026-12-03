// Pre-launch copy from main #32 that the 2.0 redesign dropped. The owner
// asked for all four lines back (Dec 3): they tell visitors NexGigs is
// opening in Milwaukee first, and how shop payments are handled.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");

const source = (path) => readFileSync(resolve(__dirname, "..", path), "utf8");

test("the empty gig feed says NexGigs is opening in Milwaukee first", () => {
  const page = source("src/app/(app)/jobs/page.tsx");
  assert.match(page, /description=\{`No gigs yet\. NexGigs is opening in \$\{HOME_CITY\} first, so check back soon or post the first job\.`\}/);
});

test("the install section has the Launching in Milwaukee pill", () => {
  const section = source("src/components/landing/install-and-beta.tsx");
  assert.match(section, /rounded-full[^"]*">\s*Launching in \{HOME_CITY\}\s*<\/span>/);
  assert.match(section, /import \{ HOME_CITY \} from "@\/lib\/constants"/);
});

test("the empty shop says it opens with the Milwaukee founders", () => {
  const page = source("src/app/(app)/shop/page.tsx");
  assert.match(page, /title="No listings yet"\s*description=\{`The shop opens with our \$\{HOME_CITY\} founders\. Be one of the first to sell here\.`\}/);
});

test("listings sold through checkout say Stripe handles the payment, once", () => {
  const page = source("src/app/(app)/shop/[id]/page.tsx");
  assert.match(page, /\{checkoutSupported && \(\s*<p[^>]*>\s*Payments are processed by Stripe&apos;s secure checkout\.\s*<\/p>/);
  assert.equal(page.match(/Stripe&apos;s secure checkout/g).length, 1, "buyers shouldn't read it twice");
  assert.match(page, /The total above is what you&apos;re charged; nothing is added later\./, "the buy box keeps the no-surprise-fees line");
});
