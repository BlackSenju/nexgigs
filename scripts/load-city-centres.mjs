#!/usr/bin/env node
// Load US Census Gazetteer place and ZIP centres into nexgigs_city_centres.
//
// Usage (unzipped Gazetteer files, service-role credentials in the env):
//   NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/load-city-centres.mjs 2024_Gaz_place_national.txt 2024_Gaz_zcta_national.txt
//   node scripts/load-city-centres.mjs --dry-run <places.txt> <zcta.txt>
//
// Safe to re-run: rows are upserted by place_key. Nothing is deleted.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { parsePlaces, parseZips } = require("./gazetteer.cjs");

const BATCH = 1000;
const MIN_PLACES = 25000;
const MIN_ZIPS = 30000;

async function main(argv) {
  const dryRun = argv.includes("--dry-run");
  const [placesFile, zipsFile] = argv.filter((arg) => !arg.startsWith("--"));
  if (!placesFile || !zipsFile) {
    throw new Error("Pass the Gazetteer places file and ZCTA file. See the header of this script.");
  }

  const rows = [
    ...parsePlaces(readFileSync(placesFile, "utf8")),
    ...parseZips(readFileSync(zipsFile, "utf8")),
  ];
  const places = rows.filter((r) => r.kind === "place").length;
  const zips = rows.length - places;
  console.log(`Parsed ${places} places and ${zips} ZIP codes.`);
  const sample = rows.find((r) => r.place_key === "oak creek, wi");
  console.log("Sample:", sample ? `${sample.label} ${sample.latitude},${sample.longitude}` : "Oak Creek, WI not found");

  // The national files have ~32k places and ~33k ZCTAs. Far fewer means the
  // wrong file, changed headers or a truncated download: load nothing.
  const problems = [];
  if (places < MIN_PLACES) problems.push(`only ${places} places (expected at least ${MIN_PLACES})`);
  if (zips < MIN_ZIPS) problems.push(`only ${zips} ZIP codes (expected at least ${MIN_ZIPS})`);
  if (!sample) problems.push("Oak Creek, WI is missing");
  const garbled = rows.find((r) => r.label.includes("�"));
  if (garbled) problems.push(`"${garbled.label}" has broken characters; convert the file to UTF-8 first`);
  if (problems.length) throw new Error(`Refusing to load: ${problems.join("; ")}.`);
  if (dryRun) return;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  const { createClient } = await import("@supabase/supabase-js");
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    const { error } = await supabase.from("nexgigs_city_centres").upsert(batch, { onConflict: "place_key" });
    if (error) throw new Error(`Upsert failed at row ${i}: ${error.code ?? ""} ${error.message}`);
    process.stdout.write(`\rLoaded ${Math.min(i + BATCH, rows.length)} / ${rows.length}`);
  }
  process.stdout.write("\nDone.\n");
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
