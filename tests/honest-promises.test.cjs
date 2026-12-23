// Pages only promise what NexGigs does today (owner, Dec 22: "Yes, that
// order" to the promises audit; plan items 2 and 6 in platform-ideas.md).
// Pages for features that don't exist are gone, and planned plan features
// sit in one "Not available yet" list instead of on a plan.
const assert = require("node:assert/strict");
const { existsSync, readFileSync, readdirSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const root = (path) => resolve(__dirname, "..", path);
const source = (path) => readFileSync(root(path), "utf8");
function load(path) {
  const { outputText } = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(require, exports);
  return exports;
}
const files = (dir) => readdirSync(root(dir), { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return files(path);
  return /\.tsx?$/.test(entry.name) ? [path] : [];
});
const code = files("src");

test("nothing in the app says Coming Soon", () => {
  const found = code.filter((path) => /coming\s+soon|comingSoon/i.test(source(path)));
  assert.deepEqual(found, []);
});

test("unbuilt pages are gone, nothing links to them, and old links go somewhere useful", () => {
  for (const page of ["guilds", "learn", "insurance", "ghost-wall"]) {
    assert.ok(!existsSync(root(`src/app/(app)/${page}`)), `${page} page is removed`);
    const linked = code.filter((path) => new RegExp(`["'\`]/${page}\\b`).test(source(path)));
    assert.deepEqual(linked, [], `/${page} is not linked`);
  }
  const config = source("next.config.mjs");
  for (const [from, to] of [["guilds", "jobs"], ["learn", "shop"], ["insurance", "safety"], ["ghost-wall", "safety"]]) {
    assert.match(config, new RegExp(`source: "/${from}/:path\\*", destination: "/${to}", permanent: false`));
  }
});

test("How it works, Contact, Terms and Privacy drop claims the app can't keep", () => {
  const how = source("src/app/(app)/how-it-works/page.tsx");
  for (const claim of [/ghost wall/i, /guild/i, /track the gigger/i, /phone number/i, /rewards store/i, /cash reward/i, /5-star ratings, and/i]) {
    assert.doesNotMatch(how, claim);
  }
  assert.doesNotMatch(source("src/app/contact/page.tsx"), /nationwide/i);
  const terms = source("src/app/(app)/terms/page.tsx");
  assert.doesNotMatch(terms, /ghost/i);
  assert.match(terms, /9\. No-Shows and Reports/);
  const privacy = source("src/app/(app)/privacy/page.tsx");
  assert.doesNotMatch(privacy, /GPS/);
  // Near me and nearby alerts do use the device's location, so say so.
  assert.match(source("src/components/notifications/location-preferences.tsx"), /navigator\.geolocation/);
  assert.match(privacy, /nearby gig alerts, we save your device&apos;s location until you turn them off/);
  assert.match(privacy, /Last updated: December 22, 2026/);
});

test("XP can't be spent, and the XP page says so", () => {
  assert.ok(!existsSync(root("src/lib/actions/rewards.ts")), "no action takes XP");
  const page = source("src/app/(app)/rewards/page.tsx").replace(/\s+/g, " ");
  assert.match(page, /you can&apos;t spend XP/);
  assert.match(page, /doesn&apos;t change where you&apos;re listed/);
  assert.doesNotMatch(page, /redeem|credit|cash/i);
  assert.doesNotMatch(source("src/components/onboarding/tour-overlay.tsx"), /redeem|credits/i);
});

test("the XP page lists every way to earn XP, and nothing that isn't given", () => {
  const { XP_ACTIONS } = load("src/lib/constants.ts");
  const page = source("src/app/(app)/rewards/page.tsx");
  const listed = [...page.matchAll(/XP_ACTIONS\.(\w+)/g)].map((m) => m[1]);
  assert.deepEqual([...listed].sort(), Object.keys(XP_ACTIONS).sort());
  // tests/xp-awards.test.cjs runs each of these against the real database function.
  for (const path of ["src/app/(app)/how-it-works/page.tsx", "src/components/onboarding/tour-overlay.tsx"]) {
    assert.match(source(path), /Earn XP when a gig you worked or hired for is finished, and for reviews/, path);
  }
});

test("plans list what they include, and the rest is in one Not available yet list", () => {
  const { GIGGER_PLANS, BUSINESS_PLANS, NOT_AVAILABLE_YET } = load("src/lib/plan-features.ts");
  const included = [...Object.values(GIGGER_PLANS), ...Object.values(BUSINESS_PLANS)].flat();
  const missing = [...NOT_AVAILABLE_YET.gigger, ...NOT_AVAILABLE_YET.business];
  for (const feature of ["Open Today posts", "Slow-day boosts", "Free instant payouts", "Yearly tax summary", "Dedicated account manager", "Custom branding", "ATS integration"]) {
    assert.ok(missing.includes(feature), `${feature} is listed as not available`);
  }
  for (const feature of missing) {
    assert.ok(!included.some((text) => text.toLowerCase().includes(feature.toLowerCase())), `no plan includes ${feature}`);
  }
  for (const built of ["Talent pool (save giggers)", "Analytics dashboard"]) assert.ok(BUSINESS_PLANS.business_growth.includes(built));

  const plans = source("src/app/(app)/subscription/page.tsx");
  assert.match(plans, /Not available yet/);
  assert.match(plans, /not part of any plan today/);
  for (const path of ["src/app/(app)/subscription/page.tsx", "src/app/(app)/business/page.tsx"]) {
    assert.match(source(path), /from "@\/lib\/plan-features"/, `${path} uses the shared list`);
  }
});

test("testimonials only come from the approved list; team members and milestones stay off until they exist", () => {
  const business = source("src/app/(app)/business/page.tsx");
  for (const page of [business, source("src/app/(app)/page.tsx")]) {
    // Every mention is the section component, so nobody can type a quote into a page.
    const rest = page.replace(/^import \{ TestimonialSection \}.*$/m, "").replace(/<TestimonialSection id="[a-z-]+" className="[^"]+" \/>/, "");
    assert.doesNotMatch(rest, /testimonial|what (businesses|members) say/i);
    assert.notEqual(rest, page);
  }
  const page = business;
  assert.doesNotMatch(page, /team members|milestone/i);
  // One gig takes one hire, so bulk hiring means several gigs.
  assert.doesNotMatch(page, /several spots/i);
});

test("company setup really uploads the logo, and says where the banner is added", () => {
  assert.match(source("src/app/(app)/business/setup/page.tsx"), /<LogoPicker url=\{logoUrl\}/);
  assert.match(source("src/components/business/logo-picker.tsx"), /useProfileImage\("business_logo", onChange\)/);
  assert.match(source("src/app/(app)/business/setup/page.tsx"), /add a banner in Settings/i);
  assert.match(source("src/app/(app)/settings/page.tsx"), /pictureKind="business_logo"/, "Settings really has the uploader");
});
