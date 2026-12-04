// Email buttons open the site that sent the email. Before, every template
// hardcoded https://nexgigs.com, so on a preview (staging) the welcome,
// gig, message, account and Founding 100 buttons opened the live site, where
// the staging account doesn't exist. Owner: "Fix the email links first" (Dec 3).
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve, dirname } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const root = (path) => resolve(__dirname, "..", path);
const source = (path) => readFileSync(root(path), "utf8");

function load(relativePath) {
  const { outputText } = ts.transpileModule(source(relativePath), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  const here = dirname(relativePath);
  const localRequire = (name) => name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`)
    : name.startsWith("./") ? load(`${here}/${name.slice(2)}.ts`)
    : require(name);
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

const { siteUrl, LIVE_SITE_URL } = load("src/lib/site-url.ts");

test("production and local runs link to nexgigs.com", () => {
  assert.equal(LIVE_SITE_URL, "https://nexgigs.com");
  assert.equal(siteUrl({ VERCEL_ENV: "production", VERCEL_URL: "nexgigs-abc.vercel.app" }), LIVE_SITE_URL);
  assert.equal(siteUrl({}), LIVE_SITE_URL);
  assert.equal(siteUrl({ VERCEL_ENV: "development" }), LIVE_SITE_URL);
});

test("a preview links to its branch address, which follows every push", () => {
  assert.equal(
    siteUrl({ VERCEL_ENV: "preview", VERCEL_BRANCH_URL: "nexgigs-git-fix-x.vercel.app", VERCEL_URL: "nexgigs-abc.vercel.app" }),
    "https://nexgigs-git-fix-x.vercel.app",
  );
  assert.equal(siteUrl({ VERCEL_ENV: "preview", VERCEL_URL: "nexgigs-abc.vercel.app" }), "https://nexgigs-abc.vercel.app");
  assert.equal(siteUrl({ VERCEL_ENV: "preview" }), LIVE_SITE_URL, "no address known: fall back to the live site");
});

test("a malformed preview host is ignored", () => {
  for (const bad of ["evil.com/path", "a b.vercel.app", "user@host", "host:99999x", "https://already.vercel.app"]) {
    assert.equal(siteUrl({ VERCEL_ENV: "preview", VERCEL_BRANCH_URL: bad }), LIVE_SITE_URL, bad);
  }
});

test("no email template hardcodes the live site", () => {
  for (const file of ["base", "templates", "account", "founders"].map((n) => `src/lib/emails/${n}.ts`).concat("src/lib/admin-notify.ts")) {
    const text = source(file);
    assert.doesNotMatch(text, /["`]https:\/\/nexgigs\.com/, file);
    assert.match(text, /siteUrl\(\)/, file);
  }
});

test("a preview's welcome email points at the preview", () => {
  const saved = { ...process.env };
  try {
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_BRANCH_URL = "nexgigs-git-fix-x.vercel.app";
    const { welcomeEmail } = load("src/lib/emails/templates.ts");
    const { html } = welcomeEmail("Ada");
    assert.match(html, /href="https:\/\/nexgigs-git-fix-x\.vercel\.app\/dashboard"/);
    assert.doesNotMatch(html, /href="https:\/\/nexgigs\.com/);
  } finally {
    process.env = saved;
  }
});
