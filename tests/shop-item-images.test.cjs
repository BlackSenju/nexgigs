// The shop item photo columns the app writes exist after migrating a
// production-shaped table, and older media_urls photos carry over.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { test } = require("node:test");

const MIGRATION = readFileSync(
  resolve(__dirname, "../supabase/migrations/20261130500000_shop_item_image_columns.sql"), "utf8");

test("photo columns are added and filled from media_urls, and running twice changes nothing", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  await db.exec(`
    create table public.nexgigs_shop_items (id int primary key, title text, media_urls text[]);
    insert into public.nexgigs_shop_items values
      (1, 'With photos', array['https://x.test/a.jpg', 'https://x.test/b.jpg']),
      (2, 'Empty array', '{}'), (3, 'No photos', null);
  `);
  await db.exec(MIGRATION);
  await db.exec(MIGRATION);
  const { rows } = await db.query("select id, image_url, image_urls from public.nexgigs_shop_items order by id");
  assert.deepEqual(rows, [
    { id: 1, image_url: "https://x.test/a.jpg", image_urls: ["https://x.test/a.jpg", "https://x.test/b.jpg"] },
    { id: 2, image_url: null, image_urls: null },
    { id: 3, image_url: null, image_urls: null },
  ]);
  await db.exec("insert into public.nexgigs_shop_items (id, title, image_url, image_urls) values (4, 'New', 'https://x.test/n.jpg', array['https://x.test/n.jpg'])");
});

test("a table without media_urls (local test schemas) migrates too", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  await db.exec("create table public.nexgigs_shop_items (id int primary key, image_url text)");
  await db.exec(MIGRATION);
  const { rows } = await db.query("select column_name from information_schema.columns where table_name = 'nexgigs_shop_items' order by column_name");
  assert.deepEqual(rows.map((r) => r.column_name), ["id", "image_url", "image_urls"]);
});
