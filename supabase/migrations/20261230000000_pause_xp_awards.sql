-- XP is hidden and no longer given (owner, Dec 30: "Hide it everywhere", and
-- keep the data so it can come back later).
--
-- nexgigs_user_xp also holds "gigs completed", which profiles, applications
-- and Instant Match show, so the triggers and the daily catch-up stay on. Only
-- nexgigs_xp_for_hire changes: it keeps that count right and gives no XP.
--
-- Nothing is deleted: every XP entry, total and level stays as it is.
-- To give XP again, run nexgigs_xp_for_hire from 20261226000000_xp_awards.sql.
-- The daily catch-up then also gives it for gigs finished in the last 45 days.
create or replace function public.nexgigs_xp_for_hire(p_hired_job_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_hire public.nexgigs_hired_jobs%rowtype;
begin
  select * into v_hire from public.nexgigs_hired_jobs
  where id = p_hired_job_id and status in ('completed', 'payment_released');
  if not found then return 0; end if;

  -- One at a time per member, always locked in the same order, so two gigs
  -- finishing together are both counted.
  perform pg_advisory_xact_lock(hashtextextended('nexgigs_xp:' || least(v_hire.poster_id, v_hire.gigger_id)::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('nexgigs_xp:' || greatest(v_hire.poster_id, v_hire.gigger_id)::text, 0));

  perform public.nexgigs_xp_recompute(v_hire.poster_id);
  perform public.nexgigs_xp_recompute(v_hire.gigger_id);
  return 0;
end $$;

revoke execute on function public.nexgigs_xp_for_hire(uuid) from public, anon, authenticated;
grant execute on function public.nexgigs_xp_for_hire(uuid) to service_role;
