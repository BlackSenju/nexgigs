-- start_hire locks the gig, but the quote was prepared before that lock.
-- Verify at insertion, before a Stripe session exists. Any refusal rolls
-- back this whole reservation, including replacing a previous checkout.
create or replace function public.nexgigs_recheck_gig_quote()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  expected numeric;
begin
  select case when a.bid_amount > 0 then a.bid_amount else j.price end
    into expected
    from public.nexgigs_jobs j
    join public.nexgigs_applications a on a.job_id = j.id
    where j.id = new.job_id and j.poster_id = new.poster_id and j.status = 'open'
      and a.id = new.application_id and a.gigger_id = new.gigger_id and a.status = 'pending'
    for share of j, a nowait;

  if expected is null or expected <= 0 or round(expected, 2) is distinct from new.agreed_price then
    raise exception 'The gig or bid changed. Review the price before hiring again.' using errcode = 'P0001';
  end if;
  return new;
exception when lock_not_available then
  raise exception 'The gig is being updated. Try hiring again in a moment.' using errcode = 'P0001';
end $$;

revoke execute on function public.nexgigs_recheck_gig_quote() from public, anon, authenticated;
drop trigger if exists nexgigs_recheck_gig_quote on public.nexgigs_hired_jobs;
create trigger nexgigs_recheck_gig_quote before insert on public.nexgigs_hired_jobs
  for each row when (new.status = 'awaiting_payment')
  execute function public.nexgigs_recheck_gig_quote();
