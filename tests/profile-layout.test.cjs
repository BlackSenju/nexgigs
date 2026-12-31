// The profile layout's rules: which numbers a profile may show, how the bio is
// shortened, which tab opens first, and where sign-out lives.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

function load(relativePath) {
  const file = resolve(__dirname, "..", relativePath);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(require, exports);
  return exports;
}
const source = (relativePath) => readFileSync(resolve(__dirname, "..", relativePath), "utf8");

const view = load("src/lib/profile-view.ts");

const OWN_PAGE = "src/app/(app)/profile/me/page.tsx";
const PUBLIC_PAGE = "src/app/(app)/profile/[id]/page.tsx";

// ── The numbers under the name ──────────────────────────────────────────────

test("a member with finished gigs and reviews shows those numbers and the year they joined", () => {
  const proof = view.profileProof({
    gigsCompleted: 12, averageRating: 4.86, totalRatings: 9, createdAt: "2026-04-10T15:00:00Z",
  });
  assert.equal(proof.isNew, false);
  assert.equal(proof.newLine, null);
  assert.deepEqual(proof.stats, [
    { label: "Gigs done", value: "12" },
    { label: "9 reviews", value: "4.9" },
    { label: "Member since", value: "2026" },
  ]);
});

test("a number that is zero is left out, never shown as 0", () => {
  const onlyGigs = view.profileProof({
    gigsCompleted: 3, averageRating: 0, totalRatings: 0, createdAt: "2026-04-10T15:00:00Z",
  });
  assert.deepEqual(onlyGigs.stats.map((stat) => stat.label), ["Gigs done", "Member since"]);

  const onlyReview = view.profileProof({
    gigsCompleted: 0, averageRating: 5, totalRatings: 1, createdAt: "2026-04-10T15:00:00Z",
  });
  assert.deepEqual(onlyReview.stats, [
    { label: "1 review", value: "5.0" },
    { label: "Member since", value: "2026" },
  ]);
  for (const stat of [...onlyGigs.stats, ...onlyReview.stats]) assert.notEqual(stat.value, "0");
});

test("a member with nothing yet is 'New on NexGigs', with no numbers at all", () => {
  const proof = view.profileProof({
    gigsCompleted: 0, averageRating: null, totalRatings: null, createdAt: "2026-12-14T15:00:00Z",
  });
  assert.equal(proof.isNew, true);
  assert.deepEqual(proof.stats, []);
  assert.equal(proof.newLine, "New on NexGigs · member since Dec 2026");
});

test("missing or broken data never turns into a made-up number", () => {
  for (const createdAt of [null, undefined, "", "not a date"]) {
    const proof = view.profileProof({ gigsCompleted: null, averageRating: undefined, totalRatings: "x", createdAt });
    assert.equal(proof.isNew, true);
    assert.deepEqual(proof.stats, []);
    assert.equal(proof.newLine, "New on NexGigs");
  }
  // A rating with no reviews behind it, or reviews with no average, is not shown.
  const noReviews = view.profileProof({ gigsCompleted: 2, averageRating: 4.5, totalRatings: 0, createdAt: null });
  assert.deepEqual(noReviews.stats, [{ label: "Gigs done", value: "2" }]);
  const noAverage = view.profileProof({ gigsCompleted: -4, averageRating: 0, totalRatings: 6, createdAt: null });
  assert.equal(noAverage.isNew, true);
  assert.deepEqual(noAverage.stats, []);
});

test("an average above five is shown as 5.0", () => {
  const proof = view.profileProof({ gigsCompleted: 0, averageRating: 7, totalRatings: 2, createdAt: null });
  assert.deepEqual(proof.stats, [{ label: "2 reviews", value: "5.0" }]);
});

// ── The one-line bio ────────────────────────────────────────────────────────

test("a short bio is shown whole, with nothing more to open", () => {
  assert.deepEqual(view.bioPreview("  Network setup for homes and small shops.  "), {
    text: "Network setup for homes and small shops.", cut: false,
  });
  assert.deepEqual(view.bioPreview(null), { text: "", cut: false });
  assert.deepEqual(view.bioPreview("   \n  "), { text: "", cut: false });
});

test("a long bio is cut at a word, ends with an ellipsis and can be opened", () => {
  const bio = "I set up home and small office networks, fix slow Wi-Fi, run cable and tutor people for their Cisco exams on weekends.";
  const { text, cut } = view.bioPreview(bio);
  assert.equal(cut, true);
  assert.ok(text.endsWith("…"));
  assert.ok(text.length <= view.BIO_PREVIEW_CHARS + 1, `${text.length} characters`);
  const kept = text.slice(0, -1);
  assert.ok(bio.startsWith(kept), "the preview is the start of the bio");
  assert.equal(bio[kept.length], " ", "it stops at the end of a word");
  assert.doesNotMatch(text, /[\s,;:.]…$/, "no space or punctuation left before the ellipsis");
});

test("only the first paragraph shows until the bio is opened", () => {
  assert.deepEqual(view.bioPreview("Wi-Fi and cabling.\n\nAlso weekend tutoring."), {
    text: "Wi-Fi and cabling.", cut: true,
  });
});

test("one very long word is still cut", () => {
  const { text, cut } = view.bioPreview("x".repeat(300));
  assert.equal(cut, true);
  assert.equal(text.length, view.BIO_PREVIEW_CHARS + 1);
});

// ── Skills ──────────────────────────────────────────────────────────────────

test("three skills show, and the rest sit behind a count", () => {
  assert.deepEqual(view.splitSkills(["a", "b"]), { shown: ["a", "b"], hidden: 0 });
  assert.deepEqual(view.splitSkills(["a", "b", "c"]), { shown: ["a", "b", "c"], hidden: 0 });
  assert.deepEqual(view.splitSkills(["a", "b", "c", "d", "e"]), { shown: ["a", "b", "c"], hidden: 2 });
  assert.deepEqual(view.splitSkills([]), { shown: [], hidden: 0 });
});

test("splitting skills leaves the original list alone", () => {
  const skills = Object.freeze(["a", "b", "c", "d"]);
  const { shown } = view.splitSkills(skills);
  assert.notEqual(shown, skills);
  assert.equal(skills.length, 4);
});

// ── Tabs ────────────────────────────────────────────────────────────────────

test("the tabs are Work, Shop and Reviews, in that order", () => {
  assert.deepEqual(view.PROFILE_TABS.map((tab) => view.PROFILE_TAB_LABELS[tab]), ["Work", "Shop", "Reviews"]);
});

test("a profile opens on the first tab that has something in it", () => {
  assert.equal(view.firstTabWithContent({ work: 4, shop: 2, reviews: 1 }), "work");
  assert.equal(view.firstTabWithContent({ work: 0, shop: 2, reviews: 1 }), "shop");
  assert.equal(view.firstTabWithContent({ work: 0, shop: 0, reviews: 1 }), "reviews");
  assert.equal(view.firstTabWithContent({ work: 0, shop: 0, reviews: 0 }), "work");
});

// ── Plan label ──────────────────────────────────────────────────────────────

test("a paid plan is named as the plan it is; free and unknown tiers show nothing", () => {
  assert.equal(view.planLabel("pro"), "Pro plan");
  assert.equal(view.planLabel("business_growth"), "Business plan");
  for (const tier of ["free", "", null, undefined, "constructor", "toString"]) {
    assert.equal(view.planLabel(tier), null, String(tier));
  }
});

// ── Sharing ─────────────────────────────────────────────────────────────────

test("the shared link is the public profile, never /profile/me", () => {
  assert.equal(
    view.profileShareUrl("https://nexgigs.com/", "0a0a0a0a-1111-2222-3333-444444444444"),
    "https://nexgigs.com/profile/0a0a0a0a-1111-2222-3333-444444444444",
  );
  assert.equal(view.profileShareUrl("http://localhost:3000", "a b/c"), "http://localhost:3000/profile/a%20b%2Fc");
});

// ── The pages ───────────────────────────────────────────────────────────────

test("sign-out is no longer beside the avatar in the top bar, and is still in settings", () => {
  const navbar = source("src/components/layout/navbar.tsx");
  assert.doesNotMatch(navbar, /signOut|LogOut|Sign out|handleLogout/);
  const settings = source("src/app/(app)/settings/page.tsx");
  assert.match(settings, /auth\.signOut\(\)/);
  assert.match(settings, /Sign out/);
});

test("both profile pages use the shared numbers, bio and tabs", () => {
  for (const path of [OWN_PAGE, PUBLIC_PAGE]) {
    const text = source(path);
    assert.match(text, /<ProfileProof\b/, path);
    assert.match(text, /<ProfileBio\b/, path);
    assert.match(text, /<ProfileTabs\b/, path);
    assert.match(text, /<WorkGrid\b/, path);
  }
});

test("a profile with no banner shows no empty banner", () => {
  const header = source("src/components/profile/profile-header.tsx");
  assert.match(header, /hostedImage\(/, "the banner only shows for a picture the app hosts");
  for (const path of [OWN_PAGE, PUBLIC_PAGE]) {
    assert.doesNotMatch(source(path), /<ProfileBanner\b/, path);
  }
});

test("a visitor gets Message first and Share second; the owner gets Edit profile", () => {
  const visitor = source(PUBLIC_PAGE);
  assert.match(visitor, /href=\{`\/messages\?to=\$\{id\}`\}/);
  assert.match(visitor, /<ShareProfileButton\b/);
  const own = source(OWN_PAGE);
  assert.match(own, /Edit profile/);
  assert.match(own, /<ShareProfileButton\b/);
});

test("the owner can still reach My gigs and Earnings from their profile", () => {
  const own = source(OWN_PAGE);
  assert.match(own, /href="\/gigs"/);
  assert.match(own, /href="\/earnings"/);
});

test("the profile copy keeps to the product rules", () => {
  const files = [
    OWN_PAGE, PUBLIC_PAGE, "src/lib/profile-view.ts",
    "src/components/profile/profile-header.tsx", "src/components/profile/profile-proof.tsx",
    "src/components/profile/profile-bio.tsx", "src/components/profile/profile-skills.tsx",
    "src/components/profile/profile-tabs.tsx", "src/components/profile/work-grid.tsx",
    "src/components/profile/review-list.tsx", "src/components/profile/share-profile-button.tsx",
  ];
  for (const path of files) {
    const text = source(path);
    assert.doesNotMatch(text, /escrow/i, path);
    assert.doesNotMatch(text, /get hired/i, path);
    assert.doesNotMatch(text, /\bXP\b|Level \d|LevelBadge|level_title/, path);
    assert.doesNotMatch(text, /zip_code|latitude|longitude|\baddress\b/i, path);
  }
});

test("a part that failed to load says so, and never passes for 'new' or 'nothing here yet'", () => {
  for (const path of [OWN_PAGE, PUBLIC_PAGE]) {
    const text = source(path);
    assert.match(text, /\{!failed\.proof && \(\s*<ProfileProof/, path);
    assert.match(text, /failed\.work/, path);
    assert.match(text, /failed\.shop \?/, path);
    assert.match(text, /failed\.reviews \?/, path);
  }
});

test("the public profile still fails closed, and a failed check is reported as a failure", () => {
  const text = source(PUBLIC_PAGE);
  assert.match(text, /if \(hidden !== false\) \{/);
  assert.match(text, /if \(hiddenRes\.error\) setLoadFailed\(true\);\s*setProfile\(null\);/);
});

test("sharing falls back to copying the link, and 'would hire again' is never shown as 0%", () => {
  const share = source("src/components/profile/share-profile-button.tsx");
  assert.ok(share.indexOf("navigator.share(") < share.indexOf("navigator.clipboard.writeText("));
  assert.match(share, /The share sheet failed; copying the link/);
  assert.match(source(PUBLIC_PAGE), /hireAgain > 0/);
});
