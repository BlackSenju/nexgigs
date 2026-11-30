// Census Gazetteer parsing for the city-centre loader.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { placeKey, placeName, parsePlaces, parseZips } = require("../scripts/gazetteer.cjs");

// Same layout as the Census files: tab-separated, padded last header.
const PLACES = [
  "USPS\tGEOID\tANSICODE\tNAME\tLSAD\tFUNCSTAT\tALAND\tAWATER\tALAND_SQMI\tAWATER_SQMI\tINTPTLAT\tINTPTLONG        ",
  "WI\t5558800\t01583880\tOak Creek city\t25\tA\t73428000\t25000\t28.35\t0.01\t42.883600\t-87.864800",
  "WI\t5527300\t01583242\tFranklin city\t25\tA\t89000000\t0\t34.4\t0\t42.888600\t-88.038400",
  "WI\t5527325\t02586000\tFranklin CDP\t57\tS\t5000000\t0\t1.9\t0\t43.100000\t-88.900000",
  "WI\t5510025\t01582869\tBrown Deer village\t47\tA\t11400000\t0\t4.4\t0\t43.163000\t-87.973000",
  "WI\t5570650\t01584013\tSt. Francis city\t25\tA\t6600000\t0\t2.5\t0\t42.967500\t-87.877300",
  "ID\t1608830\t02409480\tBoise City city\t25\tA\t220000000\t0\t84\t0\t43.600000\t-116.230000",
  "TN\t4752006\t02405092\tNashville-Davidson metropolitan government (balance)\t00\tA\t1300000000\t0\t500\t0\t36.170000\t-86.780000",
  "PR\t7207250\t02415000\tBajadero comunidad\t62\tS\t1000\t0\t0\t0\t18.430000\t-66.680000",
  "XX\t0000000\t0\tNowhere city\t25\tA\t1\t0\t0\t0\t1\t1",
  "WI\t0000001\t0\tBad Coords city\t25\tA\t1\t0\t0\t0\tnot-a-number\t-87",
  "",
].join("\r\n");

const ZCTAS = [
  "﻿GEOID\tALAND\tAWATER\tALAND_SQMI\tAWATER_SQMI\tINTPTLAT\tINTPTLONG   ",
  "53154\t75000000\t20000\t29\t0\t42.887600\t-87.901000",
  "00601\t166000000\t800000\t64\t0.3\t18.180555\t-66.749961",
  "5315\t1\t0\t0\t0\t1\t1",
].join("\n");

test("placeName drops the Census legal/statistical description", () => {
  assert.equal(placeName("Oak Creek city"), "Oak Creek");
  assert.equal(placeName("Brown Deer village"), "Brown Deer");
  assert.equal(placeName("Franklin CDP"), "Franklin");
  assert.equal(placeName("Boise City city"), "Boise City");
  assert.equal(placeName("Nashville-Davidson metropolitan government (balance)"), "Nashville-Davidson");
  assert.equal(placeName("Village of Four Seasons village"), "Village of Four Seasons");
});

test("placeKey normalises spacing, case, periods and Saint", () => {
  assert.equal(placeKey("  St.  Francis ", "WI"), "st francis, wi");
  assert.equal(placeKey("Saint Francis", "wi"), "st francis, wi");
  assert.equal(placeKey("Oak Creek", ""), null);
  assert.equal(placeKey("", "WI"), null);
});

test("parsePlaces keeps valid rows and prefers the incorporated place on name clashes", () => {
  const rows = parsePlaces(PLACES);
  const byKey = Object.fromEntries(rows.map((r) => [r.place_key, r]));
  assert.deepEqual(Object.keys(byKey).sort(), [
    "bajadero, pr", "boise city, id", "brown deer, wi", "franklin, wi", "nashville-davidson, tn", "oak creek, wi", "st francis, wi",
  ]);
  assert.deepEqual(byKey["oak creek, wi"], {
    place_key: "oak creek, wi", kind: "place", label: "Oak Creek, WI", state: "WI", latitude: 42.8836, longitude: -87.8648,
  });
  assert.equal(byKey["franklin, wi"].latitude, 42.8886, "the city wins over the CDP");
  assert.equal(byKey["st francis, wi"].label, "St. Francis, WI");
});

test("parseZips reads five-digit ZIPs and skips malformed rows", () => {
  assert.deepEqual(parseZips(ZCTAS), [
    { place_key: "53154", kind: "zip", label: "ZIP 53154", state: null, latitude: 42.8876, longitude: -87.901 },
    { place_key: "00601", kind: "zip", label: "ZIP 00601", state: null, latitude: 18.180555, longitude: -66.749961 },
  ]);
});

test("columns are read by header name, not position", () => {
  const reordered = "INTPTLONG\tINTPTLAT\tNAME\tUSPS\tALAND\n-87.8648\t42.8836\tOak Creek city\tWI\t1";
  assert.equal(parsePlaces(reordered)[0].latitude, 42.8836);
});
