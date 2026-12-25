// What search engines and link previews get: which pages they may visit, one
// address per page, and nothing private in the sitemap.
const assert = require("node:assert/strict");
const { existsSync, readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const root = resolve(__dirname, "..");
const source = (path) => readFileSync(resolve(root, path), "utf8");
function load(path, overrides = {}) {
  const { outputText } = ts.transpileModule(source(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  const localRequire = (name) => overrides[name]
    ?? (name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`, overrides) : require(name));
  compileFunction(outputText, ["require", "exports", "process"])(localRequire, exports, process);
  return exports;
}

const seo = load("src/lib/seo.ts");
const { isProtectedPath } = load("src/lib/route-access.ts");

/** A stand-in database: `tables[name]` is that table's answer. Records the filters asked for. */
function fakeDatabase(tables) {
  const filters = [];
  const createClient = () => ({
    from(table) {
      const query = {
        select: (columns) => { filters.push([table, "select", columns]); return query; },
        eq: (column, value) => { filters.push([table, column, value]); return query; },
        order: () => query,
        limit: async () => tables[table],
      };
      return query;
    },
  });
  return { createClient, filters };
}

async function sitemapWith(tables) {
  const names = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"];
  const before = names.map((name) => process.env[name]);
  names.forEach((name) => { process.env[name] = "https://db.example"; });
  const { createClient, filters } = fakeDatabase(tables);
  const log = console.error;
  console.error = () => {};
  try {
    const entries = await load("src/app/sitemap.ts", { "@supabase/supabase-js": { createClient } }).default();
    return { urls: entries.map(({ url }) => url), filters };
  } finally {
    console.error = log;
    names.forEach((name, i) => { if (before[i] === undefined) delete process.env[name]; else process.env[name] = before[i]; });
  }
}

const TABLES = {
  nexgigs_jobs: { data: [{ id: "gig-1", updated_at: "2026-12-01" }], error: null },
  nexgigs_shop_items: { data: [{ id: "item-1", created_at: "2026-12-01" }], error: null },
  nexgigs_storefronts: { data: [{ slug: "a-shop", updated_at: "2026-12-01" }], error: null },
};

test("the sitemap lists live gigs, listings and storefronts, and no page that needs an account", async () => {
  const { urls, filters } = await sitemapWith(TABLES);
  for (const path of ["/", "/jobs/gig-1", "/shop/item-1", "/store/a-shop"]) assert.ok(urls.includes(`https://nexgigs.com${path}`), path);
  for (const url of urls) {
    assert.equal(isProtectedPath(new URL(url).pathname), false, url);
    assert.doesNotMatch(url, /\/profile\//, "member profiles stay out");
  }
  const asked = JSON.stringify(filters);
  assert.match(asked, /\["nexgigs_jobs","status","open"\]/);
  assert.match(asked, /\["nexgigs_shop_items","is_active",true\]/);
  assert.match(asked, /\["nexgigs_storefronts","status","published"\]/);
});

test("the pet waste page is in the sitemap only while the shop it sells for is published", async () => {
  const page = "https://nexgigs.com/services/pet-waste-removal";
  assert.equal((await sitemapWith(TABLES)).urls.includes(page), false);
  const published = { data: [{ slug: "pure-grounds", updated_at: "2026-12-01" }], error: null };
  assert.ok((await sitemapWith({ ...TABLES, nexgigs_storefronts: published })).urls.includes(page));
});

test("the sitemap still lists everything else when one query fails", async () => {
  const { urls } = await sitemapWith({ ...TABLES, nexgigs_jobs: { data: null, error: { code: "500" } } });
  assert.ok(urls.includes("https://nexgigs.com/founders"));
  assert.ok(urls.includes("https://nexgigs.com/shop/item-1"));
});

test("robots.txt points to the sitemap and blocks only pages that need an account", () => {
  const { rules, sitemap } = load("src/app/robots.ts").default();
  assert.equal(sitemap, "https://nexgigs.com/sitemap.xml");
  const blocked = (path) => rules.disallow.some((rule) => (rule.endsWith("$") ? path === rule.slice(0, -1) : path.startsWith(rule)));
  for (const path of ["/", "/shop", "/shop/123", "/shop/seller/123", "/jobs", "/jobs/123", "/store/a-shop", "/founders", "/how-it-works", "/signup"]) {
    assert.equal(blocked(path), false, path);
  }
  for (const path of ["/admin", "/messages", "/orders/1", "/jobs/post", "/shop/sell"]) assert.equal(blocked(path), true, path);
});

test("a page states its own address and a share picture that exists", () => {
  const meta = seo.pageMetadata({ title: "T", description: "D", path: "/jobs" });
  assert.equal(meta.alternates.canonical, "/jobs");
  assert.equal(meta.openGraph.url, "/jobs");
  assert.ok(existsSync(resolve(root, `public${meta.openGraph.images[0].url}`)));
  // Every page inherits the site-wide default, so it must not claim an address.
  const fallback = seo.pageMetadata({ title: "T", description: "D" });
  assert.equal("alternates" in fallback, false);
  assert.equal("url" in fallback.openGraph, false);
});

test("pages under /shop and /jobs don't inherit their parent's address", () => {
  for (const path of ["src/app/(app)/jobs/[id]/layout.tsx", "src/app/(app)/shop/[id]/layout.tsx", "src/app/(app)/shop/seller/[id]/layout.tsx"]) {
    assert.match(source(path), /path: `\/(jobs|shop|shop\/seller)\/\$\{params\.id\}`/, path);
  }
});

test("a member's text is cut at a word, and can't break out of structured data", () => {
  assert.equal(seo.summarize("  two\n lines ", "x"), "two lines");
  assert.equal(seo.summarize(" \n", "fallback"), "fallback");
  const long = seo.summarize("word ".repeat(80), "x");
  assert.ok(long.length <= 160 && long.endsWith("word…"), long);
  const script = seo.jsonLd({ name: "</script><script>alert(1)</script>" });
  assert.doesNotMatch(script, /</);
  assert.equal(JSON.parse(script).name, "</script><script>alert(1)</script>");
});
