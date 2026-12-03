-- Gig payment loop: hire, pay, mark done, pay out, rate.
--
-- The hirer pays the full price plus their service fee through Stripe
-- Checkout when they hire. The money stays in NexGigs' Stripe balance until
-- the job is done, then a transfer sends the gigger their share (price minus
-- their commission). Nothing is held on the card, so long jobs work.
--
--   awaiting_payment -> active -> done -> releasing -> completed
--                          |        |
--                          |        +-> problem -> (admin) releasing | cancelling
--                          +-> cancelling -> cancelled (full refund)
--
-- The gigger marks a job done; the hirer confirms or reports a problem
-- within 3 days, and a daily job confirms the rest. Reviews stay hidden until
-- both sides have reviewed, or 14 days after the job was confirmed done.
--
-- Members never write these tables directly: every step is a function that
-- checks who is asking and which state the gig is in. Steps that move money
-- are claimed first ("releasing", "cancelling"), so a double tap or a retry
-- can't pay out or refund twice. Stripe calls happen in the server between
-- a claim and its finish.
--
-- Additive. Old statuses ('payment_released') stay valid.

-- ── Hire records ────────────────────────────────────────────────────────────
alter table public.nexgigs_hired_jobs
  add column if not exists application_id uuid references public.nexgigs_applications(id) on delete set null,
  add column if not exists checkout_session_id text,
  add column if not exists checkout_expires_at timestamptz,
  add column if not exists charge_id text,
  add column if not exists hirer_total_cents integer,
  add column if not exists gigger_payout_cents integer,
  add column if not exists platform_fee_cents integer,
  add column if not exists poster_fee_rate numeric(5, 4),
  add column if not exists gigger_commission_rate numeric(5, 4),
  add column if not exists paid_at timestamptz,
  add column if not exists done_at timestamptz,
  add column if not exists confirm_by timestamptz,
  add column if not exists confirmed_at timestamptz,
  add column if not exists confirmed_by text,
  add column if not exists payout_transfer_id text,
  add column if not exists problem_reported_at timestamptz,
  add column if not exists problem_note text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references public.nexgigs_profiles(id) on delete set null,
  add column if not exists cancel_reason text,
  add column if not exists refund_id text,
  -- The state a claimed step goes back to if its Stripe call fails.
  add column if not exists status_before text,
  -- When a payout or refund was last claimed, and how many tries so far. A
  -- new try gets a new Stripe idempotency key; the server looks for an
  -- earlier transfer or refund first, so a retry never moves money twice.
  add column if not exists claimed_at timestamptz,
  add column if not exists money_attempts integer not null default 0;

do $$
begin
  -- Replaced, not skipped: an older check of the same name would refuse the new statuses.
  alter table public.nexgigs_hired_jobs drop constraint if exists nexgigs_hired_jobs_status_check;
  alter table public.nexgigs_hired_jobs add constraint nexgigs_hired_jobs_status_check check (
    status in ('awaiting_payment', 'active', 'done', 'problem', 'releasing', 'cancelling',
               'completed', 'cancelled', 'payment_released'));
  if not exists (select 1 from pg_constraint where conname = 'nexgigs_hired_jobs_confirmed_by_check') then
    alter table public.nexgigs_hired_jobs add constraint nexgigs_hired_jobs_confirmed_by_check
      check (confirmed_by is null or confirmed_by in ('hirer', 'auto', 'admin'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'nexgigs_hired_jobs_problem_note_check') then
    alter table public.nexgigs_hired_jobs add constraint nexgigs_hired_jobs_problem_note_check
      check (problem_note is null or char_length(problem_note) <= 1000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'nexgigs_hired_jobs_amounts_check') then
    alter table public.nexgigs_hired_jobs add constraint nexgigs_hired_jobs_amounts_check check (
      hirer_total_cents is null or (
        gigger_payout_cents > 0 and platform_fee_cents >= 0
        and hirer_total_cents = gigger_payout_cents + platform_fee_cents));
  end if;
end $$;

-- One hire in progress per gig.
create unique index if not exists nexgigs_hired_jobs_one_live_per_job
  on public.nexgigs_hired_jobs (job_id)
  where status in ('awaiting_payment', 'active', 'done', 'problem', 'releasing', 'cancelling');

create unique index if not exists nexgigs_hired_jobs_checkout_session_key
  on public.nexgigs_hired_jobs (checkout_session_id) where checkout_session_id is not null;

create index if not exists nexgigs_hired_jobs_payment_intent_idx
  on public.nexgigs_hired_jobs (escrow_payment_intent_id) where escrow_payment_intent_id is not null;

create index if not exists nexgigs_hired_jobs_confirm_by_idx
  on public.nexgigs_hired_jobs (confirm_by) where status = 'done';

-- One row per Stripe event that touched a hire, so retries are skipped.
create table if not exists public.nexgigs_gig_stripe_events (
  id text primary key check (id ~ '^evt_'),
  type text not null,
  hired_job_id uuid not null references public.nexgigs_hired_jobs(id) on delete cascade,
  outcome text not null check (outcome in ('applied', 'ignored', 'mismatch')),
  processed_at timestamptz not null default now()
);

alter table public.nexgigs_gig_stripe_events enable row level security;
revoke all on public.nexgigs_gig_stripe_events from public, anon, authenticated;
grant select, insert on public.nexgigs_gig_stripe_events to service_role;

-- Participants keep reading their hires; nobody writes them from a browser.
revoke insert, update, delete, truncate on public.nexgigs_hired_jobs from anon, authenticated;
revoke all on public.nexgigs_hired_jobs from anon;

-- ── Reviews ─────────────────────────────────────────────────────────────────
alter table public.nexgigs_ratings add column if not exists visible_at timestamptz;
-- One review per person per job. Production already has this key; this keeps
-- any other database honest, since the blind-review rule depends on it.
create unique index if not exists nexgigs_ratings_job_rater_key on public.nexgigs_ratings (job_id, rater_id);
-- Reviews written before this change were already public.
update public.nexgigs_ratings set visible_at = coalesce(created_at, now()) where visible_at is null;

drop policy if exists "Ratings publicly readable" on public.nexgigs_ratings;
drop policy if exists "Users submit own ratings" on public.nexgigs_ratings;
drop policy if exists "Ratings visible once revealed" on public.nexgigs_ratings;
create policy "Ratings visible once revealed" on public.nexgigs_ratings
  for select using (visible_at is not null or rater_id = (select auth.uid()));

revoke insert, update, delete, truncate on public.nexgigs_ratings from anon, authenticated;
revoke insert, update, delete, truncate on public.nexgigs_user_ratings from anon, authenticated;

-- ── Starting a hire (server only) ───────────────────────────────────────────
-- The server works out the fees from both members' plans and passes them in;
-- this checks the gig and application and records the hire waiting for
-- payment. Outcomes: created, existing (same applicant, checkout still open),
-- busy (another applicant's checkout is open: the server expires it in Stripe
-- and calls again with p_supersede_session), taken (already hired).
create or replace function public.nexgigs_gig_start_hire(
  p_poster_id uuid,
  p_application_id uuid,
  p_price_cents integer,
  p_hirer_total_cents integer,
  p_gigger_payout_cents integer,
  p_platform_fee_cents integer,
  p_poster_fee_rate numeric,
  p_gigger_commission_rate numeric,
  p_expires_at timestamptz,
  p_supersede_session text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.nexgigs_applications%rowtype;
  v_job public.nexgigs_jobs%rowtype;
  v_live public.nexgigs_hired_jobs%rowtype;
  v_id uuid;
begin
  if p_price_cents is null or p_price_cents < 50 or p_price_cents > 5000000
     or p_gigger_payout_cents <= 0 or p_gigger_payout_cents > p_price_cents
     or p_hirer_total_cents < p_price_cents
     or p_hirer_total_cents <> p_gigger_payout_cents + p_platform_fee_cents then
    raise exception 'Those amounts don''t add up' using errcode = 'P0001';
  end if;

  select * into v_app from public.nexgigs_applications where id = p_application_id;
  if not found then raise exception 'That application is gone' using errcode = 'P0001'; end if;

  select * into v_job from public.nexgigs_jobs where id = v_app.job_id for update;
  if not found or v_job.poster_id is distinct from p_poster_id then
    raise exception 'You can only hire on your own gigs' using errcode = 'P0001';
  end if;
  if v_app.gigger_id = p_poster_id then
    raise exception 'You can''t hire yourself' using errcode = 'P0001';
  end if;
  -- Safety (20261209000000): a suspended member can't hire or be hired, and
  -- nobody hires someone they're blocked with, either way.
  if public.nexgigs_is_suspended(p_poster_id) then
    raise exception 'Your account is suspended. Contact support if you think this is a mistake.' using errcode = 'P0001';
  end if;
  if public.nexgigs_is_suspended(v_app.gigger_id) or public.nexgigs_users_blocked(p_poster_id, v_app.gigger_id) then
    raise exception 'You can''t hire this member' using errcode = 'P0001';
  end if;

  select * into v_live from public.nexgigs_hired_jobs
  where job_id = v_job.id
    and status in ('awaiting_payment', 'active', 'done', 'problem', 'releasing', 'cancelling');
  if found then
    if v_live.status <> 'awaiting_payment' then
      return jsonb_build_object('outcome', 'taken', 'hired_job_id', v_live.id);
    end if;
    -- Reuse it while it has time left. Without a Stripe session yet, it
    -- needs 31 minutes: Stripe won't open a checkout that closes sooner.
    if v_live.application_id = p_application_id and v_live.hirer_total_cents = p_hirer_total_cents
       and v_live.checkout_expires_at > now() + (case when v_live.checkout_session_id is null
                                                      then interval '31 minutes' else interval '2 minutes' end) then
      return jsonb_build_object('outcome', 'existing', 'hired_job_id', v_live.id,
        'session_id', v_live.checkout_session_id, 'expires_at', v_live.checkout_expires_at);
    end if;
    -- Another applicant's checkout (or a stale one): it must be closed in
    -- Stripe first, so it can't be paid after this one starts.
    if v_live.checkout_session_id is not null
       and v_live.checkout_session_id is distinct from p_supersede_session
       and v_live.checkout_expires_at > now() then
      return jsonb_build_object('outcome', 'busy', 'hired_job_id', v_live.id,
        'session_id', v_live.checkout_session_id);
    end if;
    update public.nexgigs_hired_jobs
    set status = 'cancelled', cancelled_at = now(), cancel_reason = 'checkout_replaced'
    where id = v_live.id and status = 'awaiting_payment';
  end if;

  if v_job.status <> 'open' then
    raise exception 'This gig isn''t open for hiring' using errcode = 'P0001';
  end if;
  if v_app.status <> 'pending' then
    raise exception 'That application isn''t waiting for an answer' using errcode = 'P0001';
  end if;

  insert into public.nexgigs_hired_jobs (
    job_id, poster_id, gigger_id, application_id, status, agreed_price, escrow_amount,
    hirer_total_cents, gigger_payout_cents, platform_fee_cents,
    poster_fee_rate, gigger_commission_rate, checkout_expires_at)
  values (
    v_job.id, p_poster_id, v_app.gigger_id, p_application_id, 'awaiting_payment',
    p_price_cents / 100.0, p_hirer_total_cents / 100.0,
    p_hirer_total_cents, p_gigger_payout_cents, p_platform_fee_cents,
    p_poster_fee_rate, p_gigger_commission_rate, p_expires_at)
  returning id into v_id;

  return jsonb_build_object('outcome', 'created', 'hired_job_id', v_id, 'expires_at', p_expires_at);
end;
$$;

-- The Checkout session made for a hire.
create or replace function public.nexgigs_gig_set_checkout_session(p_hired_job_id uuid, p_session_id text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with updated as (
    update public.nexgigs_hired_jobs set checkout_session_id = p_session_id
    where id = p_hired_job_id and status = 'awaiting_payment'
      and (checkout_session_id is null or checkout_session_id = p_session_id)
    returning 1)
  select exists (select 1 from updated);
$$;

-- Stripe refused to make a session, so nobody can pay for this hire.
create or replace function public.nexgigs_gig_cancel_unstarted(p_hired_job_id uuid, p_reason text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.nexgigs_hired_jobs
  set status = 'cancelled', cancelled_at = now(), cancel_reason = left(p_reason, 60)
  where id = p_hired_job_id and status = 'awaiting_payment' and checkout_session_id is null;
$$;

-- ── Stripe events (server only) ─────────────────────────────────────────────
-- Actions: paid, expired, dispute. Outcomes: applied, ignored, mismatch,
-- duplicate, unknown (not a hire this database knows).
create or replace function public.nexgigs_gig_apply_stripe_event(
  p_event_id text,
  p_event_type text,
  p_action text,
  p_hired_job_id uuid,
  p_session_id text,
  p_payment_intent_id text,
  p_charge_id text,
  p_amount_cents integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hire public.nexgigs_hired_jobs%rowtype;
  v_outcome text := 'ignored';
  v_from text;
  v_to text;
begin
  if exists (select 1 from public.nexgigs_gig_stripe_events where id = p_event_id) then
    return jsonb_build_object('outcome', 'duplicate');
  end if;

  if p_hired_job_id is not null then
    select * into v_hire from public.nexgigs_hired_jobs where id = p_hired_job_id for update;
  elsif p_payment_intent_id is not null then
    select * into v_hire from public.nexgigs_hired_jobs where escrow_payment_intent_id = p_payment_intent_id for update;
  end if;
  if not found or v_hire.id is null then
    return jsonb_build_object('outcome', 'unknown');
  end if;
  v_from := v_hire.status;
  v_to := v_hire.status;

  if p_action = 'paid' and (p_payment_intent_id is null or p_charge_id is null) then
    -- Without the charge the gigger can never be paid out. Not recorded, so
    -- Stripe sends the event again.
    raise exception 'Paid event % has no payment or charge yet', p_event_id;
  end if;

  if p_action = 'paid' then
    if v_hire.checkout_session_id is distinct from p_session_id
       or v_hire.hirer_total_cents is distinct from p_amount_cents then
      v_outcome := 'mismatch';
    elsif v_hire.status = 'awaiting_payment' then
      update public.nexgigs_hired_jobs
      set status = 'active', paid_at = now(), started_at = now(),
          escrow_payment_intent_id = p_payment_intent_id, charge_id = p_charge_id
      where id = v_hire.id;
      update public.nexgigs_jobs set status = 'hired' where id = v_hire.job_id;
      update public.nexgigs_applications set status = 'accepted' where id = v_hire.application_id;
      -- Closed, not rejected: if this hire is cancelled they reopen.
      update public.nexgigs_applications set status = 'closed'
      where job_id = v_hire.job_id and id is distinct from v_hire.application_id and status = 'pending';
      v_outcome := 'applied';
      v_to := 'active';
    elsif v_hire.status = 'cancelled' then
      -- Paid after it was replaced or closed: someone must refund it.
      v_outcome := 'mismatch';
    end if;
  elsif p_action = 'expired' then
    if v_hire.status = 'awaiting_payment' and v_hire.checkout_session_id = p_session_id then
      update public.nexgigs_hired_jobs
      set status = 'cancelled', cancelled_at = now(), cancel_reason = 'checkout_expired'
      where id = v_hire.id;
      v_outcome := 'applied';
      v_to := 'cancelled';
    end if;
  elsif p_action = 'dispute' then
    if v_hire.status in ('active', 'done') then
      update public.nexgigs_hired_jobs
      set status = 'problem', problem_reported_at = coalesce(problem_reported_at, now()),
          problem_note = coalesce(problem_note, 'The hirer disputed the card payment with their bank.')
      where id = v_hire.id;
      v_to := 'problem';
    end if;
    v_outcome := 'applied';
  end if;

  insert into public.nexgigs_gig_stripe_events (id, type, hired_job_id, outcome)
  values (p_event_id, p_event_type, v_hire.id, v_outcome);

  return jsonb_build_object('outcome', v_outcome, 'hired_job_id', v_hire.id, 'job_id', v_hire.job_id,
    'poster_id', v_hire.poster_id, 'gigger_id', v_hire.gigger_id, 'from_status', v_from, 'to_status', v_to,
    'payment_intent_id', (select h.escrow_payment_intent_id from public.nexgigs_hired_jobs h where h.id = v_hire.id));
end;
$$;

-- ── Member steps ────────────────────────────────────────────────────────────
-- The gigger says the job is finished; the hirer has 3 days to confirm or
-- report a problem.
create or replace function public.nexgigs_gig_mark_done(p_hired_job_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hire public.nexgigs_hired_jobs%rowtype;
begin
  select * into v_hire from public.nexgigs_hired_jobs where id = p_hired_job_id for update;
  if not found or v_hire.gigger_id is distinct from (select auth.uid()) then
    raise exception 'Only the gigger on this job can mark it done' using errcode = 'P0001';
  end if;
  if v_hire.status <> 'active' then
    raise exception 'This job can''t be marked done right now' using errcode = 'P0001';
  end if;
  update public.nexgigs_hired_jobs
  set status = 'done', done_at = now(), confirm_by = now() + interval '3 days'
  where id = v_hire.id
  returning * into v_hire;
  return jsonb_build_object('poster_id', v_hire.poster_id, 'job_id', v_hire.job_id, 'confirm_by', v_hire.confirm_by);
end;
$$;

-- The hirer says something is wrong. The payout waits for an admin.
create or replace function public.nexgigs_gig_report_problem(p_hired_job_id uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hire public.nexgigs_hired_jobs%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_note is null or char_length(v_note) > 1000 then
    raise exception 'Say what went wrong, in up to 1,000 characters' using errcode = 'P0001';
  end if;
  select * into v_hire from public.nexgigs_hired_jobs where id = p_hired_job_id for update;
  if not found or v_hire.poster_id is distinct from (select auth.uid()) then
    raise exception 'Only the hirer on this job can report a problem' using errcode = 'P0001';
  end if;
  if v_hire.status <> 'done' or v_hire.confirm_by <= now() then
    raise exception 'Problems can be reported in the 3 days after the gigger marks the job done' using errcode = 'P0001';
  end if;
  update public.nexgigs_hired_jobs
  set status = 'problem', problem_reported_at = now(), problem_note = v_note
  where id = v_hire.id;
  return jsonb_build_object('gigger_id', v_hire.gigger_id, 'job_id', v_hire.job_id);
end;
$$;

-- ── Money steps (server only) ───────────────────────────────────────────────
-- Claims a payout. p_by: 'hirer' (the hirer confirms, before or after Mark
-- done), 'auto' (3 days passed), 'admin' (settling a problem).
create or replace function public.nexgigs_gig_claim_release(p_hired_job_id uuid, p_by text, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hire public.nexgigs_hired_jobs%rowtype;
begin
  select * into v_hire from public.nexgigs_hired_jobs where id = p_hired_job_id for update;
  if not found then raise exception 'That hire is gone' using errcode = 'P0001'; end if;
  if v_hire.charge_id is null or v_hire.gigger_payout_cents is null then
    raise exception 'This hire wasn''t paid through NexGigs' using errcode = 'P0001';
  end if;

  if p_by = 'hirer' then
    if v_hire.poster_id is distinct from p_actor then
      raise exception 'Only the hirer can confirm this job' using errcode = 'P0001';
    end if;
    if v_hire.status not in ('active', 'done') then
      raise exception 'This job can''t be confirmed right now' using errcode = 'P0001';
    end if;
  elsif p_by = 'auto' then
    if v_hire.status <> 'done' or v_hire.confirm_by > now() then
      raise exception 'Not due yet' using errcode = 'P0001';
    end if;
  elsif p_by = 'admin' then
    -- 'releasing': an admin retrying a payout whose Stripe step didn't finish.
    -- The server looks for the transfer first, so a retry never pays twice.
    if v_hire.status not in ('problem', 'done', 'active', 'releasing') then
      raise exception 'This job can''t be paid out right now' using errcode = 'P0001';
    end if;
    if v_hire.status = 'releasing' and v_hire.claimed_at > now() - interval '5 minutes' then
      raise exception 'That payout is still going through. Try again in a few minutes.' using errcode = 'P0001';
    end if;
  else
    raise exception 'Unknown confirmation' using errcode = 'P0001';
  end if;

  update public.nexgigs_hired_jobs
  set status_before = case when status = 'releasing' then status_before else status end, status = 'releasing',
      claimed_at = now(), money_attempts = money_attempts + 1
  where id = v_hire.id
  returning money_attempts into v_hire.money_attempts;
  return jsonb_build_object('hired_job_id', v_hire.id, 'job_id', v_hire.job_id,
    'poster_id', v_hire.poster_id, 'gigger_id', v_hire.gigger_id,
    'payout_cents', v_hire.gigger_payout_cents, 'charge_id', v_hire.charge_id,
    'agreed_price', v_hire.agreed_price, 'attempt', v_hire.money_attempts,
    'payment_intent_id', v_hire.escrow_payment_intent_id);
end;
$$;

create or replace function public.nexgigs_gig_finish_release(p_hired_job_id uuid, p_transfer_id text, p_by text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job uuid;
begin
  update public.nexgigs_hired_jobs
  set status = 'completed', status_before = null, payout_transfer_id = p_transfer_id,
      confirmed_at = now(), confirmed_by = p_by, completed_at = now(), payment_released_at = now()
  where id = p_hired_job_id and status = 'releasing'
  returning job_id into v_job;
  if v_job is null then raise exception 'That payout wasn''t claimed' using errcode = 'P0001'; end if;
  update public.nexgigs_jobs set status = 'completed' where id = v_job;
end;
$$;

-- Claims a full refund. p_by: 'member' (poster or gigger, before Mark done)
-- or 'admin' (settling a problem).
create or replace function public.nexgigs_gig_claim_cancel(p_hired_job_id uuid, p_by text, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hire public.nexgigs_hired_jobs%rowtype;
begin
  select * into v_hire from public.nexgigs_hired_jobs where id = p_hired_job_id for update;
  if not found then raise exception 'That hire is gone' using errcode = 'P0001'; end if;
  if p_by = 'member' then
    if p_actor is distinct from v_hire.poster_id and p_actor is distinct from v_hire.gigger_id then
      raise exception 'Only the hirer or the gigger can cancel this job' using errcode = 'P0001';
    end if;
    if v_hire.status <> 'active' then
      raise exception 'Once the job is marked done it can''t be cancelled. Report a problem instead.' using errcode = 'P0001';
    end if;
  elsif p_by = 'admin' then
    -- 'cancelling': an admin retrying a refund whose Stripe step didn't finish.
    if v_hire.status not in ('problem', 'done', 'active', 'cancelling') then
      raise exception 'This job can''t be refunded right now' using errcode = 'P0001';
    end if;
    if v_hire.status = 'cancelling' and v_hire.claimed_at > now() - interval '5 minutes' then
      raise exception 'That refund is still going through. Try again in a few minutes.' using errcode = 'P0001';
    end if;
  else
    raise exception 'Unknown cancellation' using errcode = 'P0001';
  end if;
  if v_hire.escrow_payment_intent_id is null then
    raise exception 'This hire wasn''t paid through NexGigs' using errcode = 'P0001';
  end if;

  update public.nexgigs_hired_jobs
  set status_before = case when status = 'cancelling' then status_before else status end, status = 'cancelling',
      claimed_at = now(), money_attempts = money_attempts + 1
  where id = v_hire.id
  returning money_attempts into v_hire.money_attempts;
  return jsonb_build_object('hired_job_id', v_hire.id, 'job_id', v_hire.job_id,
    'poster_id', v_hire.poster_id, 'gigger_id', v_hire.gigger_id,
    'payment_intent_id', v_hire.escrow_payment_intent_id, 'refund_cents', v_hire.hirer_total_cents,
    'attempt', v_hire.money_attempts);
end;
$$;

create or replace function public.nexgigs_gig_finish_cancel(p_hired_job_id uuid, p_refund_id text, p_actor uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hire public.nexgigs_hired_jobs%rowtype;
begin
  update public.nexgigs_hired_jobs
  set status = 'cancelled', status_before = null, refund_id = p_refund_id, cancelled_at = now(),
      cancelled_by = p_actor, cancel_reason = left(p_reason, 60)
  where id = p_hired_job_id and status = 'cancelling'
  returning * into v_hire;
  if v_hire.id is null then raise exception 'That refund wasn''t claimed' using errcode = 'P0001'; end if;
  -- The gig opens again for the other applicants.
  update public.nexgigs_jobs set status = 'open' where id = v_hire.job_id and status = 'hired';
  update public.nexgigs_applications set status = 'cancelled' where id = v_hire.application_id;
  update public.nexgigs_applications set status = 'pending' where job_id = v_hire.job_id and status = 'closed';
end;
$$;

-- A claimed payout or refund whose Stripe call failed goes back to where it was.
create or replace function public.nexgigs_gig_unclaim(p_hired_job_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.nexgigs_hired_jobs set status = status_before, status_before = null
  where id = p_hired_job_id and status in ('releasing', 'cancelling') and status_before is not null;
$$;

-- ── Reviews ─────────────────────────────────────────────────────────────────
create or replace function public.nexgigs_recompute_user_ratings(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total integer;
  v_avg numeric;
  v_five integer;
  v_one integer;
  v_again numeric;
  v_tier text;
begin
  select count(*), coalesce(avg(overall_score), 0),
         count(*) filter (where overall_score >= 4.5), count(*) filter (where overall_score <= 1.5),
         coalesce(100.0 * count(*) filter (where would_hire_again) / nullif(count(*), 0), 0)
  into v_total, v_avg, v_five, v_one, v_again
  from public.nexgigs_ratings where ratee_id = p_user_id and visible_at is not null;

  v_tier := case
    when v_total >= 50 and v_avg >= 4.5 then 'elite'
    when v_total >= 25 and v_avg >= 4.0 then 'gold'
    when v_total >= 10 and v_avg >= 3.5 then 'silver'
    when v_total >= 5 then 'bronze'
    else 'new' end;

  insert into public.nexgigs_user_ratings (user_id, average_rating, total_ratings, five_star_count,
    one_star_count, would_hire_again_percentage, badge_tier, last_updated)
  values (p_user_id, round(v_avg, 1), v_total, v_five, v_one, round(v_again), v_tier, now())
  on conflict (user_id) do update set
    average_rating = excluded.average_rating, total_ratings = excluded.total_ratings,
    five_star_count = excluded.five_star_count, one_star_count = excluded.one_star_count,
    would_hire_again_percentage = excluded.would_hire_again_percentage,
    badge_tier = excluded.badge_tier, last_updated = excluded.last_updated;
end;
$$;

-- A participant reviews the other side of a finished job. Both reviews show
-- once both are in; otherwise 14 days after the job was confirmed done.
create or replace function public.nexgigs_gig_submit_rating(
  p_hired_job_id uuid,
  p_quality integer,
  p_punctuality integer,
  p_communication integer,
  p_would_hire_again boolean,
  p_review text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_hire public.nexgigs_hired_jobs%rowtype;
  v_ratee uuid;
  v_type text;
  v_review text := nullif(btrim(coalesce(p_review, '')), '');
  v_both boolean;
begin
  if p_quality not between 1 and 5 or p_punctuality not between 1 and 5 or p_communication not between 1 and 5 then
    raise exception 'Each score is 1 to 5 stars' using errcode = 'P0001';
  end if;
  if v_review is not null and char_length(v_review) > 1000 then
    raise exception 'Keep the review to 1,000 characters' using errcode = 'P0001';
  end if;

  select * into v_hire from public.nexgigs_hired_jobs where id = p_hired_job_id for update;
  if not found or v_me is null or (v_me is distinct from v_hire.poster_id and v_me is distinct from v_hire.gigger_id) then
    raise exception 'Only the hirer and the gigger can review this job' using errcode = 'P0001';
  end if;
  if v_hire.status not in ('completed', 'payment_released') then
    raise exception 'Reviews open once the job is done and paid' using errcode = 'P0001';
  end if;
  -- Closes when one-sided reviews are shown, so nobody writes theirs after reading the other's.
  if coalesce(v_hire.confirmed_at, v_hire.completed_at) <= now() - interval '14 days' then
    raise exception 'Reviews close 14 days after the job' using errcode = 'P0001';
  end if;

  if v_me = v_hire.poster_id then
    v_ratee := v_hire.gigger_id; v_type := 'poster';
  else
    v_ratee := v_hire.poster_id; v_type := 'gigger';
  end if;

  begin
    insert into public.nexgigs_ratings (job_id, rater_id, ratee_id, rater_type, quality_score,
      punctuality_score, communication_score, would_hire_again, review_text, overall_score)
    values (v_hire.id, v_me, v_ratee, v_type, p_quality, p_punctuality, p_communication,
      coalesce(p_would_hire_again, false), v_review,
      round((p_quality + p_punctuality + p_communication) / 3.0, 1));
  exception when unique_violation then
    raise exception 'You already reviewed this job' using errcode = 'P0001';
  end;

  select count(distinct rater_id) = 2 into v_both from public.nexgigs_ratings where job_id = v_hire.id;
  if v_both then
    update public.nexgigs_ratings set visible_at = now() where job_id = v_hire.id and visible_at is null;
    perform public.nexgigs_recompute_user_ratings(v_hire.poster_id);
    perform public.nexgigs_recompute_user_ratings(v_hire.gigger_id);
  end if;
  return jsonb_build_object('visible', v_both, 'ratee_id', v_ratee);
end;
$$;

-- Daily: show reviews whose job was confirmed done 14 or more days ago.
create or replace function public.nexgigs_gig_reveal_due_ratings()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
  r record;
begin
  with revealed as (
    update public.nexgigs_ratings rt set visible_at = now()
    from public.nexgigs_hired_jobs h
    where rt.job_id = h.id and rt.visible_at is null
      and coalesce(h.confirmed_at, h.completed_at) <= now() - interval '14 days'
    returning rt.ratee_id)
  select count(*) into v_count from revealed;

  for r in select distinct rt.ratee_id from public.nexgigs_ratings rt
           where rt.visible_at >= now() - interval '1 minute' loop
    perform public.nexgigs_recompute_user_ratings(r.ratee_id);
  end loop;
  return v_count;
end;
$$;

-- Daily: a checkout whose Stripe "expired" event never arrived. Stripe closed
-- it at checkout_expires_at; a payment that still lands is refunded by the
-- webhook. Returns how many were closed.
create or replace function public.nexgigs_gig_close_stale_checkouts()
returns integer
language sql
security definer
set search_path = ''
as $$
  with closed as (
    update public.nexgigs_hired_jobs
    set status = 'cancelled', cancelled_at = now(), cancel_reason = 'checkout_expired'
    where status = 'awaiting_payment' and checkout_expires_at < now() - interval '1 hour'
    returning 1)
  select count(*)::integer from closed;
$$;

-- ── Access ──────────────────────────────────────────────────────────────────
revoke execute on function public.nexgigs_gig_start_hire(uuid, uuid, integer, integer, integer, integer, numeric, numeric, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.nexgigs_gig_set_checkout_session(uuid, text) from public, anon, authenticated;
revoke execute on function public.nexgigs_gig_cancel_unstarted(uuid, text) from public, anon, authenticated;
revoke execute on function public.nexgigs_gig_apply_stripe_event(text, text, text, uuid, text, text, text, integer) from public, anon, authenticated;
revoke execute on function public.nexgigs_gig_mark_done(uuid) from public, anon;
revoke execute on function public.nexgigs_gig_report_problem(uuid, text) from public, anon;
revoke execute on function public.nexgigs_gig_claim_release(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.nexgigs_gig_finish_release(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.nexgigs_gig_claim_cancel(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.nexgigs_gig_finish_cancel(uuid, text, uuid, text) from public, anon, authenticated;
revoke execute on function public.nexgigs_gig_unclaim(uuid) from public, anon, authenticated;
revoke execute on function public.nexgigs_recompute_user_ratings(uuid) from public, anon, authenticated;
revoke execute on function public.nexgigs_gig_submit_rating(uuid, integer, integer, integer, boolean, text) from public, anon;
revoke execute on function public.nexgigs_gig_reveal_due_ratings() from public, anon, authenticated;
revoke execute on function public.nexgigs_gig_close_stale_checkouts() from public, anon, authenticated;

grant execute on function public.nexgigs_gig_mark_done(uuid) to authenticated, service_role;
grant execute on function public.nexgigs_gig_report_problem(uuid, text) to authenticated, service_role;
grant execute on function public.nexgigs_gig_submit_rating(uuid, integer, integer, integer, boolean, text) to authenticated, service_role;
grant execute on function public.nexgigs_gig_start_hire(uuid, uuid, integer, integer, integer, integer, numeric, numeric, timestamptz, text) to service_role;
grant execute on function public.nexgigs_gig_set_checkout_session(uuid, text) to service_role;
grant execute on function public.nexgigs_gig_cancel_unstarted(uuid, text) to service_role;
grant execute on function public.nexgigs_gig_apply_stripe_event(text, text, text, uuid, text, text, text, integer) to service_role;
grant execute on function public.nexgigs_gig_claim_release(uuid, text, uuid) to service_role;
grant execute on function public.nexgigs_gig_finish_release(uuid, text, text) to service_role;
grant execute on function public.nexgigs_gig_claim_cancel(uuid, text, uuid) to service_role;
grant execute on function public.nexgigs_gig_finish_cancel(uuid, text, uuid, text) to service_role;
grant execute on function public.nexgigs_gig_unclaim(uuid) to service_role;
grant execute on function public.nexgigs_recompute_user_ratings(uuid) to service_role;
grant execute on function public.nexgigs_gig_reveal_due_ratings() to service_role;
grant execute on function public.nexgigs_gig_close_stale_checkouts() to service_role;
