// Founding 100 rules and emails. Run: node --test tests/founders.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const SRC = path.join(__dirname, "..", "src");
const cache = new Map();

/** Loads a TypeScript module from src/, resolving "@/" and relative imports to other src files. */
function load(file) {
  const full = path.resolve(file);
  if (cache.has(full)) return cache.get(full).exports;
  const source = fs.readFileSync(full, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const mod = { exports: {} };
  cache.set(full, mod);
  const localRequire = (spec) => {
    let target = null;
    if (spec.startsWith("@/")) target = path.join(SRC, spec.slice(2));
    else if (spec.startsWith(".")) target = path.join(path.dirname(full), spec);
    if (!target) return require(spec);
    for (const ext of [".ts", ".tsx", "/index.ts"]) {
      if (fs.existsSync(target + ext)) return load(target + ext);
    }
    return require(target);
  };
  new Function("require", "module", "exports", outputText)(localRequire, mod, mod.exports);
  return mod.exports;
}

const founders = load(path.join(SRC, "lib", "founders.ts"));
const emails = load(path.join(SRC, "lib", "emails", "founders.ts"));

const valid = {
  firstName: "Tasha", email: "Tasha@Example.com ", zipCode: "53206", offers: "sell",
  device: "android", consent: true,
};

test("launch area is Milwaukee zips 530-532", () => {
  assert.equal(founders.isLaunchAreaZip("53206"), true);
  assert.equal(founders.isLaunchAreaZip("53154"), true);
  assert.equal(founders.isLaunchAreaZip("53202"), true);
  assert.equal(founders.isLaunchAreaZip("53301"), false);
  assert.equal(founders.isLaunchAreaZip("60601"), false);
});

test("invite codes are 8 easy-to-read characters", () => {
  const code = founders.makeReferralCode(new Uint8Array([0, 1, 2, 3, 31, 32, 200, 255]));
  assert.equal(code.length, 8);
  assert.match(code, /^[A-Z2-9]{8}$/);
  assert.doesNotMatch(code, /[IO01]/);
  assert.equal(founders.isReferralCode(code), true);
  assert.equal(founders.isReferralCode("abcdefgh"), false);
  assert.equal(founders.isReferralCode("ABCD"), false);
  assert.throws(() => founders.makeReferralCode(new Uint8Array(4)));
});

test("instagram handles are cleaned up", () => {
  assert.equal(founders.normalizeInstagram("@shop.name"), "shop.name");
  assert.equal(founders.normalizeInstagram("https://www.instagram.com/shop.name/?hl=en"), "shop.name");
  assert.equal(founders.normalizeInstagram("  shop_name "), "shop_name");
});

test("a good sign-up passes and the email is lowercased", () => {
  const parsed = founders.founderSignupSchema.safeParse({ ...valid, instagram: "@Tasha.Bakes", businessName: "", ref: "abcdefgh" });
  assert.equal(parsed.success, true);
  assert.equal(parsed.data.email, "tasha@example.com");
  assert.equal(parsed.data.instagram, "Tasha.Bakes");
  assert.equal(parsed.data.businessName, undefined);
  assert.equal(parsed.data.ref, "ABCDEFGH");
});

test("sign-up errors are plain sentences", () => {
  const issue = (input) => founders.founderSignupSchema.safeParse(input).error?.issues[0]?.message;
  assert.equal(issue({ ...valid, consent: false }), "Tick the box so we can email you about the launch");
  assert.equal(issue({ ...valid, zipCode: "5320" }), "Enter a 5-digit zip code");
  assert.equal(issue({ ...valid, offers: undefined }), "Choose what you'd do on NexGigs");
  assert.equal(issue({ ...valid, device: undefined }), "Choose your phone");
  assert.equal(issue({ ...valid, email: "nope" }), "Enter a valid email");
  assert.equal(issue({ ...valid, firstName: undefined }), "Enter your first name");
  assert.equal(issue({ ...valid, instagram: "bad handle!" }), "That doesn't look like an Instagram handle");
  assert.equal(issue({ ...valid, playEmail: "not-an-email" }), "Enter the Google account email you use on Google Play");
});

test("standing: first 100 in the area are founders, then waitlist", () => {
  assert.equal(founders.founderStanding(1, true), "founder");
  assert.equal(founders.founderStanding(100, true), "founder");
  assert.equal(founders.founderStanding(101, true), "waitlist_full");
  assert.equal(founders.founderStanding(3, false), "waitlist_area");
});

test("Play opt-in link points at the NexGigs app", () => {
  assert.equal(founders.PLAY_OPT_IN_URL, "https://play.google.com/apps/testing/com.nexgigs.app");
  assert.equal(founders.PLAY_TESTERS_NEEDED, 12);
  assert.equal(founders.PLAY_TESTER_GROUP_URL, "https://groups.google.com/g/nexgigs-testers");
});

// A fresh made-up id each run (the "stop emails" link carries one).
const MANAGE_ID = require("node:crypto").randomUUID();

test("welcome email for a founder lists perks, the Android note and the invite link", () => {
  const { subject, html } = emails.founderWelcomeEmail({
    firstName: "<Tasha>", standing: "founder", position: 7, device: "android", referralCode: "ABCDEFGH", manageToken: MANAGE_ID,
  });
  assert.equal(subject, "You're NexGigs founder #7");
  assert.match(html, /&lt;Tasha&gt;/);
  assert.doesNotMatch(html, /<Tasha>/);
  for (const perk of founders.FOUNDER_PERKS) assert.ok(html.includes(perk.replace(/'/g, "&#39;")) || html.includes(perk), perk);
  assert.match(html, /Google Play/);
  assert.ok(html.includes(founders.PLAY_TESTER_GROUP_URL), "asks Android founders to join the testers group");
  assert.match(html, /founders\?ref=ABCDEFGH/);
  assert.match(html, new RegExp(`founders/leave\\?t=${MANAGE_ID}`));
  assert.doesNotMatch(html, /escrow/i);
});

test("welcome email outside the area is a waitlist note without perks or the Android promise", () => {
  const { subject, html } = emails.founderWelcomeEmail({
    firstName: "Sam", standing: "waitlist_area", position: 2, device: "android", referralCode: "ABCDEFGH", manageToken: MANAGE_ID,
  });
  assert.equal(subject, "You're on the NexGigs list");
  assert.doesNotMatch(html, /Founding member badge/);
  assert.doesNotMatch(html, /add your Google account/);
  assert.ok(!html.includes(founders.PLAY_TESTER_GROUP_URL), "no group link outside the launch area");
});

test("welcome email on iPhone has no Google Play group link", () => {
  const { html } = emails.founderWelcomeEmail({
    firstName: "Ana", standing: "founder", position: 3, device: "iphone", referralCode: "ABCDEFGH", manageToken: MANAGE_ID,
  });
  assert.ok(!html.includes(founders.PLAY_TESTER_GROUP_URL));
});

test("Play invite email names the Google account and links the opt-in page", () => {
  const { subject, html } = emails.founderPlayInviteEmail({ firstName: "Tasha", playEmail: "tasha.play@gmail.com", manageToken: MANAGE_ID });
  assert.equal(subject, "Your NexGigs Android app is ready");
  assert.match(html, /tasha\.play@gmail\.com/);
  assert.ok(html.includes(founders.PLAY_OPT_IN_URL));
  assert.ok(html.includes(founders.PLAY_TESTER_GROUP_URL), "step 1 is joining the testers group");
  assert.ok(html.indexOf(founders.PLAY_TESTER_GROUP_URL) < html.indexOf("Become a tester"), "join the group before opting in");
  assert.doesNotMatch(html, /We added/);
  assert.match(html, /Become a tester/);
  assert.match(html, /14 days/);
});
