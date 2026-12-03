#!/usr/bin/env node
/**
 * Checks WCAG contrast for the colour tokens in src/app/globals.css, in both
 * the off-white (default) and dark looks. Exits 1 if any pair fails.
 *
 *   node scripts/check-theme-contrast.cjs
 */
const fs = require("node:fs");
const path = require("node:path");

// Windows checkouts can have CRLF line endings; the selectors below use "\n".
const css = fs
  .readFileSync(path.join(__dirname, "..", "src", "app", "globals.css"), "utf8")
  .replace(/\r\n/g, "\n");

function readBlock(selector) {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`No ${selector} block in globals.css`);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("\n  }", start));
  const vars = {};
  for (const [, name, r, g, b] of body.matchAll(/--([\w-]+):\s*(\d+)\s+(\d+)\s+(\d+);/g)) {
    vars[name] = [Number(r), Number(g), Number(b)];
  }
  return vars;
}

const light = readBlock(':root,\n  [data-theme="light"]');
const dark = { ...light, ...readBlock('[data-theme="dark"]') };

const luminance = ([r, g, b]) => {
  const [R, G, B] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const WHITE = [255, 255, 255];
const TEXT = ["fg", "fg-muted", "fg-subtle", "accent-ink", "success", "warning", "danger", "brand-red",
  "zinc-200", "zinc-300", "zinc-400", "zinc-500", "zinc-600",
  "green-400", "red-400", "red-300", "blue-400", "yellow-400", "amber-400", "emerald-400"];

// [foreground, background, minimum, what it is]
const pairs = [];
for (const text of TEXT) {
  pairs.push([text, "bg", 4.5, "text on page"], [text, "surface", 4.5, "text on card"]);
}
pairs.push(
  ["fg", "surface-raised", 4.5, "text on menus and bars"],
  ["fg-muted", "surface-raised", 4.5, "secondary text on menus and bars"],
  ["on-accent", "accent", 4.5, "label on orange button"],
  ["on-accent", "accent-hover", 4.5, "label on hovered orange button"],
  [WHITE, "danger-solid", 4.5, "white label on red button"],
  ["focus", "bg", 3, "focus ring"],
  ["focus", "surface", 3, "focus ring on card"],
  ["accent", "bg", 3, "orange fill against page"],
);
// Field borders must stand out from the card they sit on. Dark keeps its
// quiet hairline look, so this one is checked in off-white only.
const lightOnly = [["line-strong", "surface", 3, "field border on card"]];

let failed = 0;
function run(name, vars, list) {
  console.log(`\n${name}`);
  for (const [fg, bg, min, what] of list) {
    const a = Array.isArray(fg) ? fg : vars[fg];
    const b = vars[bg];
    if (!a || !b) throw new Error(`Missing token ${!a ? fg : bg}`);
    const r = ratio(a, b);
    const ok = r >= min;
    if (!ok) failed += 1;
    const label = Array.isArray(fg) ? "white" : fg;
    console.log(`  ${ok ? "pass" : "FAIL"}  ${r.toFixed(2).padStart(5)}:1 (need ${min})  ${label} on ${bg}  ${what}`);
  }
}
run("Off-white (default)", light, [...pairs, ...lightOnly]);
run("Dark", dark, pairs);
console.log(failed ? `\n${failed} pair(s) below the minimum.` : "\nAll pairs pass.");
process.exit(failed ? 1 : 0);
