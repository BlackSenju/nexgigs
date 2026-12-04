// Server-action tests for storefront publishing and public lookup, with a
// recording Supabase double. Database rules are covered separately in
// storefront-moderation.test.cjs.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

function load(relativePath, resolveImport) {
  const file = resolve(__dirname, "..", relativePath);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports", "process", "console"])(
    resolveImport, exports, process, { ...console, error() {} },
  );
  return exports;
}

const slugHelpers = load("src/lib/storefront-slug.ts", require);
const safeErrors = load("src/lib/safe-error.ts", require);
const OWNER = "owner-id";

function storefront(overrides = {}) {
  return {
    id: "sf-1", user_id: OWNER, slug: "oak-soap", status: "draft",
    tagline: "Small-batch soap", about_html: "<p>Made in Oak Creek.</p>",
    sections: ["hero", "packages"], brand_color: "#ff4d00", accent_color: null,
    ...overrides,
  };
}

/**
 * Minimal PostgREST-style builder. `rows[table]` supplies what reads return;
 * every call is recorded so tests can assert on filters and writes.
 */
function setup({
  user = { id: OWNER }, own = storefront(), bySlug = null, resolved = null, items = [], historyOwner = null,
} = {}) {
  const calls = [];
  function builder(table) {
    const call = { table, filters: {}, op: "select", patch: null };
    calls.push(call);
    const result = () => {
      if (table === "nexgigs_storefronts") {
        if (call.op === "update") return { data: { ...own, ...call.patch }, error: null };
        if (call.filters.user_id) return { data: own, error: null };
        if (call.filters.slug) {
          const match = bySlug && bySlug.slug === call.filters.slug &&
            (!call.filters.status || bySlug.status === call.filters.status);
          return { data: match ? bySlug : null, error: null };
        }
      }
      if (table === "nexgigs_storefront_slug_history") {
        return { data: historyOwner ? { storefront_id: historyOwner } : null, error: null };
      }
      if (table === "nexgigs_profiles") return { data: { business_name: "Oak Soap Co" }, error: null };
      if (table === "nexgigs_shop_items") return { data: items, error: null };
      return { data: null, error: null };
    };
    const chain = {
      select() { return chain; },
      eq(name, value) { call.filters[name] = value; return chain; },
      order() { return chain; },
      limit() { return chain; },
      update(patch) { call.op = "update"; call.patch = patch; return chain; },
      async maybeSingle() { return result(); },
      async single() { return result(); },
      then(onFulfilled, onRejected) { return Promise.resolve(result()).then(onFulfilled, onRejected); },
    };
    return chain;
  }
  const supabase = {
    auth: { getUser: async () => ({ data: { user } }) },
    from: builder,
    async rpc(name, args) {
      calls.push({ rpc: name, args });
      return { data: resolved, error: null };
    },
  };
  const actions = load("src/lib/actions/storefronts.ts", (name) => {
    if (name === "@/lib/supabase/server") return { createClient: () => supabase };
    if (name === "@/lib/supabase/admin") return { createAdminClient: () => supabase };
    if (name === "@/lib/audit") return { logAuditEvent: async () => null };
    if (name === "@/lib/discord") return { notifyDiscord: async () => null };
    if (name === "@/lib/storefront-slug") return slugHelpers;
    if (name === "@/lib/safe-error") return safeErrors;
    return require(name);
  });
  return { actions, calls };
}

test("a free seller can publish a complete storefront without a paid plan", async () => {
  const { actions, calls } = setup();
  const result = await actions.publishStorefront();
  assert.equal(result.error, undefined);
  assert.equal(result.storefront.status, "published");
  assert.ok(!calls.some((c) => c.table === "nexgigs_subscriptions"), "no plan lookup");
  const write = calls.find((c) => c.op === "update");
  assert.equal(write.filters.user_id, OWNER, "writes are scoped to the caller");
});

test("publishing explains what's missing and never touches a suspended store", async () => {
  for (const [own, message] of [
    [storefront({ tagline: "  " }), /Add a tagline before publishing/],
    [storefront({ tagline: null, about_html: null }), /Add a tagline and an about section/],
    [storefront({ status: "suspended" }), /under review/],
  ]) {
    const { actions, calls } = setup({ own });
    const result = await actions.publishStorefront();
    assert.match(result.error, message);
    assert.ok(!calls.some((c) => c.op === "update"));
  }

  const { actions, calls } = setup({ own: storefront({ status: "suspended" }) });
  assert.match((await actions.unpublishStorefront()).error, /under review/);
  assert.ok(!calls.some((c) => c.op === "update"));

  assert.equal((await setup({ user: null }).actions.publishStorefront()).error, "Not authenticated");
});

test("the public page only loads published stores", async () => {
  const draft = storefront({ status: "draft" });
  const { actions, calls } = setup({ bySlug: draft });
  const { view, redirectTo } = await actions.getStorefrontPublicView("oak-soap");
  assert.equal(view, null);
  assert.equal(redirectTo, undefined);
  assert.equal(calls.find((c) => c.filters.slug).filters.status, "published");

  const live = setup({ bySlug: storefront({ status: "published" }), items: [
    { id: "i1", title: "Lavender bar", description: null, image_url: null, price: "8.00", listing_type: "product", recurring_interval: null },
  ] });
  const loaded = await live.actions.getStorefrontPublicView("oak-soap");
  assert.equal(loaded.view.businessName, "Oak Soap Co");
  assert.deepEqual(loaded.view.packages.map((p) => [p.title, p.price]), [["Lavender bar", 8]]);
  const catalog = live.calls.find((c) => c.table === "nexgigs_shop_items");
  assert.deepEqual(catalog.filters, { seller_id: OWNER, is_active: true });
});

test("old store URLs redirect to the current slug", async () => {
  const { actions, calls } = setup({ resolved: "oak-creek-soap" });
  const { view, redirectTo } = await actions.getStorefrontPublicView("oak-soap");
  assert.equal(view, null);
  assert.equal(redirectTo, "oak-creek-soap");
  assert.deepEqual(calls.find((c) => c.rpc).args, { p_slug: "oak-soap" });

  const none = await setup({ resolved: null }).actions.getStorefrontPublicView("oak-soap");
  assert.deepEqual(none, { view: null });

  // Invalid slugs are rejected before any database call.
  const bad = setup();
  assert.ok((await bad.actions.getStorefrontPublicView("Not A Slug!")).error);
  assert.equal(bad.calls.length, 0);
});

test("old slugs stay reserved for their store, which can switch back to them", async () => {
  // The caller's own store is "sf-1" (see storefront()).
  for (const [historyOwner, available] of [["sf-1", true], ["sf-other", false], [null, true]]) {
    const { actions } = setup({ historyOwner });
    const result = await actions.checkSlugAvailable("old-name");
    assert.equal(result.available, available, `old slug held by ${historyOwner}`);
  }
});

test("owners preview their own storefront in any status", async () => {
  const { actions } = setup({ own: storefront({ status: "suspended" }) });
  const { view } = await actions.getMyStorefrontPreview();
  assert.equal(view.storefront.status, "suspended");
});
