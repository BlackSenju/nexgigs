-- Shop item photos.
--
-- The app has written image_url and image_urls on every new shop item since
-- April (createShopItem), and city search, storefronts and the listing page
-- read them, but no migration ever added them. Production only has the older
-- media_urls, which nothing writes, so new listings fail there. This adds the
-- two columns the app uses and copies any photos already in media_urls.

alter table public.nexgigs_shop_items
  add column if not exists image_urls text[],
  add column if not exists image_url text;

do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'nexgigs_shop_items' and column_name = 'media_urls') then
    update public.nexgigs_shop_items
    set image_urls = coalesce(image_urls, media_urls),
        image_url = coalesce(image_url, media_urls[1])
    where cardinality(media_urls) > 0 and (image_urls is null or image_url is null);
  end if;
end $$;
