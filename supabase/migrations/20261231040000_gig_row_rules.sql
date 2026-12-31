-- A gig's own row, protected in the database and not only in the app.
--
-- Members reach nexgigs_jobs directly through the API, so three things the
-- app never does were still possible: deleting the row (which cascades to its
-- applications, hires, reviews and payment events), putting a removed gig
-- back to open, and reading a removed gig's words. Removing a gig, by its
-- poster or by an admin, sets status to 'cancelled' and keeps the row.
--
-- To undo: grant delete on public.nexgigs_jobs to authenticated; drop the two
-- triggers and their functions; and recreate "Jobs publicly readable" as it
-- is in 20261209000000.


-- ── 1. Nobody deletes a gig's row ───────────────────────────────────────
-- The "Posters manage own jobs" policy covers every command, so the grant is
-- what has to go. The server (service_role) keeps it.

revoke delete on public.nexgigs_jobs from public, anon, authenticated;


-- ── 2. A removed gig stays removed ──────────────────────────────────────
-- The server may still move it: admin removal puts a gig back when a hire
-- starts at the same moment, and a payment that lands late marks it hired.
--
-- Not security definer: nexgigs_is_privileged_request() looks at who is
-- running, and inside a definer function that is always the owner.

create or replace function public.nexgigs_keep_gig_removed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.nexgigs_is_privileged_request() then
    raise exception 'This gig was removed and can''t be reopened. Post a new one instead.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.nexgigs_keep_gig_removed() from public, anon, authenticated;
drop trigger if exists nexgigs_keep_gig_removed on public.nexgigs_jobs;
create trigger nexgigs_keep_gig_removed
  before update on public.nexgigs_jobs
  for each row when (old.status = 'cancelled' and new.status is distinct from 'cancelled')
  execute function public.nexgigs_keep_gig_removed();


-- ── 3. A removed gig's words are private ────────────────────────────────
-- Same rule as canOpenGig in src/lib/gig-visibility.ts. Posters keep reading
-- their own gigs through "Posters manage own jobs". Status can be null, which
-- counts as not removed.

drop policy if exists "Jobs publicly readable" on public.nexgigs_jobs;
create policy "Jobs publicly readable" on public.nexgigs_jobs
  for select
  using (
    (status is distinct from 'cancelled' and not public.nexgigs_is_suspended(poster_id))
    or public.nexgigs_has_work_on_job(id)
  );

-- Applying is what lets someone keep reading a removed gig, so a new bid on
-- one would open it again. The app already refuses these; members can also
-- insert an application directly, or point one they have at another gig.
--
-- Not security definer, for the same reason as above, so it sees only gigs
-- the member can read. A gig hidden from them counts as closed too. Its name
-- sorts after nexgigs_lock_application_gig, so for a normal bid the gig is
-- already locked and a removal at the same moment is seen. (That lock skips
-- bids inserted as 'rejected', which the app never does.)

create or replace function public.nexgigs_refuse_bid_on_removed_gig()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Saving a bid without moving it to another gig is always fine.
  if tg_op = 'UPDATE' and new.job_id is not distinct from old.job_id then
    return new;
  end if;
  if not public.nexgigs_is_privileged_request() and not exists (
    select 1 from public.nexgigs_jobs j
    where j.id = new.job_id and j.status is distinct from 'cancelled'
  ) then
    raise exception 'This gig is closed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.nexgigs_refuse_bid_on_removed_gig() from public, anon, authenticated;
drop trigger if exists nexgigs_refuse_bid_on_removed_gig on public.nexgigs_applications;
create trigger nexgigs_refuse_bid_on_removed_gig
  before insert or update of job_id on public.nexgigs_applications
  for each row execute function public.nexgigs_refuse_bid_on_removed_gig();
