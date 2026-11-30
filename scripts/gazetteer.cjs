// Parse US Census Gazetteer files into nexgigs_city_centres rows.
//
// Source (public domain): https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html
//   - Places: <year>_Gaz_place_national.txt (one row per incorporated place or CDP)
//   - ZCTAs:  <year>_Gaz_zcta_national.txt  (one row per ZIP code tabulation area)
// Both are tab-separated with a header row. Columns are read by header name,
// so column order changes between years don't matter.
"use strict";

// 50 states, DC, Puerto Rico and the territories the Gazetteer covers.
const STATE_CODES = new Set(
  ("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY " +
    "NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR AS GU MP VI").split(" "),
);
const ZIP = /^\d{5}$/;

/** Must match public.nexgigs_place_key() in the city search migration. */
function placeKey(city, state) {
  const c = String(city ?? "").trim();
  const s = String(state ?? "").trim();
  if (!c || !s) return null;
  const normalised = c.replace(/\s+/g, " ").trim().toLowerCase().replace(/\./g, "").replace(/^saint /, "st ");
  return `${normalised}, ${s.toLowerCase()}`;
}

/**
 * "Oak Creek city" -> "Oak Creek", "Boise City city" -> "Boise City",
 * "Nashville-Davidson metropolitan government (balance)" -> "Nashville-Davidson",
 * "Brown Deer village" -> "Brown Deer", "Franklin CDP" -> "Franklin".
 * Census appends the legal/statistical description in lower case (or "CDP").
 */
function placeName(gazetteerName) {
  const words = String(gazetteerName).trim().split(/\s+/);
  if (words.length > 1 && words[words.length - 1] === "CDP") return words.slice(0, -1).join(" ");
  let end = words.length;
  while (end > 1 && (words[end - 1] === "(balance)" || /^[a-z]/.test(words[end - 1]))) end -= 1;
  return words.slice(0, end).join(" ");
}

function rowsOf(text) {
  const lines = String(text).split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) return [];
  const header = lines[0].split("\t").map((h) => h.trim().replace(/^﻿/, "").toUpperCase());
  return lines.slice(1).map((line) => {
    const cells = line.split("\t");
    return Object.fromEntries(header.map((name, i) => [name, (cells[i] ?? "").trim()]));
  });
}

function coordinates(row) {
  const latitude = Number(row.INTPTLAT);
  const longitude = Number(row.INTPTLONG);
  const valid = Number.isFinite(latitude) && Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  return valid ? { latitude, longitude } : null;
}

/**
 * Place rows, one per city key. When a state has two places with the same
 * name (e.g. a city and a CDP), the incorporated place wins, then the one
 * with more land area.
 */
function parsePlaces(text) {
  const best = new Map();
  for (const row of rowsOf(text)) {
    const state = row.USPS;
    const point = coordinates(row);
    if (!STATE_CODES.has(state) || !point || !row.NAME) continue;
    const name = placeName(row.NAME);
    const key = placeKey(name, state);
    if (!key) continue;
    const candidate = {
      row: { place_key: key, kind: "place", label: `${name}, ${state}`, state, ...point },
      statistical: /\sCDP$/.test(row.NAME) ? 1 : 0,
      land: Number(row.ALAND) || 0,
    };
    const current = best.get(key);
    const better = !current ||
      candidate.statistical < current.statistical ||
      (candidate.statistical === current.statistical && candidate.land > current.land);
    if (better) best.set(key, candidate);
  }
  return Array.from(best.values(), (entry) => entry.row);
}

function parseZips(text) {
  const rows = [];
  for (const row of rowsOf(text)) {
    const zip = row.GEOID;
    const point = coordinates(row);
    if (!ZIP.test(zip) || !point) continue;
    rows.push({ place_key: zip, kind: "zip", label: `ZIP ${zip}`, state: null, ...point });
  }
  return rows;
}

module.exports = { placeKey, placeName, parsePlaces, parseZips };
