-- XP for finished gigs, given by the database (owner, Dec 22: a level badge
-- as the reward, and both people earn XP when a gig is paid out).
--
-- Until now the app tried to write XP as the member. The history table
-- refused it, and the totals table let members set their own XP and level.
-- Now one function works out what a finished gig is worth, triggers call it
-- when a payout finishes or a review is saved or shown, and nobody but the
-- server can write either table.
--
--   Both people   100  the gig was finished and paid out
--   Gigger        500  first gig, then 200 / 500 / 1,500 / 3,000 at 5 / 10 / 25 / 50
--   Reviewer       50  a written review of more than 20 characters
--   Reviewed       75  a 5-star review (4.5 or more), once the review shows
--
-- The amounts and levels are also in src/lib/constants.ts, for the XP page;
-- tests/xp-awards.test.cjs checks that the two agree.
--
-- nexgigs_user_xp is public, so total_earned is left alone there: the app
-- adds up a member's earnings from their own hires.
--
-- Additive and idempotent, and safe to apply before the code that uses it.
-- Rollback: drop the triggers nexgigs_hired_jobs_xp and nexgigs_ratings_xp,
-- then the six functions and the index nexgigs_xp_once.

-- ── Levels ──────────────────────────────────────────────────────────────────
create or replace function public.nexgigs_level_for_xp(p_xp integer)
returns table (level integer, title text, xp_to_next integer)
language sql immutable set search_path = '' as $$
  with steps (step, name, needs) as (values
    (1, 'Task Starter', 0), (2, 'Side Hustler', 500), (3, 'Community Helper', 1500), (4, 'Trusted Tasker', 3500),
    (5, 'Seasoned Gigger', 7500), (6, 'Gig Master', 15000), (7, 'Community Pillar', 30000), (8, 'NexGigs Legend', 50000))
  select s.step, s.name, coalesce((select min(n.needs) from steps n where n.needs > p_xp) - p_xp, 0)
  from steps s where s.needs <= greatest(p_xp, 0)
  order by s.needs desc limit 1
$$;

-- ── Each award happens once ─────────────────────────────────────────────────
-- job_id holds the hire (nexgigs_hired_jobs.id). Bonuses have none, so they
-- are once per member.
create unique index if not exists nexgigs_xp_once on public.nexgigs_xp
  (user_id, action_type, (coalesce(job_id, '00000000-0000-0000-0000-000000000000'::uuid)));

-- Totals always come from the history and the finished gigs, so they can't drift.
create or replace function public.nexgigs_xp_recompute(p_user_id uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.nexgigs_user_xp (user_id, total_xp, current_level, level_title, xp_to_next_level,
    gigs_completed, last_gig_date, last_updated)
  select p.id, x.total, l.level, l.title, l.xp_to_next, g.done, g.last_day, now()
  from public.nexgigs_profiles p
  cross join lateral (select coalesce(sum(e.xp_amount), 0)::integer as total
    from public.nexgigs_xp e where e.user_id = p.id) x
  cross join lateral public.nexgigs_level_for_xp(x.total) l
  cross join lateral (select count(*)::integer as done, max(h.completed_at)::date as last_day
    from public.nexgigs_hired_jobs h
    where h.gigger_id = p.id and h.status in ('completed', 'payment_released')) g
  where p.id = p_user_id and p.erased_at is null
  on conflict (user_id) do update set
    total_xp = excluded.total_xp, current_level = excluded.current_level, level_title = excluded.level_title,
    xp_to_next_level = excluded.xp_to_next_level, gigs_completed = excluded.gigs_completed,
    last_gig_date = excluded.last_gig_date, last_updated = excluded.last_updated;
$$;

-- Everything one finished gig is worth so far. Safe to call any number of
-- times: only what's missing is added. Returns how many awards were added.
create or replace function public.nexgigs_xp_for_hire(p_hired_job_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_hire public.nexgigs_hired_jobs%rowtype;
  v_done integer;
  v_added integer;
begin
  select * into v_hire from public.nexgigs_hired_jobs
  where id = p_hired_job_id and status in ('completed', 'payment_released');
  if not found then return 0; end if;

  -- One at a time per member, always locked in the same order.
  perform pg_advisory_xact_lock(hashtextextended('nexgigs_xp:' || least(v_hire.poster_id, v_hire.gigger_id)::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('nexgigs_xp:' || greatest(v_hire.poster_id, v_hire.gigger_id)::text, 0));

  select count(*) into v_done from public.nexgigs_hired_jobs
  where gigger_id = v_hire.gigger_id and status in ('completed', 'payment_released');

  insert into public.nexgigs_xp (user_id, xp_amount, action_type, job_id, description)
  select a.user_id, a.xp, a.action, a.hire_id, a.label
  from (
    select v_hire.gigger_id as user_id, 100 as xp, 'gig_complete' as action, v_hire.id as hire_id, 'Finished a gig' as label
    union all
    select v_hire.poster_id, 100, 'gig_complete', v_hire.id, 'A gig you hired for was finished'
    union all
    select v_hire.gigger_id, b.xp, b.action, null::uuid, b.label
    from (values
      (1, 500, 'first_gig_ever', 'Finished your first gig'),
      (5, 200, 'five_gigs_milestone', 'Finished 5 gigs'),
      (10, 500, 'ten_gigs_milestone', 'Finished 10 gigs'),
      (25, 1500, 'twentyfive_gigs_milestone', 'Finished 25 gigs'),
      (50, 3000, 'fifty_gigs_milestone', 'Finished 50 gigs')) as b (gigs, xp, action, label)
    where v_done >= b.gigs
    union all
    select r.rater_id, 50, 'detailed_review_left', v_hire.id, 'Wrote a review'
    from public.nexgigs_ratings r
    where r.job_id = v_hire.id and char_length(btrim(coalesce(r.review_text, ''))) > 20
    union all
    -- Only once it shows: XP arriving early would give a hidden review away.
    select r.ratee_id, 75, 'five_star_rating', v_hire.id, 'Got a 5-star review'
    from public.nexgigs_ratings r
    where r.job_id = v_hire.id and r.visible_at is not null and r.overall_score >= 4.5
  ) a
  join public.nexgigs_profiles p on p.id = a.user_id and p.erased_at is null
  on conflict do nothing;
  get diagnostics v_added = row_count;

  perform public.nexgigs_xp_recompute(v_hire.poster_id);
  perform public.nexgigs_xp_recompute(v_hire.gigger_id);
  return v_added;
end $$;

-- ── When it runs ────────────────────────────────────────────────────────────
-- A payout or review must never fail because of XP, so a problem (or a wait
-- of over 2 seconds) is logged and left for the daily catch-up.
create or replace function public.nexgigs_xp_on_hire()
returns trigger language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
begin
  begin
    perform public.nexgigs_xp_for_hire(new.id);
  exception when others then
    raise warning 'XP for hire % failed: %', new.id, sqlerrm;
  end;
  return null;
end $$;

create or replace function public.nexgigs_xp_on_rating()
returns trigger language plpgsql security definer set search_path = '' set lock_timeout = '2s' as $$
begin
  begin
    perform public.nexgigs_xp_for_hire(new.job_id);
  exception when others then
    raise warning 'XP for the review of hire % failed: %', new.job_id, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists nexgigs_hired_jobs_xp on public.nexgigs_hired_jobs;
create trigger nexgigs_hired_jobs_xp after update of status on public.nexgigs_hired_jobs
  for each row when (new.status = 'completed' and old.status is distinct from new.status)
  execute function public.nexgigs_xp_on_hire();

drop trigger if exists nexgigs_ratings_xp on public.nexgigs_ratings;
create trigger nexgigs_ratings_xp after insert or update of visible_at on public.nexgigs_ratings
  for each row execute function public.nexgigs_xp_on_rating();

-- Daily, from /api/cron/gig-payments: anything a trigger couldn't give. Goes
-- back 45 days, well past the 14 days a review can take to show. It checks
-- every one of those gigs in one go: split it up if that's ever thousands.
create or replace function public.nexgigs_xp_catch_up()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_total integer := 0;
  r record;
begin
  for r in select h.id from public.nexgigs_hired_jobs h
           where h.status in ('completed', 'payment_released') and h.completed_at > now() - interval '45 days'
           order by h.completed_at loop
    begin
      v_total := v_total + public.nexgigs_xp_for_hire(r.id);
    exception when others then
      raise warning 'XP catch-up for hire % failed: %', r.id, sqlerrm;
    end;
  end loop;
  return v_total;
end $$;

-- ── Access ──────────────────────────────────────────────────────────────────
drop policy if exists "Users manage own XP" on public.nexgigs_user_xp;
revoke insert, update, delete, truncate on public.nexgigs_user_xp from public, anon, authenticated;
revoke insert, update, delete, truncate on public.nexgigs_xp from public, anon, authenticated;
-- Credits were for the old rewards shop. Nothing uses them, so nobody adds their own.
drop policy if exists "Users can add own credits" on public.nexgigs_credits;
revoke insert on public.nexgigs_credits from public, anon, authenticated;

revoke execute on function public.nexgigs_level_for_xp(integer) from public, anon, authenticated;
revoke execute on function public.nexgigs_xp_recompute(uuid) from public, anon, authenticated;
revoke execute on function public.nexgigs_xp_for_hire(uuid) from public, anon, authenticated;
revoke execute on function public.nexgigs_xp_on_hire() from public, anon, authenticated;
revoke execute on function public.nexgigs_xp_on_rating() from public, anon, authenticated;
revoke execute on function public.nexgigs_xp_catch_up() from public, anon, authenticated;
grant execute on function public.nexgigs_level_for_xp(integer) to service_role;
grant execute on function public.nexgigs_xp_recompute(uuid) to service_role;
grant execute on function public.nexgigs_xp_for_hire(uuid) to service_role;
grant execute on function public.nexgigs_xp_catch_up() to service_role;

-- ── Start from the truth ────────────────────────────────────────────────────
-- Members could set their own totals until now, so every row is worked out
-- again from the history. (Dec 22: all 14 live rows were 0, with no history.)
select public.nexgigs_xp_catch_up();
select public.nexgigs_xp_recompute(x.user_id) from public.nexgigs_user_xp x;
