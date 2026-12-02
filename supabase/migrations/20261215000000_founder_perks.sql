-- Founding 100 perks: the Founding member badge and 6 months of a paid plan.
--
-- A founder signs up on /founders with only an email. When an account signs
-- in with that same (confirmed) email, the server links the two: the
-- founder row gets the account's id, and the account gets a badge. An admin
-- can link a different email from the Founders tab.
--
-- The free months are an ordinary nexgigs_subscriptions row marked
-- founder_perk, so every existing plan check (status = 'active', tier)
-- treats it like a paid plan. It has no Stripe subscription. Everyone's six
-- months run from one launch day (NEXGIGS_LAUNCH_DATE); until that is set the
-- row has no end date. A daily job fills in the end date and switches rows
-- off when they run out.
--
-- Server-only writes throughout: members can read badges, and nothing else
-- here is writable by a browser.
--
-- Additive and idempotent. Rollback:
--   drop table public.nexgigs_founder_badges;
--   alter table public.nexgigs_subscriptions drop column founder_perk;
--   alter table public.nexgigs_founders drop column user_id, drop column linked_at,
--     drop column perk_plan, drop column perk_plan_chosen_at, drop column perk_plan_switched_at;

-- ── Founder ↔ account link and plan choice ──────────────────────────────────
alter table public.nexgigs_founders
  add column if not exists user_id uuid references auth.users(id) on delete set null,
  add column if not exists linked_at timestamptz,
  -- 'pro' (Pro Gigger) or 'business_starter', picked by the founder.
  add column if not exists perk_plan text,
  add column if not exists perk_plan_chosen_at timestamptz,
  -- Set the one time a founder switches plans; a second switch is refused.
  add column if not exists perk_plan_switched_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'nexgigs_founders_perk_plan_check') then
    alter table public.nexgigs_founders add constraint nexgigs_founders_perk_plan_check
      check (perk_plan is null or perk_plan in ('pro', 'business_starter'));
  end if;
end $$;

-- One founder row per account.
create unique index if not exists nexgigs_founders_user_id_key
  on public.nexgigs_founders (user_id) where user_id is not null;

-- ── The badge ───────────────────────────────────────────────────────────────
-- Its own table rather than a profile column, so it stays out of the profile
-- guard trigger and members can't set it on themselves. Anyone may read it:
-- it says only that a member is founder number N.
create table if not exists public.nexgigs_founder_badges (
  user_id uuid primary key references public.nexgigs_profiles(id) on delete cascade,
  founder_number smallint not null check (founder_number between 1 and 100),
  created_at timestamptz not null default now()
);

alter table public.nexgigs_founder_badges enable row level security;

drop policy if exists "Founder badges are public" on public.nexgigs_founder_badges;
create policy "Founder badges are public" on public.nexgigs_founder_badges
  for select using (true);

revoke all on public.nexgigs_founder_badges from public, anon, authenticated;
grant select on public.nexgigs_founder_badges to anon, authenticated;
grant select, insert, update, delete on public.nexgigs_founder_badges to service_role;

-- ── Free months as a subscription row ───────────────────────────────────────
alter table public.nexgigs_subscriptions
  add column if not exists founder_perk boolean not null default false;

create index if not exists nexgigs_subscriptions_founder_perk_idx
  on public.nexgigs_subscriptions (current_period_end) where founder_perk;

-- ── Linking ─────────────────────────────────────────────────────────────────
-- Founder number N is the founder's place among launch-area sign-ups by time,
-- the same order the welcome email used ("Founder #N"). Only 1 to 100 count.
create or replace function public.nexgigs_founder_numbers()
returns table (founder_id uuid, founder_number integer)
language sql
stable
security definer
set search_path = ''
as $$
  select ranked.id, ranked.n::integer
  from (
    select f.id, row_number() over (order by f.created_at, f.id) as n
    from public.nexgigs_founders f
    where f.in_launch_area
  ) ranked
  where ranked.n <= 100;
$$;

-- Links founders to accounts that sign in with the same confirmed email, and
-- gives each a badge. With p_user_id, only that account; without, everyone
-- not linked yet (the daily job). Returns how many were linked.
create or replace function public.nexgigs_link_founders(p_user_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_linked integer := 0;
  r record;
begin
  for r in
    select f.id as founder_id, nums.founder_number, u.id as user_id
    from public.nexgigs_founder_numbers() nums
    join public.nexgigs_founders f on f.id = nums.founder_id
    join auth.users u on lower(u.email) = lower(f.email)
    join public.nexgigs_profiles p on p.id = u.id
    where f.user_id is null
      and u.email_confirmed_at is not null
      and u.deleted_at is null
      and p.erased_at is null
      and (p_user_id is null or u.id = p_user_id)
      and not exists (select 1 from public.nexgigs_founders other where other.user_id = u.id)
  loop
    update public.nexgigs_founders set user_id = r.user_id, linked_at = now()
    where id = r.founder_id and user_id is null;
    if found then
      insert into public.nexgigs_founder_badges (user_id, founder_number)
      values (r.user_id, r.founder_number)
      on conflict (user_id) do update set founder_number = excluded.founder_number;
      v_linked := v_linked + 1;
    end if;
  end loop;
  return v_linked;
end;
$$;

-- An admin links a founder to an account that signs in with a different
-- email. Refuses waitlist rows, founders already linked and accounts that
-- already have a founder row. Returns the founder number.
create or replace function public.nexgigs_admin_link_founder(p_founder_id uuid, p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number integer;
begin
  select nums.founder_number into v_number
  from public.nexgigs_founder_numbers() nums where nums.founder_id = p_founder_id;
  if v_number is null then
    raise exception 'Only the first 100 in the launch area are founders' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.nexgigs_founders where user_id = p_user_id) then
    raise exception 'That account already has founder perks' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.nexgigs_profiles where id = p_user_id and erased_at is null) then
    raise exception 'No NexGigs account with that id' using errcode = 'P0001';
  end if;

  update public.nexgigs_founders set user_id = p_user_id, linked_at = now()
  where id = p_founder_id and user_id is null;
  if not found then
    raise exception 'That founder is already linked to an account' using errcode = 'P0001';
  end if;

  insert into public.nexgigs_founder_badges (user_id, founder_number)
  values (p_user_id, v_number)
  on conflict (user_id) do update set founder_number = excluded.founder_number;
  return v_number;
end;
$$;

revoke execute on function public.nexgigs_founder_numbers() from public, anon, authenticated;
revoke execute on function public.nexgigs_link_founders(uuid) from public, anon, authenticated;
revoke execute on function public.nexgigs_admin_link_founder(uuid, uuid) from public, anon, authenticated;
grant execute on function public.nexgigs_founder_numbers() to service_role;
grant execute on function public.nexgigs_link_founders(uuid) to service_role;
grant execute on function public.nexgigs_admin_link_founder(uuid, uuid) to service_role;
