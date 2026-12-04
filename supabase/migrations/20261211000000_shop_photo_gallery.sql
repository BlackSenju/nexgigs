-- Uploaded shop photo galleries.
--
-- A shop's Photos section used to hold pasted links, which let a seller make
-- every visitor's browser load a picture from any server they liked. Owners
-- now upload gallery photos the same way as the shop banner and logo, so the
-- same rule from 20261210000000 applies to each photo: a member's own request
-- may only add a file from their own folder of the avatars bucket, and a shop
-- shows twelve photos at most. Photos already in a gallery are left alone and
-- can still be removed; only a photo being added is checked.
--
-- Rollback: re-run the nexgigs_storefront_images_guard() definition from
--   20261210000000_profile_and_shop_images.sql.

create or replace function public.nexgigs_storefront_images_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_old_gallery text[] := case when tg_op = 'UPDATE' then old.photo_gallery end;
begin
  if public.nexgigs_is_privileged_request() then
    return new;
  end if;
  if (new.hero_image_url is not null
        and new.hero_image_url is distinct from (case when tg_op = 'UPDATE' then old.hero_image_url end)
        and not public.nexgigs_is_own_image(new.hero_image_url, new.user_id))
     -- An icon logo stores an icon name, not a link.
     or (new.logo_kind = 'image' and new.logo_value is not null
        and (tg_op = 'INSERT' or new.logo_value is distinct from old.logo_value or old.logo_kind <> 'image')
        and not public.nexgigs_is_own_image(new.logo_value, new.user_id))
     or (new.photo_gallery is distinct from v_old_gallery
        and (cardinality(new.photo_gallery) > 12
          or exists (
            select 1
            from unnest(new.photo_gallery) as photo(url)
            -- A blank entry compares as unknown, so it counts as new and is refused.
            where not coalesce(photo.url = any(coalesce(v_old_gallery, '{}')), false)
              and not coalesce(public.nexgigs_is_own_image(photo.url, new.user_id), false)))) then
    raise exception 'Upload the image through NexGigs' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke execute on function public.nexgigs_storefront_images_guard() from public, anon, authenticated;
