// The Android app is a thin shell around nexgigs.com. Its pages are always the
// live site, but its icon, splash picture, long-press shortcuts, colours and
// version are fixed when the app is built. These tests keep that fixed part in
// step with the site, so a new Play build never ships the old look again.
const assert = require("node:assert/strict");
const { readFileSync, existsSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");
const { loadImage, createCanvas } = require("canvas");

const root = resolve(__dirname, "..");
const source = (path) => readFileSync(resolve(root, path), "utf8");
const json = (path) => JSON.parse(source(path));
const res = (path) => `android-app/app/src/main/res/${path}`;

const SITE = "https://nexgigs.com";
const ORANGE = [255, 77, 0, 255];
const OFF_WHITE = [250, 248, 245, 255];
const DENSITIES = ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"];

const twa = json("android-app/twa-manifest.json");
const site = json("public/manifest.json");
const gradle = source("android-app/app/build.gradle");
const androidManifest = source("android-app/app/src/main/AndroidManifest.xml");

async function pixels(path) {
  const image = await loadImage(resolve(root, path));
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0);
  const at = (x, y) => [...context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data];
  return { width: image.width, height: image.height, centre: at(image.width / 2, image.height / 2), corner: at(0, 0) };
}

test("the Android icon fields point at Connected N files the site serves", () => {
  assert.equal(twa.iconUrl, `${SITE}/icons/connected-n-512.png`);
  assert.equal(twa.maskableIconUrl, `${SITE}/icons/connected-n-maskable-512.png`);
  assert.equal(twa.monochromeIconUrl, `${SITE}/icons/connected-n-monochrome-512.png`);
  for (const url of [twa.iconUrl, twa.maskableIconUrl, twa.monochromeIconUrl, ...twa.shortcuts.map((s) => s.icons[0].src)]) {
    assert.ok(existsSync(resolve(root, "public", url.replace(`${SITE}/`, ""))), url);
  }
  assert.doesNotMatch(source("android-app/twa-manifest.json"), /icons\/icon-(192|512)\.png/, "no fist icon left");
});

test("the single-colour icon is one solid colour on a see-through background", async () => {
  // Android 13+ "themed icons" keep only the shape. A picture with a solid
  // background would turn into a plain filled blob.
  const icon = await pixels("public/icons/connected-n-monochrome-512.png");
  assert.equal(icon.width, 512);
  assert.equal(icon.corner[3], 0, "background is see-through");
  assert.deepEqual(icon.centre, [0, 0, 0, 255], "the N is solid");
});

test("the launcher icon is the Connected N at every screen density", async () => {
  const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const density of DENSITIES) {
    // Older phones (Android 7) show this square picture as it is.
    const legacy = await pixels(res(`mipmap-${density}/ic_launcher.png`));
    assert.equal(legacy.width, sizes[density], density);
    assert.deepEqual(legacy.centre, ORANGE, `${density} centre is the orange N`);
    assert.deepEqual(legacy.corner, OFF_WHITE, `${density} background is off-white`);
    // Android 8+ cuts its own shape out of a 108dp layer: N on see-through.
    const layer = await pixels(res(`mipmap-${density}/ic_launcher_foreground.png`));
    assert.equal(layer.width, (sizes[density] / 48) * 108, density);
    assert.deepEqual(layer.centre, ORANGE, density);
    assert.equal(layer.corner[3], 0, density);
  }
  const adaptive = source(res("mipmap-anydpi-v26/ic_launcher.xml"));
  assert.match(adaptive, /<background android:drawable="@color\/backgroundColor"/);
  assert.match(adaptive, /<foreground android:drawable="@mipmap\/ic_launcher_foreground"/);
  assert.match(adaptive, /<monochrome android:drawable="@mipmap\/ic_launcher_foreground"/);
  assert.match(androidManifest, /android:icon="@mipmap\/ic_launcher"/);
});

test("the splash picture is the Connected N, sharp at every screen density", async () => {
  assert.ok(!existsSync(resolve(root, res("drawable/splash.png"))), "the one-size fist splash is gone");
  for (const density of DENSITIES) {
    const splash = await pixels(res(`drawable-${density}/splash.png`));
    assert.deepEqual(splash.centre, ORANGE, density);
    assert.equal(splash.corner[3], 0, `${density}: see-through, so the off-white behind it shows`);
  }
  assert.match(androidManifest, /SPLASH_IMAGE_DRAWABLE"\s+android:resource="@drawable\/splash"/);
});

test("long-pressing the Android icon offers the same shortcuts as the site", () => {
  const pairs = (list) => list.map((s) => [s.name, s.url]);
  assert.deepEqual(pairs(twa.shortcuts), pairs(site.shortcuts));
  assert.deepEqual(pairs(site.shortcuts), [["Browse Jobs", "/jobs"], ["Post a Job", "/jobs/post"], ["Messages", "/messages"], ["Earnings", "/earnings"]]);

  // twa-manifest.json only describes the app. What a phone shows comes from these files.
  const xml = source(res("xml/shortcuts.xml"));
  const strings = source(res("values/strings.xml"));
  const built = [...xml.matchAll(/<shortcut\b[\s\S]*?<\/shortcut>/g)].map(([block]) => {
    const label = block.match(/android:shortcutShortLabel="@string\/(\w+)"/)[1];
    assert.match(block, /android:targetPackage="com\.nexgigs\.app"/);
    assert.match(block, /android:targetClass="com\.google\.androidbrowserhelper\.trusted\.LauncherActivity"/);
    return [strings.match(new RegExp(`<string name="${label}">([^<]+)</string>`))[1], block.match(/android:data="([^"]+)"/)[1]];
  });
  assert.deepEqual(built, site.shortcuts.map((s) => [s.name, `${SITE}${s.url}`]));
  assert.match(androidManifest, /android:name="android\.app\.shortcuts"\s+android:resource="@xml\/shortcuts"/);

  for (const { url } of site.shortcuts) {
    assert.ok(existsSync(resolve(root, `src/app/(app)${url}/page.tsx`)), `${url} is a real page`);
  }
});

test("the Android app's name, colours and start page match the site", () => {
  assert.equal(twa.name, site.name);
  assert.equal(twa.launcherName, site.short_name);
  assert.equal(twa.startUrl, site.start_url);
  assert.equal(twa.themeColor, site.theme_color);
  assert.equal(twa.backgroundColor, site.background_color);
  assert.equal(twa.orientation, site.orientation);
  const colors = source(res("values/colors.xml"));
  assert.match(colors, new RegExp(`name="colorPrimary">${site.theme_color}<`));
  assert.match(colors, new RegExp(`name="backgroundColor">${site.background_color}<`));
  assert.match(gradle, /launcherName: "NexGigs"/);
});

test("both Android version files say the same version", () => {
  const code = Number(gradle.match(/versionCode (\d+)/)[1]);
  const name = gradle.match(/versionName "([^"]+)"/)[1];
  assert.equal(twa.appVersionCode, code);
  assert.equal(twa.appVersion, name);
  // Google Play refuses a build whose code is not higher than the last upload (9, version 1.0.7).
  assert.ok(code >= 10, "newer than the 1.0.7 build already on Google Play");
});
