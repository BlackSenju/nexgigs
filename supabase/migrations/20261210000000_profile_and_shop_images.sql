-- Profile banners, business logo and banner, and uploaded shop images.
--
-- Members get a banner on their profile, and a business gets its own logo and
-- banner, separate from the person's photo. Shops already had a hero image and
-- a logo, but only as a pasted link; the app now uploads them instead.
--
-- Every one of these images is a public picture that other people's browsers
-- load. A pasted link to someone else's server would let that server see who
-- views the page, so a member's own request may only point them at a file in
-- that member's own folder of the avatars bucket (the folder the storage
-- policies already limit to its owner). The server and the dashboard are not
-- limited, so Google sign-in photos still work. Values already saved are left
-- alone; only a change is checked.
--
-- Rollback: drop trigger nexgigs_profile_images_guard on public.nexgigs_profiles;
--   drop trigger nexgigs_storefront_images_guard on public.nexgigs_storefronts;
--   drop function public.nexgigs_profile_images_guard();
--   drop function public.nexgigs_storefront_images_guard();
--   drop function public.nexgigs_is_own_image(text, uuid);
--   revoke select (banner_url, business_banner_url) on public.nexgigs_profiles from anon, authenticated;
--   alter table public.nexgigs_profiles drop column banner_url, drop column business_banner_url;

create or replace function public.nexgigs_is_privileged_request()
returns boolean
language sql
stable
set search_path = ''
as $$
  select current_user not in ('anon', 'authenticated', 'authenticator');
$$;

alter table public.nexgigs_profiles
  add column if not exists banner_url text,
  add column if not exists business_banner_url text;

-- Profile columns are private unless granted (20261206000000); these are public.
grant select (banner_url, business_banner_url) on public.nexgigs_profiles to anon, authenticated;

-- True when the link is a file directly inside the owner's avatars folder on
-- this project's own storage. The project's address comes from the issuer of
-- the caller's sign-in token (https://<project>/auth/v1), so the same
-- migration pins staging to staging and production to production. With no
-- such token there is nothing to compare against, and the link is refused.
create or replace function public.nexgigs_is_own_image(p_url text, p_owner uuid)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_origin text := regexp_replace(
    coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'iss', ''),
    '/auth/v1/?$', '');
  v_prefix text;
begin
  if v_origin !~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?$' then
    return false;
  end if;
  v_prefix := v_origin || '/storage/v1/object/public/avatars/' || p_owner::text || '/';
  return starts_with(p_url, v_prefix)
    and substr(p_url, length(v_prefix) + 1) ~ '^[A-Za-z0-9_-]+\.(jpe?g|png|webp|gif)$';
end;
$$;

create or replace function public.nexgigs_profile_images_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.nexgigs_is_privileged_request() then
    return new;
  end if;
  if (new.avatar_url is not null
        and new.avatar_url is distinct from (case when tg_op = 'UPDATE' then old.avatar_url end)
        and not public.nexgigs_is_own_image(new.avatar_url, new.id))
     or (new.banner_url is not null
        and new.banner_url is distinct from (case when tg_op = 'UPDATE' then old.banner_url end)
        and not public.nexgigs_is_own_image(new.banner_url, new.id))
     or (new.business_logo_url is not null
        and new.business_logo_url is distinct from (case when tg_op = 'UPDATE' then old.business_logo_url end)
        and not public.nexgigs_is_own_image(new.business_logo_url, new.id))
     or (new.business_banner_url is not null
        and new.business_banner_url is distinct from (case when tg_op = 'UPDATE' then old.business_banner_url end)
        and not public.nexgigs_is_own_image(new.business_banner_url, new.id)) then
    raise exception 'Upload the image through NexGigs' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists nexgigs_profile_images_guard on public.nexgigs_profiles;
create trigger nexgigs_profile_images_guard
  before insert or update on public.nexgigs_profiles
  for each row execute function public.nexgigs_profile_images_guard();

create or replace function public.nexgigs_storefront_images_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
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
        and not public.nexgigs_is_own_image(new.logo_value, new.user_id)) then
    raise exception 'Upload the image through NexGigs' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists nexgigs_storefront_images_guard on public.nexgigs_storefronts;
create trigger nexgigs_storefront_images_guard
  before insert or update on public.nexgigs_storefronts
  for each row execute function public.nexgigs_storefront_images_guard();

revoke execute on function public.nexgigs_profile_images_guard() from public, anon, authenticated;
revoke execute on function public.nexgigs_storefront_images_guard() from public, anon, authenticated;
