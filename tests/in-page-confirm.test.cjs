// Release item C (Dec 3): no native confirm() pop-ups, and the chat header
// name stays on one line on phones.
//
// window.confirm looks like a browser warning, can't be styled, and some
// in-app browsers block it outright (the click then does nothing). The two
// left over (founder plan switch, admin Unlink) now use ConfirmDialog like
// every other "are you sure" in the app.
const assert = require("node:assert/strict");
const { readFileSync, readdirSync, statSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const root = (path) => resolve(__dirname, "..", path);
const source = (path) => readFileSync(root(path), "utf8");

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

test("no screen uses the browser's native confirm() pop-up", () => {
  const offenders = sourceFiles(root("src"))
    .filter((file) => /(?<![\w.])(window\.)?confirm\(/.test(readFileSync(file, "utf8").replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "")))
    .map((file) => file.slice(root("").length));
  assert.deepEqual(offenders, []);
});

test("the founder plan switch asks in the page before switching", () => {
  const card = source("src/components/profile/founder-perks-card.tsx");
  assert.match(card, /import \{ ConfirmDialog \} from "@\/components\/ui\/confirm-dialog"/);
  assert.match(card, /<ConfirmDialog[\s\S]*open=\{switchTo !== null\}/);
  assert.match(card, /You can only switch once/);
});

test("admin Unlink asks in the page before taking the badge off", () => {
  const panel = source("src/app/(app)/admin/founder-link-panel.tsx");
  assert.match(panel, /import \{ ConfirmDialog \} from "@\/components\/ui\/confirm-dialog"/);
  assert.match(panel, /<ConfirmDialog[\s\S]*open=\{unlinking !== null\}[\s\S]*confirmVariant="danger"/);
  assert.match(panel, /links again by itself/);
});

test("the chat header name truncates instead of wrapping on phones", () => {
  const page = source("src/app/(app)/messages/page.tsx");
  const header = page.split("{/* Thread header */}")[1].split("{/* Messages */}")[0];
  assert.match(header, /<div className="min-w-0 flex-1">/, "the name column can shrink");
  assert.match(header, /<span className="truncate">[\s\S]*first_name/, "the name itself truncates");
  assert.match(header, /text-xs text-zinc-500 truncate/, "the gig title truncates too");
  assert.match(header, /className="ml-auto shrink-0"/, "the safety menu keeps its size");
});

// Found on the preview at 320px: Report and Block took 179px of the row, so
// the name got 17px and the Founder badge slid over the Report button.
test("in the chat header, Report and Block are icons on phones and the badge keeps its size", () => {
  const header = source("src/app/(app)/messages/page.tsx").split("{/* Thread header */}")[1].split("{/* Messages */}")[0];
  assert.match(header, /<FounderBadge userId=\{activeConvo\?\.otherUser\?\.id\} className="shrink-0" \/>/);
  const safety = source("src/components/safety/safety-actions.tsx");
  assert.match(safety, /compact \? <span className="sr-only sm:not-sr-only">\{text\}<\/span> : text/, "compact labels hide on phones only");
  assert.match(safety, /title=\{compact \? "Report" : undefined\}/, "the icon still says what it does");
  assert.doesNotMatch(safety, /> Report\s*</, "Report goes through the label helper");
});
