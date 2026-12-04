-- Admin tools for account deletions (builds on 20261212000000).
--
-- 1. A member who can't sign in can email support; an admin finds them by
--    email and starts the same 30 days the member would, with a note of how
--    they asked. The same blockers apply, and the member gets the same email.
-- 2. An admin can cancel a deletion on the member's behalf.
-- 3. Accounts the daily job postponed (something new opened during the 30
--    days) and erased accounts whose clean-up steps failed (files, paid plan,
--    sign-in) show up for an admin to look at, instead of only in the logs.
--
-- The bookkeeping lives in its own server-only table rather than on the
-- profile, so the profile guard needs no change. Members' own "delete" and
-- "keep" go through the same start and stop functions as the admin's.
--
-- Additive and idempotent. Rollback: drop the functions created here,
-- restore nexgigs_request_account_deletion and nexgigs_cancel_account_deletion
-- from 20261212000000, then drop nexgigs_account_deletions.

create table if not exists public.nexgigs_account_deletions (
  user_id uuid primary key references public.nexgigs_profiles(id) on delete cascade,
  -- The admin who started it; null when the member asked themselves.
  requested_by uuid references public.nexgigs_profiles(id) on delete set null,
  -- How the request reached us, e.g. "Emailed support from the account's address on Dec 1".
  request_note text check (request_note is null or char_length(request_note) <= 500),
  postponed_count integer not null default 0,
  last_postponed_at timestamptz,
  -- What was still open the last time the erase had to wait.
  open_items jsonb,
  -- Steps after the erase that failed (files, plan, signIn, audit), to retry by hand.
  erase_problems text[] not null default '{}',
  updated_at timestamptz not null default now()
);

alter table public.nexgigs_account_deletions enable row level security;
-- No policies: only the server (service role) reads or writes it.
revoke all on public.nexgigs_account_deletions from public, anon, authenticated;
grant select, insert, update, delete on public.nexgigs_account_deletions to service_role;

create index if not exists nexgigs_account_deletions_problems_idx
  on public.nexgigs_account_deletions (updated_at)
  where cardinality(erase_problems) > 0;


-- ── Starting and stopping the 30 days, for anyone ───────────────────────

-- Starts the 30 days for p_user_id. Asking again keeps the first date.
-- Closes the shop if it's open, and notes that, so keeping the account
-- reopens only a shop this closed. p_by is the admin who started it, or
-- null when the member did.
create or replace function public.nexgigs_start_account_deletion(p_user_id uuid, p_by uuid, p_note text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.nexgigs_profiles%rowtype;
  v_now timestamptz := now();
begin
  select * into v_profile from public.nexgigs_profiles where id = p_user_id for update;
  if not found then
    raise exception 'That member wasn''t found' using errcode = 'P0002';
  end if;
  if v_profile.erased_at is not null then
    raise exception 'This account is already deleted' using errcode = '22023';
  end if;
  if v_profile.deletion_requested_at is not null then
    return v_profile.deletion_scheduled_for;
  end if;
  if jsonb_array_length(public.nexgigs_deletion_blockers(p_user_id)) > 0 then
    raise exception 'Finish your open orders and gigs before deleting your account'
      using errcode = 'P0001';
  end if;

  update public.nexgigs_profiles
  set deletion_requested_at = v_now,
      deletion_scheduled_for = v_now + interval '30 days',
      shop_closed_at = coalesce(shop_closed_at, v_now),
      shop_closed_for_deletion = (shop_closed_at is null)
  where id = p_user_id;

  insert into public.nexgigs_account_deletions as d (user_id, requested_by, request_note, updated_at)
  values (p_user_id, p_by, nullif(btrim(coalesce(p_note, '')), ''), v_now)
  on conflict (user_id) do update
    set requested_by = excluded.requested_by, request_note = excluded.request_note,
        postponed_count = 0, last_postponed_at = null, open_items = null, updated_at = v_now;

  return v_now + interval '30 days';
end;
$$;

-- Undoes a deletion request during the 30 days and reopens the shop if the
-- request closed it. Returns true if there was a request to undo.
create or replace function public.nexgigs_stop_account_deletion(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.nexgigs_profiles%rowtype;
begin
  select * into v_profile from public.nexgigs_profiles where id = p_user_id for update;
  if not found or v_profile.erased_at is not null then
    raise exception 'This account is already deleted' using errcode = '22023';
  end if;
  if v_profile.deletion_requested_at is null then
    return false;
  end if;
  update public.nexgigs_profiles
  set deletion_requested_at = null,
      deletion_scheduled_for = null,
      shop_closed_at = case when shop_closed_for_deletion then null else shop_closed_at end,
      shop_closed_for_deletion = false
  where id = p_user_id;
  delete from public.nexgigs_account_deletions where user_id = p_user_id;
  return true;
end;
$$;

-- The member's own "Delete my account" and "Keep my account", now through
-- the functions above. Same names, arguments and errors as before.
create or replace function public.nexgigs_request_account_deletion()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to delete your account' using errcode = '42501';
  end if;
  return public.nexgigs_start_account_deletion(auth.uid(), null, null);
end;
$$;

create or replace function public.nexgigs_cancel_account_deletion()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to keep your account' using errcode = '42501';
  end if;
  return public.nexgigs_stop_account_deletion(auth.uid());
end;
$$;


-- ── What the daily job notes for an admin ───────────────────────────────

-- The erase had to wait: count it and keep what was open.
create or replace function public.nexgigs_note_deletion_postponed(p_user_id uuid, p_open_items jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.nexgigs_account_deletions as d (user_id, postponed_count, last_postponed_at, open_items, updated_at)
  values (p_user_id, 1, now(), coalesce(p_open_items, '[]'::jsonb), now())
  on conflict (user_id) do update
    set postponed_count = d.postponed_count + 1, last_postponed_at = now(),
        open_items = excluded.open_items, updated_at = now();
$$;

-- The clean-up steps after an erase that failed; an empty list clears them.
create or replace function public.nexgigs_note_erase_problems(p_user_id uuid, p_problems text[])
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.nexgigs_account_deletions as d (user_id, erase_problems, updated_at)
  values (p_user_id, coalesce(p_problems, '{}'), now())
  on conflict (user_id) do update
    set erase_problems = excluded.erase_problems, updated_at = now();
$$;


-- ── For the admin page ──────────────────────────────────────────────────

-- A member by the email they sign in with, for requests sent to support.
create or replace function public.nexgigs_admin_find_member(p_email text)
returns table (
  id uuid, email text, first_name text, last_initial text,
  deletion_scheduled_for timestamptz, erased_at timestamptz, suspended boolean, blockers jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, u.email::text, p.first_name, p.last_initial, p.deletion_scheduled_for, p.erased_at,
    public.nexgigs_is_suspended(p.id) and p.deletion_requested_at is null and p.erased_at is null,
    public.nexgigs_deletion_blockers(p.id)
  from auth.users u
  join public.nexgigs_profiles p on p.id = u.id
  where lower(u.email) = lower(btrim(coalesce(p_email, '')))
  limit 1;
$$;

-- Everyone waiting out the 30 days, soonest first, then erased accounts
-- whose clean-up still needs a hand.
create or replace function public.nexgigs_admin_deletion_queue()
returns table (
  id uuid, email text, first_name text, last_initial text, state text,
  requested_at timestamptz, scheduled_for timestamptz, erased_at timestamptz,
  requested_by uuid, requested_by_name text, request_note text,
  postponed_count integer, open_items jsonb, erase_problems text[], blockers jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, u.email::text, p.first_name, p.last_initial,
    case when p.erased_at is not null then 'cleanup' else 'waiting' end,
    p.deletion_requested_at, p.deletion_scheduled_for, p.erased_at,
    d.requested_by,
    (select a.first_name || coalesce(' ' || nullif(a.last_initial, '') || '.', '')
     from public.nexgigs_profiles a where a.id = d.requested_by),
    d.request_note, coalesce(d.postponed_count, 0), d.open_items, coalesce(d.erase_problems, '{}'),
    case when p.erased_at is null then public.nexgigs_deletion_blockers(p.id) else '[]'::jsonb end
  from public.nexgigs_profiles p
  left join auth.users u on u.id = p.id
  left join public.nexgigs_account_deletions d on d.user_id = p.id
  where (p.deletion_requested_at is not null and p.erased_at is null)
     or (p.erased_at is not null and cardinality(coalesce(d.erase_problems, '{}')) > 0)
  order by (p.erased_at is not null), p.deletion_scheduled_for nulls last, p.erased_at desc
  limit 200;
$$;


-- ── Who may call what ───────────────────────────────────────────────────
-- Only the server: the admin page checks is_admin before calling these.

revoke execute on function public.nexgigs_start_account_deletion(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.nexgigs_stop_account_deletion(uuid) from public, anon, authenticated;
revoke execute on function public.nexgigs_note_deletion_postponed(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.nexgigs_note_erase_problems(uuid, text[]) from public, anon, authenticated;
revoke execute on function public.nexgigs_admin_find_member(text) from public, anon, authenticated;
revoke execute on function public.nexgigs_admin_deletion_queue() from public, anon, authenticated;
grant execute on function public.nexgigs_start_account_deletion(uuid, uuid, text) to service_role;
grant execute on function public.nexgigs_stop_account_deletion(uuid) to service_role;
grant execute on function public.nexgigs_note_deletion_postponed(uuid, jsonb) to service_role;
grant execute on function public.nexgigs_note_erase_problems(uuid, text[]) to service_role;
grant execute on function public.nexgigs_admin_find_member(text) to service_role;
grant execute on function public.nexgigs_admin_deletion_queue() to service_role;

-- The member functions keep the grants they had in 20261212000000; restated
-- so this file reads complete on its own.
revoke execute on function public.nexgigs_request_account_deletion() from public, anon;
revoke execute on function public.nexgigs_cancel_account_deletion() from public, anon;
grant execute on function public.nexgigs_request_account_deletion() to authenticated, service_role;
grant execute on function public.nexgigs_cancel_account_deletion() to authenticated, service_role;
