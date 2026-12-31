// Photos lose their hidden details and always end in "uploaded" or a clear
// message (review findings H7 and H8, Dec 30, 2026). The fixtures are real
// 16x12 pictures with a made-up location, phone and note inside them.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { compileFunction } = require("node:vm");
const ts = require("typescript");

const root = (path) => resolve(__dirname, "..", path);
const source = (path) => readFileSync(root(path), "utf8").replace(/\r\n/g, "\n");
function load(relativePath, overrides = {}) {
  const { outputText } = ts.transpileModule(source(relativePath), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  compileFunction(outputText, ["require", "exports"])(
    (name) => overrides[name] ?? (name.startsWith("@/") ? load(`src/${name.slice(2)}.ts`, overrides) : require(name)), exports);
  return exports;
}
async function quietly(fn) {
  const saved = console.error;
  console.error = () => {};
  try { return await fn(); } finally { console.error = saved; }
}

const { stripMetadata } = load("src/lib/strip-metadata.ts");
const { MAX_UPLOAD_BYTES } = load("src/lib/upload-limits.ts");
const FIXTURES = require("./fixtures/photos-with-location.json");
const file = (name) => new Uint8Array(Buffer.from(FIXTURES[name], "base64"));
const has = (bytes, word) => Buffer.from(bytes).includes(word);
const DETAILS = ["SECRETPHONE", "SECRETPLACE", "SECRETNOTE", "Exif", "eXIf", "EXIF", "XMP "];
const PHOTOS = [["jpeg", "image/jpeg"], ["jpegProgressive", "image/jpeg"], ["png", "image/png"], ["webp", "image/webp"], ["gif", "image/gif"]];

// ── Taking the details out ───────────────────────────────────────────────

test("place, phone and notes are gone from every photo type, and the original is untouched", () => {
  for (const [name, type] of PHOTOS) {
    const before = file(name);
    assert.ok(DETAILS.some((word) => has(before, word)), `${name} starts with details`);
    const copy = before.slice();
    const after = stripMetadata(before, type);
    for (const word of DETAILS) assert.equal(has(after, word), false, `${name} still has ${word}`);
    assert.deepEqual(before, copy);
    assert.deepEqual(stripMetadata(after, type), after, `${name}: a clean file comes through unchanged`);
  }
});

test("a phone's extra files after the picture are dropped too", () => {
  const motionPhoto = new Uint8Array(Buffer.concat([Buffer.from(file("jpeg")), Buffer.from("SECRETVIDEO")]));
  assert.equal(has(stripMetadata(motionPhoto, "image/jpeg"), "SECRETVIDEO"), false);
});

test("a GIF still loops", () => assert.ok(has(stripMetadata(file("gif"), "image/gif"), "NETSCAPE2.0")));

const box = (name, ...content) => {
  const body = Buffer.concat(content.map((c) => Buffer.from(c)));
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8, 0);
  head.write(name, 4, "latin1");
  return Buffer.concat([head, body]);
};

test("a video loses its place without moving its sound or pictures", () => {
  const movie = Buffer.concat([
    box("ftyp", "isom0000"),
    box("moov", box("mvhd", "timing"), box("trak", box("tkhd", "track"), box("udta", "SECRETNOTE")),
      box("udta", box("\xa9xyz", "+43.0333-087.9000/")), box("meta", "SECRETPLACE")),
    box("uuid", "SECRETPLACE"), box("mdat", "the video itself"),
  ]);
  for (const type of ["video/mp4", "video/quicktime"]) {
    const after = stripMetadata(new Uint8Array(movie), type);
    for (const word of ["+43.0333", "SECRETNOTE", "SECRETPLACE", "udta"]) assert.equal(has(after, word), false, word);
    for (const word of ["mvhd", "timing", "tkhd"]) assert.ok(has(after, word), word);
    assert.equal(after.length, movie.length);
    assert.equal(Buffer.from(after).indexOf("the video itself"), movie.indexOf("the video itself"));
  }
});

test("a video built to exhaust the server is refused", () => {
  const levels = 100_000;
  const nested = new Uint8Array(levels * 8);
  const view = new DataView(nested.buffer);
  for (let i = 0; i < levels; i += 1) {
    view.setUint32(i * 8, (levels - i) * 8);
    nested.set(Buffer.from("moov"), i * 8 + 4);
  }
  assert.equal(stripMetadata(nested, "video/mp4"), null);
});

test("a file that isn't what it says, or is cut short, is refused instead of passed on", () => {
  const page = new Uint8Array(Buffer.from("<html><script>alert(1)</script></html>"));
  for (const type of ["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "text/html", "image/svg+xml"]) {
    assert.equal(stripMetadata(page, type), null, type);
    assert.equal(stripMetadata(new Uint8Array(0), type), null, `empty ${type}`);
  }
  for (const [name, type] of PHOTOS) {
    const whole = file(name);
    // Every possible cut either is refused or, at worst, comes back clean. It never throws or hangs.
    for (let length = 0; length < whole.length; length += 7) {
      const result = stripMetadata(whole.slice(0, length), type);
      if (result) for (const word of DETAILS) assert.equal(has(result, word), false, `${name} cut at ${length}`);
    }
    assert.equal(stripMetadata(whole.slice(0, whole.length >> 1), type), null, `${name} cut in half`);
  }
});

// ── Saving on the server ─────────────────────────────────────────────────

const ME = "b0000000-0000-4000-8000-000000000001";
function uploads({ user = { id: ME }, uploadError = null } = {}) {
  const stored = [];
  const rows = [];
  const client = {
    auth: { getUser: async () => ({ data: { user } }) },
    storage: { from: (bucket) => ({
      upload: async (path, bytes, options) => {
        // The live rule: only the portfolio and avatars buckets exist, and only your own folder takes files.
        const refused = bucket !== "portfolio" || path.split("/")[0] !== ME;
        if (refused || uploadError) return { error: uploadError ?? { message: "new row violates row-level security policy" } };
        stored.push({ path, bytes, ...options });
        return { error: null };
      },
      getPublicUrl: (path) => ({ data: { publicUrl: `https://x.test/${bucket}/${path}` } }),
    }) },
    from: () => ({ insert: (row) => ({ select: () => ({ single: async () => { rows.push(row); return { data: { id: "p1", ...row }, error: null }; } }) }) }),
  };
  const mod = load("src/lib/actions/uploads.ts", {
    "@/lib/supabase/server": { createClient: () => client },
    "@/lib/audit": { logAuditEvent: async () => {} },
  });
  return { ...mod, stored, rows };
}
const form = (bytes, type, name = "IMG 1.jpg") => {
  const data = new FormData();
  data.append("file", new File([bytes], name, { type }));
  return data;
};

test("a listing photo is saved clean, in the one place live storage allows", async () => {
  const u = uploads();
  const { imageUrl, error } = await u.uploadShopImage(form(file("jpeg"), "image/jpeg"));
  assert.equal(error, undefined);
  assert.match(imageUrl, new RegExp(`/portfolio/${ME}/shop_\\d+_IMG_1\\.jpg$`));
  assert.equal(has(u.stored[0].bytes, "Exif"), false);
  assert.equal(u.stored[0].contentType, "image/jpeg");
});

test("a portfolio photo is saved clean too", async () => {
  const u = uploads();
  const { item } = await u.uploadPortfolioItem(form(file("png"), "image/png", "a.png"));
  assert.equal(item.media_type, "image");
  assert.equal(has(u.stored[0].bytes, "SECRETPLACE"), false);
});

test("anything that can't be saved gets a sentence to show, and nothing is stored", async () => {
  const u = uploads();
  const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
  const cases = [
    [new FormData(), /Choose a file/],
    [form(big, "image/jpeg"), /under 4 MB/],
    [form("<svg/>", "image/svg+xml"), /Use a JPEG/],
    [form("<html>", "image/jpeg"), /damaged or isn't the type/],
  ];
  for (const [data, message] of cases) {
    assert.match((await u.uploadShopImage(data)).error, message);
    assert.match((await u.uploadPortfolioItem(data)).error, message);
  }
  assert.match((await u.uploadShopImage(form("x", "video/mp4"))).error, /Use a JPEG/, "no videos on listings");
  assert.deepEqual([u.stored.length, u.rows.length], [0, 0]);
  const down = uploads({ uploadError: { message: "storage down" } });
  assert.match((await quietly(() => down.uploadShopImage(form(file("jpeg"), "image/jpeg")))).error, /didn't go through/);
  assert.ok((await uploads({ user: null }).uploadShopImage(form(file("jpeg"), "image/jpeg"))).error);
});

// ── Shrinking in the browser ─────────────────────────────────────────────

test("big photos keep their shape and small ones aren't blown up", () => {
  const { fitWithin } = load("src/lib/shrink-photo.ts", { "@/lib/image-crop": {} });
  assert.deepEqual(fitWithin(4032, 3024), { width: 1600, height: 1200 });
  assert.deepEqual(fitWithin(3024, 4032), { width: 1200, height: 1600 });
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(20000, 5), { width: 1600, height: 1 });
});

test("a picked photo is redrawn small, and one that can't be used says why", async () => {
  const drawn = [];
  const shrink = (size = 1000, opens = true) => load("src/lib/shrink-photo.ts", { "@/lib/image-crop": {
    loadImage: async () => { if (!opens) throw new Error("bad"); return { naturalWidth: 4000, naturalHeight: 3000 }; },
    drawToBlob: async (_image, _area, target) => { drawn.push(target); return new Blob([new Uint8Array(size)], { type: "image/webp" }); },
  } });
  const small = await shrink().shrinkPhoto(new File([new Uint8Array(9_000_000)], "beach.day.jpg", { type: "image/jpeg" }));
  assert.deepEqual([small.name, small.type, small.size], ["beach.day.webp", "image/webp", 1000]);
  assert.deepEqual(drawn, [{ width: 1600, height: 1200 }]);

  const gif = new File(["x"], "wave.gif", { type: "image/gif" });
  assert.equal(await shrink().shrinkPhoto(gif), gif, "a small GIF keeps moving");

  const jpg = (bytes = 10) => new File([new Uint8Array(bytes)], "a.jpg", { type: "image/jpeg" });
  const refused = [
    [shrink(), new File(["x"], "a.heic", { type: "image/heic" }), /Use a JPEG/],
    [shrink(), jpg(20 * 1024 * 1024 + 1), /under 20 MB/],
    [shrink(1000, false), jpg(), /couldn't open/],
    [shrink(MAX_UPLOAD_BYTES + 1), jpg(), /too large/],
  ];
  for (const [mod, picked, message] of refused) {
    await assert.rejects(mod.shrinkPhoto(picked), (e) => e instanceof mod.PhotoProblem && message.test(e.message));
  }
});

// ── Publishing ───────────────────────────────────────────────────────────

test("publishing stops at a photo that fails, says which, and carries on from there next time", async () => {
  const { uploadPhotos } = load("src/app/(app)/shop/sell/upload-photos.ts");
  const images = ["a", "b", "c"].map((name) => ({ file: new File([name], `${name}.webp`), preview: name }));
  const sent = [];
  let broken = "b.webp";
  const upload = async (data) => {
    const { name } = data.get("file");
    sent.push(name);
    if (name === broken) throw new Error("Failed to fetch");
    return { imageUrl: `https://x.test/${name}` };
  };
  const first = await quietly(() => uploadPhotos(images, upload));
  assert.match(first.error, /^Photo 2 didn't upload, so your listing isn't live yet/);
  assert.deepEqual(first.images.map((i) => i.url), ["https://x.test/a.webp", undefined, undefined]);

  broken = null;
  const second = await uploadPhotos(first.images, upload);
  assert.equal(second.error, undefined);
  assert.deepEqual(second.images.map((i) => i.url), ["a", "b", "c"].map((n) => `https://x.test/${n}.webp`));
  assert.deepEqual(sent, ["a.webp", "b.webp", "b.webp", "c.webp"], "nothing is uploaded twice");

  const refused = await uploadPhotos(images.slice(0, 1), async () => ({ error: "That file is damaged." }));
  assert.match(refused.error, /Photo 1 .* That file is damaged\./);
});

test("Publish always stops spinning, and no page promises a size that can't upload", () => {
  const page = source("src/app/(app)/shop/sell/page.tsx");
  const submit = page.slice(page.indexOf("async function handleSubmit"), page.indexOf("async function publish"));
  assert.match(submit, /finally \{\s+setUploadingImages\(false\);\s+setSubmitting\(false\);/);
  for (const path of ["shop/sell/page.tsx", "shop/sell/photo-picker.tsx", "profile/me/page.tsx"]) {
    assert.doesNotMatch(source(`src/app/(app)/${path}`), /10 ?MB/, path);
  }
  assert.ok(MAX_UPLOAD_BYTES < 4_500_000);
});
