-- NexGigs 2.0 Phase 1A: storefront moderation and stable store URLs.
--
-- 1. Status guard. The owner policy (storefront_owner_all) lets owners write
--    any column on their row, including status. Basic publishing is now free,
--    so suspension is the only real privilege boundary left, and it must be
--    enforced here, not only in server actions. Owners may move between draft
--    and published (once the store has a tagline and about section); only the
--    service role (admin tools) or a direct database session may suspend or
--    restore a store. Owners also can't delete a suspended store to start over.
--
-- 2. Slug history. When a store's slug changes, the old slug is recorded so
--    /store/<old-slug> can redirect to the current URL, and other stores can't
--    take it. Each store keeps at most 5 old slugs, so renaming in a loop can't
--    squat on unlimited names. The table has no client policies; public lookups
--    go through nexgigs_resolve_storefront_slug(), which only answers for
--    published stores.
--
-- Additive and idempotent. Rollback: drop the triggers, functions and table;
-- no existing data is changed.

-- ---------- 1. status guard ----------

create or replace function public.nexgigs_is_privileged_request()
returns boolean
language sql
stable
set search_path = ''
as $$
  -- Decided by the database role the statement runs as, not by JWT claims, so
  -- a token without a role claim can't fall through to "trusted". PostgREST
  -- switches to anon / authenticated for client requests; service_role and
  -- direct sessions (postgres, migrations, SQL editor) are trusted.
  select current_user not in ('anon', 'authenticated', 'authenticator');
$$;

create or replace function public.nexgigs_storefront_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.nexgigs_is_privileged_request() then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'New storefronts start as drafts' using errcode = '42501';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status = 'suspended' then
      raise exception 'A storefront under review cannot be deleted' using errcode = '42501';
    end if;
    return old;
  end if;

  -- UPDATE
  if new.id is distinct from old.id or new.user_id is distinct from old.user_id then
    raise exception 'Storefront ownership cannot be changed' using errcode = '42501';
  end if;
  if old.status = 'suspended' and new.status is distinct from old.status then
    raise exception 'This storefront is under review' using errcode = '42501';
  end if;
  if new.status = 'suspended' and old.status <> 'suspended' then
    raise exception 'Only NexGigs can suspend a storefront' using errcode = '42501';
  end if;
  if new.status = 'published' and old.status <> 'published' and (
       coalesce(btrim(new.tagline), '') = '' or coalesce(btrim(new.about_html), '') = ''
     ) then
    raise exception 'Add a tagline and about section before publishing' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists nexgigs_storefronts_guard on public.nexgigs_storefronts;
create trigger nexgigs_storefronts_guard
  before insert or update or delete on public.nexgigs_storefronts
  for each row execute function public.nexgigs_storefront_guard();

-- ---------- 2. slug history ----------

create table if not exists public.nexgigs_storefront_slug_history (
  id            uuid primary key default gen_random_uuid(),
  storefront_id uuid not null references public.nexgigs_storefronts(id) on delete cascade,
  old_slug      text not null unique,
  created_at    timestamptz not null default now()
);

create index if not exists nexgigs_storefront_slug_history_storefront_idx
  on public.nexgigs_storefront_slug_history (storefront_id, created_at desc);

alter table public.nexgigs_storefront_slug_history enable row level security;
-- No policies on purpose: only the service role and the definer functions read it.

create or replace function public.nexgigs_storefront_track_slug()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Serialize concurrent claims on the same slugs (rename x->y racing someone
  -- claiming x). Lock in a fixed order so two renames can't deadlock.
  if tg_op = 'UPDATE' and new.slug is distinct from old.slug then
    perform pg_advisory_xact_lock(hashtext('nexgigs_storefront_slug:' || least(old.slug, new.slug)));
    perform pg_advisory_xact_lock(hashtext('nexgigs_storefront_slug:' || greatest(old.slug, new.slug)));
  else
    perform pg_advisory_xact_lock(hashtext('nexgigs_storefront_slug:' || new.slug));
  end if;

  -- A slug that another store used before stays theirs (it redirects to them).
  if exists (
    select 1 from public.nexgigs_storefront_slug_history h
    where h.old_slug = new.slug and h.storefront_id <> new.id
  ) then
    raise exception 'That URL is already taken' using errcode = '23505';
  end if;

  if tg_op = 'UPDATE' and new.slug is distinct from old.slug then
    insert into public.nexgigs_storefront_slug_history (storefront_id, old_slug)
    values (old.id, old.slug)
    on conflict (old_slug) do nothing;

    -- Keep only the 5 most recent old slugs per store.
    delete from public.nexgigs_storefront_slug_history h
    where h.storefront_id = new.id
      and h.id not in (
        select k.id from public.nexgigs_storefront_slug_history k
        where k.storefront_id = new.id
        order by k.created_at desc, k.id desc
        limit 5
      );
  end if;

  -- Switching back to one of your own earlier slugs makes it current again.
  delete from public.nexgigs_storefront_slug_history h
  where h.old_slug = new.slug and h.storefront_id = new.id;

  return new;
end;
$$;

drop trigger if exists nexgigs_storefronts_track_slug on public.nexgigs_storefronts;
create trigger nexgigs_storefronts_track_slug
  before insert or update of slug on public.nexgigs_storefronts
  for each row execute function public.nexgigs_storefront_track_slug();

-- Public lookup: current slug for an old one, only when that store is published.
create or replace function public.nexgigs_resolve_storefront_slug(p_slug text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select s.slug
  from public.nexgigs_storefront_slug_history h
  join public.nexgigs_storefronts s on s.id = h.storefront_id
  where h.old_slug = p_slug and s.status = 'published'
  limit 1;
$$;

revoke all on function public.nexgigs_resolve_storefront_slug(text) from public;
grant execute on function public.nexgigs_resolve_storefront_slug(text) to anon, authenticated;
revoke all on function public.nexgigs_storefront_track_slug() from public;
