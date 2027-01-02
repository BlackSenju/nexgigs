#!/usr/bin/env node
/**
 * Draws every picture the Android app needs from the one logo file,
 * public/icons/connected-n.svg. Run it again whenever that logo changes,
 * then make a new Play build (the app's pictures are fixed at build time).
 *
 *   node scripts/android-icons.cjs
 *
 * It writes:
 *   android-app/app/src/main/res/mipmap-<density>/ic_launcher.png             square icon for Android 7
 *   android-app/app/src/main/res/mipmap-<density>/ic_launcher_foreground.png  the N layer for Android 8+,
 *                                                                             also the shape for themed icons
 *   android-app/app/src/main/res/drawable-<density>/splash.png                the opening picture
 *   public/icons/connected-n-monochrome-512.png                               single-colour icon (twa-manifest.json)
 */
const fs = require("node:fs");
const path = require("node:path");
const { createCanvas, loadImage } = require("canvas");

const ROOT = path.join(__dirname, "..");
const LOGO = path.join(ROOT, "public", "icons", "connected-n.svg");
const RES = path.join(ROOT, "android-app", "app", "src", "main", "res");

const ORANGE = "#FF4D00";
const OFF_WHITE = "#FAF8F5";
const BLACK = "#000000";

// How wide the N is inside each picture. Both numbers are measured from the
// site's own icons, so the app and the installed site look the same.
const N_WIDTH_STANDARD = 0.68; // as in connected-n-512.png
const N_WIDTH_MASKABLE = 0.52; // as in connected-n-maskable-512.png

// Android 8+ icons are a 108dp layer of which only the middle 72dp is shown,
// under whatever shape the phone uses. The site's maskable icon is that
// visible part, so the N keeps its maskable size inside those 72dp.
const LAYER_DP = 108;
const VISIBLE_DP = 72;
const LEGACY_DP = 48;
const SPLASH_DP = 192;

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

/** The logo, redrawn by the SVG engine at exactly `side` pixels so it stays sharp. */
async function logoAt(side, colour) {
  const svg = fs
    .readFileSync(LOGO, "utf8")
    .replace(/width="\d+" height="\d+"/, `width="${side}" height="${side}"`)
    .replaceAll(ORANGE, colour);
  if (!svg.includes(`width="${side}"`) || !svg.includes(colour)) {
    throw new Error(`${LOGO} no longer has the width, height and ${ORANGE} this script expects.`);
  }
  return loadImage(Buffer.from(svg));
}

/** A square PNG with the N centred. No `background` means see-through. */
async function draw({ file, size, nWidth, colour = ORANGE, background }) {
  const canvas = createCanvas(size, size);
  const context = canvas.getContext("2d");
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, size, size);
  }
  const side = Math.round(size * nWidth);
  const offset = (size - side) / 2;
  context.drawImage(await logoAt(side, colour), offset, offset, side, side);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, canvas.toBuffer("image/png", { compressionLevel: 9 }));
  return path.relative(ROOT, file);
}

function pictures() {
  const list = [
    {
      file: path.join(ROOT, "public", "icons", "connected-n-monochrome-512.png"),
      size: 512,
      nWidth: N_WIDTH_MASKABLE,
      colour: BLACK,
    },
  ];
  for (const [density, scale] of Object.entries(DENSITIES)) {
    list.push(
      { file: path.join(RES, `mipmap-${density}`, "ic_launcher.png"), size: LEGACY_DP * scale, nWidth: N_WIDTH_STANDARD, background: OFF_WHITE },
      { file: path.join(RES, `mipmap-${density}`, "ic_launcher_foreground.png"), size: LAYER_DP * scale, nWidth: (N_WIDTH_MASKABLE * VISIBLE_DP) / LAYER_DP },
      { file: path.join(RES, `drawable-${density}`, "splash.png"), size: SPLASH_DP * scale, nWidth: N_WIDTH_STANDARD },
    );
  }
  return list;
}

async function main() {
  for (const picture of pictures()) console.log(await draw(picture));
  // The old splash was one small picture stretched on every phone.
  fs.rmSync(path.join(RES, "drawable", "splash.png"), { force: true });
}

main().catch((error) => {
  console.error(`Could not draw the Android icons: ${error.message}`);
  process.exit(1);
});
