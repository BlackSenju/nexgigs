-- Serialize incoming applications with edits on the same gig. FOR SHARE
-- allows other applicants through but conflicts with an editor's row lock.
-- nexgigs_gig_start_hire already takes FOR UPDATE on this same job.
create or replace function public.nexgigs_lock_application_gig()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.nexgigs_jobs where id = new.job_id for share;
  return new;
end $$;

revoke execute on function public.nexgigs_lock_application_gig() from public, anon, authenticated;
drop trigger if exists nexgigs_lock_application_gig on public.nexgigs_applications;
create trigger nexgigs_lock_application_gig
  before insert or update of job_id, status on public.nexgigs_applications
  for each row when (new.status is distinct from 'rejected')
  execute function public.nexgigs_lock_application_gig();

-- After the UPDATE acquires its row lock, check the current applicants
-- and checkouts again. This covers the time spent validating and geocoding.
create or replace function public.nexgigs_guard_open_gig_edit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_kind text;
  new_kind text;
begin
  if exists (select 1 from public.nexgigs_hired_jobs where job_id = old.id
    and status in ('awaiting_payment','active','done','problem','releasing','cancelling')) then
    raise exception 'Hire in progress' using errcode = 'NG001';
  end if;
  if not exists (select 1 from public.nexgigs_applications
    where job_id = old.id and status is distinct from 'rejected') then
    return new;
  end if;

  -- Mirror payFromRow and refuseEdit, including older, one-sided ranges.
  old_kind := case when old.hourly_rate > 0 then 'hourly' when old.price > 0 then 'fixed'
    when old.price_min > 0 or old.price_max > 0 then 'range' else 'open' end;
  new_kind := case when new.hourly_rate > 0 then 'hourly' when new.price > 0 then 'fixed'
    when new.price_min > 0 or new.price_max > 0 then 'range' else 'open' end;
  if old_kind <> new_kind
    or (old_kind = 'hourly' and new.hourly_rate < old.hourly_rate)
    or (old_kind = 'fixed' and new.price < old.price)
    or (old_kind = 'range' and (coalesce(new.price_min,0) < coalesce(old.price_min,0)
      or coalesce(new.price_max,0) < coalesce(old.price_max,0)))
    or row(trim(old.category), trim(old.city), upper(trim(old.state)), trim(coalesce(old.zip_code,'')),
           trim(coalesce(old.neighborhood,'')), coalesce(old.is_remote,false))
       is distinct from
       row(trim(new.category), trim(new.city), upper(trim(new.state)), trim(coalesce(new.zip_code,'')),
           trim(coalesce(new.neighborhood,'')), coalesce(new.is_remote,false)) then
    raise exception 'Gig has applicants' using errcode = 'NG002';
  end if;
  return new;
end $$;

revoke execute on function public.nexgigs_guard_open_gig_edit() from public, anon, authenticated;
drop trigger if exists nexgigs_guard_open_gig_edit on public.nexgigs_jobs;
create trigger nexgigs_guard_open_gig_edit
  before update of title, description, category, duration_type, is_urgent, city, state, zip_code,
    neighborhood, is_remote, price, price_min, price_max, hourly_rate, team_size_needed, start_date
  on public.nexgigs_jobs for each row
  when (old.status = 'open' and new.status = 'open' and auth.uid() = old.poster_id)
  execute function public.nexgigs_guard_open_gig_edit();
