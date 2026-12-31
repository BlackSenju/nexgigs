// Profile banners, business logo and banner, and uploaded shop images: the
// migration in PGlite (who may point a picture where), the upload actions with
// a fake Supabase client, the crop sizes, and the pages that show them.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test, before } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const root = (path) => resolve(__dirname, "..", path);

function load(relativePath, overrides = {}, cache = new Map()) {
  if (cache.has(relativePath)) return cache.get(relativePath);
  const { outputText } = ts.transpileModule(readFileSync(root(relativePath), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  cache.set(relativePath, exports);
  const localRequire = (name) => overrides[name]
    ?? (name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`, overrides, cache) : require(name));
  compileFunction(outputText, ["require", "exports"])(localRequire, exports);
  return exports;
}

const ME = "a0000000-0000-4000-8000-000000000001";
const THEM = "b0000000-0000-4000-8000-000000000002";
const BASE = "https://abcd.supabase.co";
const own = (who, name = "banner-1.webp") => `${BASE}/storage/v1/object/public/avatars/${who}/${name}`;

// ── The migration ──────────────────────────────────────────────────────────

const MIGRATION = readFileSync(root("supabase/migrations/20261210000000_profile_and_shop_images.sql"), "utf8");
const GALLERY_MIGRATION = readFileSync(root("supabase/migrations/20261211000000_shop_photo_gallery.sql"), "utf8");

const SETUP = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

  create table public.nexgigs_profiles (
    id uuid primary key, first_name text, bio text,
    avatar_url text, business_name text, business_logo_url text
  );
  create table public.nexgigs_storefronts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null unique references public.nexgigs_profiles(id),
    hero_image_url text,
    logo_kind text not null default 'icon' check (logo_kind in ('icon', 'image')),
    logo_value text,
    photo_gallery text[]
  );
  alter table public.nexgigs_profiles enable row level security;
  alter table public.nexgigs_storefronts enable row level security;
  create policy "Profiles publicly readable" on public.nexgigs_profiles for select using (true);
  create policy "Users manage own profile" on public.nexgigs_profiles for all using (auth.uid() = id);
  create policy storefront_owner_all on public.nexgigs_storefronts for all
    using (auth.uid() = user_id) with check (auth.uid() = user_id);
  grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
  -- As 20261206000000 left it: profile columns are private unless granted.
  revoke select on public.nexgigs_profiles from anon, authenticated;
  grant select (id, first_name, bio, avatar_url, business_name, business_logo_url)
    on public.nexgigs_profiles to anon, authenticated;

  insert into public.nexgigs_profiles (id, first_name, avatar_url) values
    ('${ME}', 'Mo', 'https://lh3.googleusercontent.com/a/photo'),
    ('${THEM}', 'Tia', null);
  insert into public.nexgigs_storefronts (user_id, hero_image_url, logo_kind, logo_value, photo_gallery) values
    ('${ME}', 'https://old.example.com/hero.jpg', 'icon', 'Heart',
     array['https://old.example.com/a.jpg', 'https://old.example.com/b.jpg']);
`;

let db;
before(async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
  await db.exec(SETUP);
  await db.exec(MIGRATION);
  await db.exec(MIGRATION); // safe to run twice
  await db.exec(GALLERY_MIGRATION);
  await db.exec(GALLERY_MIGRATION);
});

// A member's token names the project that issued it, as Supabase's do.
async function as(role, userId, sql, params, iss = `${BASE}/auth/v1`) {
  const claims = JSON.stringify(userId ? { role, sub: userId, ...(iss ? { iss } : {}) } : { role });
  await db.exec(`reset role; select set_config('request.jwt.claims', '${claims}', false); set role ${role};`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
  }
}
const member = (sql, params) => as("authenticated", ME, sql, params);
const REFUSED = /Upload the image through NexGigs/;

test("a member can point their pictures only at files in their own folder", async () => {
  for (const column of ["banner_url", "business_banner_url", "business_logo_url", "avatar_url"]) {
    await member(`update public.nexgigs_profiles set ${column} = $1 where id = $2`, [own(ME, `${column}-9.webp`), ME]);
    for (const bad of [
      "https://tracker.example.com/pixel.gif",
      own(THEM),
      `${own(ME)}?x=1`,
      `${BASE}/storage/v1/object/public/avatars/${ME}/../${THEM}/banner-1.webp`,
      `${BASE}/storage/v1/object/public/portfolio/${ME}/banner-1.webp`,
      `http://abcd.supabase.co/storage/v1/object/public/avatars/${ME}/banner-1.webp`,
      `${own(ME, "banner-1.svg")}`,
      // The right path on somebody else's server, or another Supabase project.
      `https://evil.example/storage/v1/object/public/avatars/${ME}/banner-1.webp`,
      `https://other.supabase.co/storage/v1/object/public/avatars/${ME}/banner-1.webp`,
    ]) {
      await assert.rejects(member(`update public.nexgigs_profiles set ${column} = $1 where id = $2`, [bad, ME]), REFUSED, `${column} = ${bad}`);
    }
  }
  // With no issuer to compare against, even a real link is refused.
  await assert.rejects(
    as("authenticated", ME, "update public.nexgigs_profiles set banner_url = $1 where id = $2", [own(ME), ME], null), REFUSED);
  // Clearing a picture is always fine.
  await member("update public.nexgigs_profiles set banner_url = null where id = $1", [ME]);
});

test("pictures saved before, and the server's own writes, are not checked", async () => {
  await as("service_role", null, "update public.nexgigs_profiles set avatar_url = 'https://lh3.googleusercontent.com/a/new' where id = $1", [ME]);
  // Editing the bio leaves the Google photo as it is.
  await member("update public.nexgigs_profiles set bio = 'Hi' where id = $1", [ME]);
  const { rows } = await as("service_role", null, "select avatar_url, bio from public.nexgigs_profiles where id = $1", [ME]);
  assert.deepEqual(rows[0], { avatar_url: "https://lh3.googleusercontent.com/a/new", bio: "Hi" });
});

test("the banner columns are public, like the photo", async () => {
  await as("service_role", null, "update public.nexgigs_profiles set banner_url = $1, business_banner_url = $1 where id = $2", [own(ME), ME]);
  const { rows } = await as("anon", null, "select banner_url, business_banner_url from public.nexgigs_profiles where id = $1", [ME]);
  assert.deepEqual(rows[0], { banner_url: own(ME), business_banner_url: own(ME) });
});

test("a shop's banner and logo picture follow the same rule; an icon name is not a link", async () => {
  const shop = (sql, params) => member(sql, params);
  // The pasted link from before stays while other things change.
  await shop("update public.nexgigs_storefronts set logo_value = 'Star' where user_id = $1", [ME]);
  await shop("update public.nexgigs_storefronts set hero_image_url = $1 where user_id = $2", [own(ME, "shop_hero-2.webp"), ME]);
  await assert.rejects(shop("update public.nexgigs_storefronts set hero_image_url = 'https://evil.example.com/h.jpg' where user_id = $1", [ME]), REFUSED);
  // Switching to a picture logo while the value is still an icon name is refused.
  await assert.rejects(shop("update public.nexgigs_storefronts set logo_kind = 'image' where user_id = $1", [ME]), REFUSED);
  await shop("update public.nexgigs_storefronts set logo_kind = 'image', logo_value = $1 where user_id = $2", [own(ME, "shop_logo-3.webp"), ME]);
  await assert.rejects(shop("update public.nexgigs_storefronts set logo_value = $1 where user_id = $2", [own(THEM, "shop_logo-3.webp"), ME]), REFUSED);
  await shop("update public.nexgigs_storefronts set logo_kind = 'icon', logo_value = 'Heart' where user_id = $1", [ME]);
});

test("shop photos must be the owner's own uploads, twelve at most; old pasted ones stay until removed", async () => {
  const gallery = (photos) => member("update public.nexgigs_storefronts set photo_gallery = $1 where user_id = $2", [photos, ME]);
  const saved = async () => (await as("service_role", null,
    "select photo_gallery from public.nexgigs_storefronts where user_id = $1", [ME])).rows[0].photo_gallery;
  const OLD_A = "https://old.example.com/a.jpg";

  // Editing something else, or dropping one of the old pasted photos, leaves the rest alone.
  await member("update public.nexgigs_storefronts set logo_value = 'Star' where user_id = $1", [ME]);
  await gallery([OLD_A]);
  // An upload can be added next to an old one; a link from anywhere else cannot.
  await gallery([OLD_A, own(ME, "shop_photo-1.webp")]);
  for (const bad of ["https://tracker.example.com/p.gif", own(THEM, "shop_photo-1.webp"), null]) {
    await assert.rejects(gallery([OLD_A, own(ME, "shop_photo-1.webp"), bad]), REFUSED, String(bad));
  }
  // Putting back an old pasted photo once it's gone counts as adding it.
  await assert.rejects(gallery([OLD_A, own(ME, "shop_photo-1.webp"), "https://old.example.com/b.jpg"]), REFUSED);
  const twelve = Array.from({ length: 12 }, (_, i) => own(ME, `shop_photo-${i}.webp`));
  await gallery(twelve);
  await assert.rejects(gallery([...twelve, own(ME, "shop_photo-99.webp")]), REFUSED);
  assert.equal((await saved()).length, 12);
  await gallery(null);
  assert.equal(await saved(), null);
});

// ── Sizes and links ──────────────────────────────────────────────────────────

const images = load("src/lib/profile-images.ts");
const crop = load("src/lib/image-crop.ts");

test("banners are saved 3:1 and photos square, never larger than what was picked", () => {
  assert.deepEqual(images.outputSize("banner"), { width: 1500, height: 500 });
  assert.deepEqual(images.outputSize("avatar"), { width: 512, height: 512 });
  assert.deepEqual(images.outputSize("shop_photo"), { width: 1080, height: 1080 });
  assert.equal(images.MAX_SHOP_PHOTOS, 12);
  assert.deepEqual(crop.savedSize("banner", { x: 0, y: 0, width: 3000, height: 1000 }), { width: 1500, height: 500 });
  assert.deepEqual(crop.savedSize("shop_hero", { x: 10, y: 10, width: 600, height: 200 }), { width: 600, height: 200 });
  assert.deepEqual(crop.savedSize("business_logo", { x: 0, y: 0, width: 300.4, height: 300.4 }), { width: 300, height: 300 });
});

test("only this app's own storage links are shown as banners", () => {
  assert.equal(images.hostedImage(own(ME), BASE), own(ME));
  assert.equal(images.hostedImage(own(ME), `${BASE}/`), own(ME));
  assert.equal(images.hostedImage("https://tracker.example.com/p.gif", BASE), null);
  assert.equal(images.hostedImage(`${BASE}.evil.com/storage/v1/object/public/a.png`, BASE), null);
  assert.equal(images.hostedImage(`${BASE}/storage/v1/object/public/avatars/../x.png`, BASE), null);
  assert.equal(images.hostedImage(null, BASE), null);
  assert.equal(images.hostedImage(own(ME), undefined), null);
  assert.equal(images.isImageKind("banner"), true);
  assert.equal(images.isImageKind("toString"), false);
});

// ── The upload actions ──────────────────────────────────────────────────────

function actions({ user = { id: ME }, files = [], saved = { id: ME }, saveError = null, uploadError = null, shop = { photo_gallery: null } } = {}) {
  const calls = { uploads: [], removes: [], updates: [], audits: [], revalidated: [] };
  const bucket = (name) => ({
    upload: async (path, file, options) => { calls.uploads.push({ bucket: name, path, type: file.type, options }); return { error: uploadError }; },
    getPublicUrl: (path) => ({ data: { publicUrl: `${BASE}/storage/v1/object/public/${name}/${path}` } }),
    list: async () => ({ data: files.map((fileName) => ({ name: fileName })), error: null }),
    remove: async (paths) => { calls.removes.push(paths); return { error: null }; },
  });
  const client = {
    auth: { getUser: async () => ({ data: { user } }) },
    storage: { from: bucket },
    from: (table) => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: shop, error: null }) }),
      }),
      update: (patch) => ({
        eq: (column, value) => ({
          select: () => ({
            maybeSingle: async () => { calls.updates.push({ table, patch, column, value }); return { data: saved, error: saveError }; },
          }),
        }),
      }),
    }),
  };
  const mod = load("src/lib/actions/profile-images.ts", {
    "@/lib/supabase/server": { createClient: () => client },
    "@/lib/audit": { logAuditEvent: async (...args) => { calls.audits.push(args); } },
    "@/lib/safe-error": { safeError: (_scope, _error, message) => message },
    "next/cache": { revalidatePath: (path) => { calls.revalidated.push(path); } },
  });
  return { ...mod, calls };
}

function form(kind, { type = "image/webp", size = 1000 } = {}) {
  const data = new FormData();
  if (kind !== undefined) data.append("kind", kind);
  data.append("file", new File([new Uint8Array(size)], "x", { type }));
  return data;
}

test("a photo is saved under a new name in the member's folder, and the old ones are cleared away", async () => {
  const a = actions({ files: ["avatar.jpg", "avatar-100.webp", "banner-5.webp", "business_banner-7.webp"] });
  const result = await a.uploadProfileImage(form("avatar"));
  assert.equal(a.calls.uploads.length, 1);
  const [{ bucket, path, type, options }] = a.calls.uploads;
  assert.equal(bucket, "avatars");
  assert.match(path, new RegExp(`^${ME}/avatar-\\d+\\.webp$`));
  assert.equal(type, "image/webp");
  assert.equal(options.upsert, false);
  assert.equal(result.url, `${BASE}/storage/v1/object/public/avatars/${path}`);
  assert.deepEqual(a.calls.updates, [{ table: "nexgigs_profiles", patch: { avatar_url: result.url }, column: "id", value: ME }]);
  assert.deepEqual(a.calls.removes, [[`${ME}/avatar.jpg`, `${ME}/avatar-100.webp`]]);
  assert.equal(a.calls.audits.length, 1);
});

test("each kind of picture goes to its own place", async () => {
  const cases = {
    banner: ["nexgigs_profiles", (url) => ({ banner_url: url })],
    business_logo: ["nexgigs_profiles", (url) => ({ business_logo_url: url })],
    business_banner: ["nexgigs_profiles", (url) => ({ business_banner_url: url })],
    shop_hero: ["nexgigs_storefronts", (url) => ({ hero_image_url: url })],
    shop_logo: ["nexgigs_storefronts", (url) => ({ logo_kind: "image", logo_value: url })],
  };
  for (const [kind, [table, patch]] of Object.entries(cases)) {
    const a = actions();
    const { url } = await a.uploadProfileImage(form(kind, { type: "image/jpeg" }));
    assert.match(url, new RegExp(`/avatars/${ME}/${kind}-\\d+\\.jpg$`), kind);
    assert.deepEqual(a.calls.updates[0].table, table, kind);
    assert.deepEqual(a.calls.updates[0].patch, patch(url), kind);
    assert.equal(a.calls.updates[0].column, table === "nexgigs_profiles" ? "id" : "user_id", kind);
  }
});

test("bad uploads never reach storage", async () => {
  for (const [data, message] of [
    [form("cover"), /which picture/],
    [form(undefined), /which picture/],
    [form("banner", { type: "image/svg+xml" }), /JPEG, PNG, WebP or GIF/],
    [form("banner", { type: "text/html" }), /JPEG, PNG, WebP or GIF/],
    [form("banner", { size: 5 * 1024 * 1024 + 1 }), /under 5 MB/],
    [form("banner", { size: 0 }), /Choose an image/],
  ]) {
    const a = actions();
    assert.match((await a.uploadProfileImage(data)).error, message);
    assert.equal(a.calls.uploads.length, 0);
  }
  const signedOut = actions({ user: null });
  assert.match((await signedOut.uploadProfileImage(form("banner"))).error, /Sign in/);
  assert.equal(signedOut.calls.uploads.length, 0);
});

test("when the picture can't be saved, the uploaded file is deleted again", async () => {
  const noShop = actions({ saved: null });
  assert.match((await noShop.uploadProfileImage(form("shop_hero"))).error, /Set up your shop/);
  assert.equal(noShop.calls.removes.length, 1);
  assert.deepEqual(noShop.calls.removes[0], [noShop.calls.uploads[0].path]);

  const refused = actions({ saved: null, saveError: { code: "22023", message: "Upload the image through NexGigs" } });
  assert.equal((await refused.uploadProfileImage(form("banner"))).error, "The upload didn't go through. Please try again.");
  assert.deepEqual(refused.calls.removes, [[refused.calls.uploads[0].path]]);

  const storageDown = actions({ uploadError: { message: "boom" } });
  assert.ok((await storageDown.uploadProfileImage(form("banner"))).error);
  assert.equal(storageDown.calls.updates.length, 0);
});

test("removing a picture clears it and deletes its files; a shop logo goes back to an icon", async () => {
  const a = actions({ files: ["shop_logo-1.webp", "shop_hero-2.webp"] });
  assert.deepEqual(await a.removeProfileImage("shop_logo"), { url: null });
  assert.deepEqual(a.calls.updates[0].patch, { logo_kind: "icon", logo_value: null });
  assert.deepEqual(a.calls.removes, [[`${ME}/shop_logo-1.webp`]]);

  const banner = actions({ files: ["banner-1.webp", "business_banner-2.webp"] });
  await banner.removeProfileImage("banner");
  assert.deepEqual(banner.calls.updates[0].patch, { banner_url: null });
  assert.deepEqual(banner.calls.removes, [[`${ME}/banner-1.webp`]]);
  assert.match((await banner.removeProfileImage("planet")).error, /which picture/);
});

test("a shop photo is added to the end of the gallery and nothing else is deleted", async () => {
  const a = actions({ shop: { photo_gallery: [own(ME, "shop_photo-1.webp")] }, files: ["shop_photo-1.webp"] });
  const { url, error } = await a.addShopPhoto(form("shop_photo"));
  assert.equal(error, undefined);
  assert.match(a.calls.uploads[0].path, new RegExp(`^${ME}/shop_photo-\\d+\\.webp$`));
  assert.equal(url, `${BASE}/storage/v1/object/public/avatars/${a.calls.uploads[0].path}`);
  assert.deepEqual(a.calls.updates, [{
    table: "nexgigs_storefronts", patch: { photo_gallery: [own(ME, "shop_photo-1.webp"), url] }, column: "user_id", value: ME,
  }]);
  assert.deepEqual(a.calls.removes, []);
  assert.equal(a.calls.audits.length, 1);
});

test("a full gallery, a missing shop or a bad file stops a shop photo before it is uploaded", async () => {
  const full = actions({ shop: { photo_gallery: Array.from({ length: 12 }, (_, i) => own(ME, `shop_photo-${i}.webp`)) } });
  assert.match((await full.addShopPhoto(form("shop_photo"))).error, /up to 12 photos/);
  const noShop = actions({ shop: null });
  assert.match((await noShop.addShopPhoto(form("shop_photo"))).error, /Set up your shop/);
  const svg = actions();
  assert.match((await svg.addShopPhoto(form("shop_photo", { type: "image/svg+xml" }))).error, /JPEG, PNG, WebP or GIF/);
  const signedOut = actions({ user: null });
  assert.match((await signedOut.addShopPhoto(form("shop_photo"))).error, /Sign in/);
  for (const a of [full, noShop, svg, signedOut]) assert.equal(a.calls.uploads.length, 0);
  // Gallery photos go through their own action, never the single-picture one.
  const single = actions();
  assert.match((await single.uploadProfileImage(form("shop_photo"))).error, /which picture/);
  assert.match((await single.removeProfileImage("shop_photo")).error, /which picture/);

  const refused = actions({ saved: null, saveError: { code: "22023", message: "Upload the image through NexGigs" } });
  assert.ok((await refused.addShopPhoto(form("shop_photo"))).error);
  assert.deepEqual(refused.calls.removes, [[refused.calls.uploads[0].path]]);
});

test("removing a shop photo takes it out of the gallery and deletes only the member's own file", async () => {
  const mine = own(ME, "shop_photo-5.webp");
  const pasted = "https://old.example.com/a.jpg";
  const a = actions({ shop: { photo_gallery: [pasted, mine] } });
  assert.deepEqual(await a.removeShopPhoto(mine), { photos: [pasted] });
  assert.deepEqual(a.calls.updates[0].patch, { photo_gallery: [pasted] });
  assert.deepEqual(a.calls.removes, [[`${ME}/shop_photo-5.webp`]]);

  const old = actions({ shop: { photo_gallery: [pasted, mine] } });
  assert.deepEqual(await old.removeShopPhoto(pasted), { photos: [mine] });
  assert.deepEqual(old.calls.removes, []);

  const last = actions({ shop: { photo_gallery: [mine] } });
  assert.deepEqual(await last.removeShopPhoto(mine), { photos: [] });
  assert.deepEqual(last.calls.updates[0].patch, { photo_gallery: null });

  const gone = actions({ shop: { photo_gallery: [mine] } });
  assert.match((await gone.removeShopPhoto(own(THEM, "shop_photo-5.webp"))).error, /already gone/);
  assert.equal(gone.calls.updates.length, 0);
});

// ── Where they show ──────────────────────────────────────────────────────────

test("the banner and pictures appear and can be changed everywhere they belong", () => {
  const read = (file) => readFileSync(root(file), "utf8");
  const pages = {
    // Profiles hand the banner to the shared header, which shows it only when one was uploaded.
    "src/app/(app)/profile/[id]/page.tsx": [/banner_url/, /bannerUrl=\{\(profile\.banner_url/],
    "src/app/(app)/profile/me/page.tsx": [/banner_url/, /bannerUrl=\{\(profile\.banner_url/],
    "src/components/profile/profile-header.tsx": [/<ProfileBanner url=\{bannerUrl\}/],
    "src/app/(app)/business/[id]/page.tsx": [/<ProfileBanner url=\{profile\.business_banner_url\}/, /<BusinessLogo url=\{profile\.business_logo_url\}/],
    "src/lib/actions/business.ts": [/business_banner_url/],
    "src/app/(app)/settings/page.tsx": [
      /banner_url, business_logo_url, business_banner_url/,
      /bannerKind="banner"[\s\S]*pictureKind="avatar"/,
      /bannerKind="business_banner"[\s\S]*pictureKind="business_logo"/,
    ],
    "src/components/onboarding/welcome-modal.tsx": [/step === "look"/, /bannerKind="banner"/],
    "src/app/(app)/dashboard/page.tsx": [/avatar_url, banner_url/, /bannerUrl=\{profile\?\.banner_url/],
    "src/components/storefront/StorefrontEditor.tsx": [/<ShopHeroField/, /<ShopLogoField/,
      // Not a <label>: it would pass clicks in the crop dialog to the first button.
      /<Field label="Logo" as="div">/, /<Field label="Banner"[^>]*as="div">/,
      /<Field label="Photos"[^>]*as="div">/, /<ShopGalleryField/],
    "src/components/storefront/sections/HeroSection.tsx": [/aspect-\[3\/1\]/],
  };
  for (const [file, patterns] of Object.entries(pages)) {
    for (const pattern of patterns) assert.match(read(file), pattern, `${file}: ${pattern}`);
  }
  // The image optimizer refuses storage links (no remote hosts are set up), so the logo is a plain img.
  assert.doesNotMatch(read("src/components/storefront/StorefrontLogo.tsx"), /next\/image/);
  // No more pasting links for shop pictures.
  assert.doesNotMatch(read("src/components/storefront/StorefrontEditor.tsx"), /placeholder="https:\/\/…/);
});
