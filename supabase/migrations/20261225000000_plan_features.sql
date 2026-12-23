-- What the plan features need from the database. AI limits first: one step
-- that checks and counts a use, which members can't call or fake. Then two
-- Pro and Elite features that need somewhere to keep things:
--
--   nexgigs_earnings_goals  A member's own daily, weekly and monthly goals.
--                           They read their own; the server saves them after
--                           checking the plan.
--   nexgigs_demand_alerts   When a member was last told a category is busy
--                           near them, so it's at most once a week each.
--                           Server only.
--
-- High demand (owner, Dec 22): 3 or more open gigs near a gigger, in a
-- category they work in, with fewer than 3 applicants each. "Near" is within
-- 25 miles when both places are known, otherwise the same city. Gigs older
-- than 30 days are left out, so nobody is sent to one its poster forgot.
--
-- Locations are compared in here and never returned.
--
-- Additive and idempotent, and safe to apply before the code that uses it.
-- Rollback: drop the trigger nexgigs_profiles_plan_features on
-- nexgigs_profiles, the four new functions below, then the two tables, and
-- put record_ai_usage back as it is in 20261204000000.

-- Counts one use of an AI feature and says whether it was allowed, under a
-- lock per member, so requests sent together can't all pass the check. A
-- null limit still counts, but never refuses. A feature with a key after a
-- colon (instant_match:<gig>) counts once a day per key: asking again for the
-- same one answers 'counted' and uses nothing. `used` is today's total.
create or replace function public.nexgigs_ai_claim(p_user_id uuid, p_feature text, p_limit integer)
returns table (outcome text, claim_id uuid, used integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_bucket text := split_part(p_feature, ':', 1);
  v_used integer;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('nexgigs_ai:' || p_user_id::text || ':' || v_bucket, 0));
  select count(*)::integer into v_used from public.nexgigs_ai_usage u
  where u.user_id = p_user_id and split_part(u.feature, ':', 1) = v_bucket
    and u.used_at > now() - interval '24 hours';
  if v_bucket <> p_feature and exists (
    select 1 from public.nexgigs_ai_usage u
    where u.user_id = p_user_id and u.feature = p_feature and u.used_at > now() - interval '24 hours'
  ) then
    return query select 'counted'::text, null::uuid, v_used;
  elsif p_limit is not null and v_used >= p_limit then
    return query select 'full'::text, null::uuid, v_used;
  else
    insert into public.nexgigs_ai_usage (user_id, feature) values (p_user_id, p_feature) returning id into v_id;
    return query select 'claimed'::text, v_id, v_used + 1;
  end if;
end $$;

-- Members can still call this one for their own account. Extra rows only use
-- up their own allowance, except for Instant Match, where a row also means
-- "this gig was already matched today": so not that one.
create or replace function public.record_ai_usage(p_user_id uuid, p_feature text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_user_id is distinct from auth.uid() or p_feature like 'instant\_match%' then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.nexgigs_ai_usage (user_id, feature) values (p_user_id, p_feature);
end $$;

create table if not exists public.nexgigs_earnings_goals (
  user_id uuid primary key references public.nexgigs_profiles(id) on delete cascade,
  daily integer not null check (daily between 1 and 100000),
  weekly integer not null check (weekly between 1 and 100000),
  monthly integer not null check (monthly between 1 and 100000),
  updated_at timestamptz not null default now()
);

alter table public.nexgigs_earnings_goals enable row level security;
revoke all on public.nexgigs_earnings_goals from public, anon, authenticated;
grant select on public.nexgigs_earnings_goals to authenticated;
grant select, insert, update, delete on public.nexgigs_earnings_goals to service_role;
drop policy if exists "Members read their own goals" on public.nexgigs_earnings_goals;
create policy "Members read their own goals" on public.nexgigs_earnings_goals
  for select to authenticated using (user_id = auth.uid());

create table if not exists public.nexgigs_demand_alerts (
  user_id uuid not null references public.nexgigs_profiles(id) on delete cascade,
  category text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, category)
);

alter table public.nexgigs_demand_alerts enable row level security;
-- No policies: nobody reads or writes it from the browser.
revoke all on public.nexgigs_demand_alerts from public, anon, authenticated;
grant select, insert, update, delete on public.nexgigs_demand_alerts to service_role;

-- Who is due an alert, for which categories, and how many gigs each has.
-- The daily job never runs at exactly the same minute, so a week is counted
-- a few hours short: otherwise an alert could slip a day every week.
create or replace function public.nexgigs_demand_due()
returns table (user_id uuid, category text, gigs integer)
language sql stable security definer set search_path = '' as $$
  with giggers as (
    select distinct p.id, s.category, p.latitude::double precision as lat, p.longitude::double precision as lng,
      lower(btrim(coalesce(p.city, ''))) as city, lower(btrim(coalesce(p.state, ''))) as state
    from public.nexgigs_profiles p
    join public.nexgigs_subscriptions plan on plan.user_id = p.id
      and plan.status = 'active' and plan.tier in ('pro', 'elite')
    join public.nexgigs_skills s on s.user_id = p.id
    where p.is_gigger and p.deletion_requested_at is null and p.erased_at is null
      and not public.nexgigs_is_suspended(p.id)
      and not exists (
        select 1 from public.nexgigs_demand_alerts a
        where a.user_id = p.id and a.category = s.category and a.sent_at > now() - interval '6 days 20 hours')
  ),
  open_gigs as (
    select j.id, j.poster_id, j.category, j.latitude::double precision as lat, j.longitude::double precision as lng,
      lower(btrim(coalesce(j.city, ''))) as city, lower(btrim(coalesce(j.state, ''))) as state
    from public.nexgigs_jobs j
    where j.status = 'open' and not coalesce(j.is_remote, false)
      and coalesce(j.applications_count, 0) < 3
      and j.created_at > now() - interval '30 days'
      and j.poster_id is not null and not public.nexgigs_is_suspended(j.poster_id)
  )
  select g.id, g.category, count(*)::integer
  from giggers g
  join open_gigs j on j.category = g.category and j.poster_id <> g.id
  where case
      when g.lat is not null and g.lng is not null and j.lat is not null and j.lng is not null then
        -- Great-circle miles; least() keeps rounding from pushing asin past 1.
        3958.8 * 2 * asin(least(1, sqrt(
          power(sin(radians(j.lat - g.lat) / 2), 2)
          + cos(radians(g.lat)) * cos(radians(j.lat)) * power(sin(radians(j.lng - g.lng) / 2), 2)))) <= 25
      else g.city <> '' and g.city = j.city and g.state = j.state
    end
    and not public.nexgigs_users_blocked(g.id, j.poster_id)
    and not exists (select 1 from public.nexgigs_applications a where a.job_id = j.id and a.gigger_id = g.id)
  group by g.id, g.category
  having count(*) >= 3
  order by g.id, g.category;
$$;

-- Marks categories as alerted and returns the ones that were really due, in
-- one step, so two runs at once can't both send the same alert.
create or replace function public.nexgigs_demand_claim(p_user_id uuid, p_categories text[])
returns setof text
language sql security definer set search_path = '' as $$
  insert into public.nexgigs_demand_alerts as a (user_id, category)
  select distinct p_user_id, c from unnest(p_categories) as c where c is not null
  on conflict (user_id, category) do update set sent_at = now()
    where a.sent_at <= now() - interval '6 days 20 hours'
  returning a.category;
$$;

-- An erased account keeps a blank profile row, so nothing cascades: clear
-- these when it happens.
create or replace function public.nexgigs_plan_features_erase()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.nexgigs_earnings_goals where user_id = new.id;
  delete from public.nexgigs_demand_alerts where user_id = new.id;
  return null;
end $$;

drop trigger if exists nexgigs_profiles_plan_features on public.nexgigs_profiles;
create trigger nexgigs_profiles_plan_features
  after update on public.nexgigs_profiles
  for each row when (new.erased_at is not null and old.erased_at is null)
  execute function public.nexgigs_plan_features_erase();

revoke execute on function public.nexgigs_ai_claim(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.nexgigs_ai_claim(uuid, text, integer) to service_role;
revoke execute on function public.nexgigs_demand_due() from public, anon, authenticated;
revoke execute on function public.nexgigs_demand_claim(uuid, text[]) from public, anon, authenticated;
revoke execute on function public.nexgigs_plan_features_erase() from public, anon, authenticated;
grant execute on function public.nexgigs_demand_due() to service_role;
grant execute on function public.nexgigs_demand_claim(uuid, text[]) to service_role;
