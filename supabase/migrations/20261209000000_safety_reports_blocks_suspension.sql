-- NexGigs 2.0 Phase 1D: account guard, blocking, suspension and reports.
--
-- 1. Account guard. "Users manage own profile" lets members write every
--    column of their own row, including is_admin, verification_tier,
--    identity_verified, background_checked and the payout account. Anyone
--    signed in could make themselves an admin or "verified". Those columns are
--    now written only by NexGigs: the service role (webhooks, admin tools) or
--    a direct database session.
--
-- 2. Suspension. Suspending only set verification_tier = 'suspended', which
--    nothing checked, and restoring set everyone back to 'basic'. Now
--    suspended_at marks it. A suspended member can still sign in and see
--    their orders and messages, but can't message, list, publish, buy, post
--    gigs or apply; their listings, storefront and gigs are hidden.
--
-- 3. Blocking. A block stops new messages and new orders between two people,
--    both ways, and hides each one's listings and storefront from the other.
--    Orders already under way still finish: while one is open, the two can
--    still message about it. The blocked person isn't told.
--
-- 4. Reports. Members report a member, listing, storefront, message, gig or
--    order. Reports go to the admin queue; nothing is hidden until NexGigs
--    acts. A reported message is copied into the report, so it can be
--    reviewed even if the conversation is later deleted.
--
-- Additive and idempotent. Rollback: drop the new triggers, functions and
-- tables (the message and order safety triggers included), restore the three
-- public read policies and nexgigs_open_conversation from 20261208000000,
-- and drop the two profile columns.

-- Same definition as 20261130000000; repeated so this file stands alone.
create or replace function public.nexgigs_is_privileged_request()
returns boolean
language sql
stable
set search_path = ''
as $$
  select current_user not in ('anon', 'authenticated', 'authenticator');
$$;


-- ── 1. Account guard ────────────────────────────────────────────────────

alter table public.nexgigs_profiles
  add column if not exists suspended_at timestamptz,
  add column if not exists suspension_reason text;

create or replace function public.nexgigs_profile_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.nexgigs_is_privileged_request() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- Profiles are created by the server; a member inserting their own row
    -- starts with nothing granted.
    new.is_admin := false;
    new.verification_tier := 'basic';
    new.identity_verified := false;
    new.background_checked := false;
    new.business_verified := false;
    new.persona_inquiry_id := null;
    new.persona_verified_at := null;
    new.checkr_candidate_id := null;
    new.checkr_report_id := null;
    new.checkr_status := null;
    new.checkr_completed_at := null;
    new.stripe_connect_account_id := null;
    new.stripe_customer_id := null;
    new.followers_count := 0;
    new.following_count := 0;
    new.suspended_at := null;
    new.suspension_reason := null;
    return new;
  end if;

  if (new.id, new.is_admin, new.verification_tier, new.identity_verified, new.background_checked,
      new.business_verified, new.persona_inquiry_id, new.persona_verified_at, new.checkr_candidate_id,
      new.checkr_report_id, new.checkr_status, new.checkr_completed_at, new.stripe_connect_account_id,
      new.stripe_customer_id, new.followers_count, new.following_count, new.suspended_at,
      new.suspension_reason)
     is distinct from
     (old.id, old.is_admin, old.verification_tier, old.identity_verified, old.background_checked,
      old.business_verified, old.persona_inquiry_id, old.persona_verified_at, old.checkr_candidate_id,
      old.checkr_report_id, old.checkr_status, old.checkr_completed_at, old.stripe_connect_account_id,
      old.stripe_customer_id, old.followers_count, old.following_count, old.suspended_at,
      old.suspension_reason) then
    raise exception 'Only NexGigs can change verification, payout or account status details'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists nexgigs_profiles_guard on public.nexgigs_profiles;
create trigger nexgigs_profiles_guard
  before insert or update on public.nexgigs_profiles
  for each row execute function public.nexgigs_profile_guard();


-- ── 2. Suspension ───────────────────────────────────────────────────────

-- verification_tier = 'suspended' is how suspension was marked before
-- suspended_at; both count until the old rows are restored.
create or replace function public.nexgigs_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select p.suspended_at is not null or p.verification_tier = 'suspended'
    from public.nexgigs_profiles p where p.id = p_user_id
  ), false);
$$;

-- Refuses writes from a suspended member's own session. tg_argv[0] names the
-- owner column: updates are only refused on the member's own rows, so a
-- suspended member viewing someone's gig (which may bump its counters) still
-- works.
create or replace function public.nexgigs_refuse_when_suspended()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  if public.nexgigs_is_privileged_request() or v_me is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(old) ->> tg_argv[0]) is distinct from v_me::text then
    return new;
  end if;
  -- A suspended poster can still close out a gig already under way: a
  -- status change that isn't back to open, with nothing else edited.
  if tg_op = 'UPDATE' and tg_table_name = 'nexgigs_jobs'
     and coalesce(to_jsonb(new) ->> 'status', '') <> 'open'
     and (to_jsonb(new) - 'status' - 'updated_at') = (to_jsonb(old) - 'status' - 'updated_at') then
    return new;
  end if;
  if public.nexgigs_is_suspended(v_me) then
    raise exception 'Your account is suspended. Contact support if you think this is a mistake.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists nexgigs_shop_items_suspended on public.nexgigs_shop_items;
create trigger nexgigs_shop_items_suspended
  before insert or update on public.nexgigs_shop_items
  for each row execute function public.nexgigs_refuse_when_suspended('seller_id');

drop trigger if exists nexgigs_storefronts_suspended on public.nexgigs_storefronts;
create trigger nexgigs_storefronts_suspended
  before insert or update on public.nexgigs_storefronts
  for each row execute function public.nexgigs_refuse_when_suspended('user_id');

drop trigger if exists nexgigs_jobs_suspended on public.nexgigs_jobs;
create trigger nexgigs_jobs_suspended
  before insert or update on public.nexgigs_jobs
  for each row execute function public.nexgigs_refuse_when_suspended('poster_id');

drop trigger if exists nexgigs_applications_suspended on public.nexgigs_applications;
create trigger nexgigs_applications_suspended
  before insert on public.nexgigs_applications
  for each row execute function public.nexgigs_refuse_when_suspended('gigger_id');


-- ── 3. Blocking ─────────────────────────────────────────────────────────

create table if not exists public.nexgigs_blocks (
  blocker_id uuid not null references public.nexgigs_profiles(id) on delete cascade,
  blocked_id uuid not null references public.nexgigs_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create index if not exists nexgigs_blocks_blocked_idx
  on public.nexgigs_blocks (blocked_id, blocker_id);

alter table public.nexgigs_blocks enable row level security;

-- You see the people you blocked, never who blocked you. Blocking and
-- unblocking go through the functions below.
drop policy if exists nexgigs_blocks_own_read on public.nexgigs_blocks;
create policy nexgigs_blocks_own_read on public.nexgigs_blocks
  for select to authenticated
  using (blocker_id = (select auth.uid()));

revoke all on public.nexgigs_blocks from anon, authenticated;
grant select on public.nexgigs_blocks to authenticated;
grant all on public.nexgigs_blocks to service_role;

-- Either person blocked the other. For triggers and other functions only.
create or replace function public.nexgigs_users_blocked(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_a is not null and p_b is not null and exists (
    select 1 from public.nexgigs_blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b)
       or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

-- The same, for the signed-in member and someone else. Used by the public
-- read policies, so it costs nothing for signed-out visitors.
create or replace function public.nexgigs_has_block_with(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
     and public.nexgigs_users_blocked((select auth.uid()), p_other);
$$;

-- Work between the two that still needs talking about:
--   * an order with a dispute open;
--   * a paid (not refunded) order not yet handed over or on hold, for up to
--     60 days after payment, or handed over in the last 14 days;
--   * a hired gig not yet paid out or cancelled, or finished in the last 14
--     days.
-- The caps stop a forgotten order from holding a block open for ever.
create or replace function public.nexgigs_users_have_open_order(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.nexgigs_shop_orders o
    where ((o.buyer_id = p_a and o.seller_id = p_b) or (o.buyer_id = p_b and o.seller_id = p_a))
      and o.paid_at is not null
      and (o.dispute_status = 'open'
        or (o.payment_status in ('paid', 'partially_refunded')
            and (((o.fulfillment_status = 'unfulfilled' or o.needs_review)
                  and o.paid_at > now() - interval '60 days')
              or o.fulfilled_at > now() - interval '14 days')))
  ) or exists (
    select 1 from public.nexgigs_hired_jobs h
    where ((h.poster_id = p_a and h.gigger_id = p_b) or (h.poster_id = p_b and h.gigger_id = p_a))
      and (coalesce(h.status, 'active') not in ('cancelled', 'payment_released')
        or h.completed_at > now() - interval '14 days')
  );
$$;

-- The same, for the signed-in member and someone else: it only ever answers
-- about the caller's own orders.
create or replace function public.nexgigs_has_open_order_with(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
     and public.nexgigs_users_have_open_order((select auth.uid()), p_other);
$$;

create or replace function public.nexgigs_block_member(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Sign in to block members' using errcode = '42501';
  end if;
  if p_user_id is null or p_user_id = v_me then
    raise exception 'You can''t block yourself' using errcode = '22023';
  end if;
  if not exists (select 1 from public.nexgigs_profiles where id = p_user_id) then
    raise exception 'That member wasn''t found' using errcode = 'P0002';
  end if;
  if (select count(*) from public.nexgigs_blocks where blocker_id = v_me) >= 500 then
    raise exception 'You''ve blocked the most members you can. Unblock someone first.' using errcode = '54000';
  end if;
  insert into public.nexgigs_blocks (blocker_id, blocked_id)
  values (v_me, p_user_id)
  on conflict do nothing;
end;
$$;

create or replace function public.nexgigs_unblock_member(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to unblock members' using errcode = '42501';
  end if;
  delete from public.nexgigs_blocks where blocker_id = auth.uid() and blocked_id = p_user_id;
end;
$$;

-- Starting a chat with someone you're blocked with, either way, fails the
-- same neutral way; a suspended member can't start one either. Both give way
-- when the two have an order or gig still open.
create or replace function public.nexgigs_open_conversation(p_other_user_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Sign in to send messages' using errcode = '42501';
  end if;
  if p_other_user_id = v_me then
    raise exception 'You can''t message yourself' using errcode = '22023';
  end if;
  if not exists (select 1 from public.nexgigs_profiles where id = p_other_user_id) then
    raise exception 'That member wasn''t found' using errcode = 'P0002';
  end if;
  if not public.nexgigs_users_have_open_order(v_me, p_other_user_id) then
    if public.nexgigs_is_suspended(v_me) then
      raise exception 'Your account is suspended. Contact support if you think this is a mistake.'
        using errcode = '42501';
    end if;
    if public.nexgigs_users_blocked(v_me, p_other_user_id) then
      raise exception 'You can''t message this member' using errcode = '42501';
    end if;
  end if;
  return public.nexgigs_conversation_between(v_me, p_other_user_id);
end $$;

-- Every message a member sends: not while suspended, and not to someone
-- they're blocked with, unless an order or gig between them is still open.
create or replace function public.nexgigs_message_safety()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_other uuid;
begin
  if public.nexgigs_is_privileged_request() then
    return new;
  end if;
  select case when c.participant_1_id = new.sender_id then c.participant_2_id else c.participant_1_id end
    into v_other
  from public.nexgigs_conversations c where c.id = new.conversation_id;
  -- The insert policy holds sender_id to the signed-in member, so the
  -- caller-side checks below are about the sender. Open work between the
  -- two lets the message through either way.
  if public.nexgigs_has_open_order_with(v_other) then
    return new;
  end if;
  if public.nexgigs_is_suspended(new.sender_id) then
    raise exception 'Your account is suspended. Contact support if you think this is a mistake.'
      using errcode = '42501';
  end if;
  if public.nexgigs_has_block_with(v_other) then
    raise exception 'You can''t message this member' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists nexgigs_message_safety on public.nexgigs_messages;
create trigger nexgigs_message_safety
  before insert on public.nexgigs_messages
  for each row execute function public.nexgigs_message_safety();

-- New orders only: an order already placed carries on whatever happens.
-- Checked on the row, not the session, because orders are created by the
-- server.
create or replace function public.nexgigs_shop_order_safety()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.nexgigs_is_suspended(new.buyer_id) then
    raise exception 'Your account is suspended. Contact support if you think this is a mistake.'
      using errcode = '42501';
  end if;
  if public.nexgigs_is_suspended(new.seller_id) or public.nexgigs_users_blocked(new.buyer_id, new.seller_id) then
    raise exception 'This listing isn''t available' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists nexgigs_shop_orders_safety on public.nexgigs_shop_orders;
create trigger nexgigs_shop_orders_safety
  before insert on public.nexgigs_shop_orders
  for each row execute function public.nexgigs_shop_order_safety();


-- ── Public read policies: hide suspended members and blocks ─────────────
-- Owners keep seeing their own rows through their ALL policies. Read
-- policies are OR'd together, so every existing SELECT policy goes, whatever
-- it is called, before the new one.

do $$
declare
  v_policy record;
begin
  for v_policy in
    select tablename, policyname from pg_policies
    where schemaname = 'public' and cmd = 'SELECT'
      and tablename in ('nexgigs_shop_items', 'nexgigs_storefronts', 'nexgigs_jobs')
  loop
    execute format('drop policy %I on public.%I', v_policy.policyname, v_policy.tablename);
  end loop;
end $$;

create policy "Shop items publicly readable" on public.nexgigs_shop_items
  for select
  using (
    is_active = true
    and not public.nexgigs_is_suspended(seller_id)
    and not public.nexgigs_has_block_with(seller_id)
  );

create policy storefront_public_read on public.nexgigs_storefronts
  for select
  using (
    status = 'published'
    and not public.nexgigs_is_suspended(user_id)
    and not public.nexgigs_has_block_with(user_id)
  );

-- A suspended poster's gigs leave search, but the giggers who applied or
-- were hired can still open them.
create or replace function public.nexgigs_has_work_on_job(p_job_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    exists (select 1 from public.nexgigs_applications a
            where a.job_id = p_job_id and a.gigger_id = (select auth.uid()))
    or exists (select 1 from public.nexgigs_hired_jobs h
               where h.job_id = p_job_id and h.gigger_id = (select auth.uid())));
$$;

create policy "Jobs publicly readable" on public.nexgigs_jobs
  for select
  using (not public.nexgigs_is_suspended(poster_id) or public.nexgigs_has_work_on_job(id));


-- ── 4. Reports ──────────────────────────────────────────────────────────

create table if not exists public.nexgigs_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.nexgigs_profiles(id) on delete cascade,
  target_type text not null
    check (target_type in ('member', 'listing', 'storefront', 'message', 'gig', 'order')),
  target_id uuid not null,
  reported_user_id uuid references public.nexgigs_profiles(id) on delete set null,
  reason text not null
    check (reason in ('scam', 'harassment', 'unsafe', 'prohibited', 'spam', 'impersonation', 'other')),
  details text check (details is null or char_length(details) between 1 and 1000),
  -- What the reporter saw: a message's text, a listing's title.
  evidence jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  resolution_note text check (resolution_note is null or char_length(resolution_note) between 1 and 1000),
  resolved_by uuid references public.nexgigs_profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'open') = (resolved_at is null))
);

-- One open report per person per thing; reporting again updates it.
create unique index if not exists nexgigs_reports_one_open_idx
  on public.nexgigs_reports (reporter_id, target_type, target_id) where status = 'open';
create index if not exists nexgigs_reports_queue_idx
  on public.nexgigs_reports (status, created_at desc);
create index if not exists nexgigs_reports_reported_idx
  on public.nexgigs_reports (reported_user_id, created_at desc);

-- No client policies: reports are filed through the function below and
-- read by admin tools with the service role.
alter table public.nexgigs_reports enable row level security;
revoke all on public.nexgigs_reports from anon, authenticated;
grant all on public.nexgigs_reports to service_role;

create or replace function public.nexgigs_report_submit(
  p_target_type text, p_target_id uuid, p_reason text, p_details text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_reported uuid;
  v_evidence jsonb := '{}'::jsonb;
  v_details text := nullif(btrim(coalesce(p_details, '')), '');
  v_id uuid;
  v_created boolean;
begin
  if v_me is null then
    raise exception 'Sign in to report something' using errcode = '42501';
  end if;
  if p_reason is null or p_reason not in ('scam', 'harassment', 'unsafe', 'prohibited', 'spam', 'impersonation', 'other') then
    raise exception 'Choose a reason' using errcode = '22023';
  end if;
  if v_details is not null and char_length(v_details) > 1000 then
    raise exception 'Keep the details under 1,000 characters' using errcode = '22023';
  end if;
  if p_reason = 'other' and v_details is null then
    raise exception 'Tell us what happened' using errcode = '22023';
  end if;

  -- Who is behind what's reported, and what the reporter saw. Only things
  -- the reporter could see: messages in their own conversations, their own
  -- orders.
  case p_target_type
    when 'member' then
      select p.id, jsonb_build_object('name', concat_ws(' ', p.first_name, p.last_initial))
        into v_reported, v_evidence
      from public.nexgigs_profiles p where p.id = p_target_id;
    when 'listing' then
      select i.seller_id, jsonb_build_object('title', i.title)
        into v_reported, v_evidence
      from public.nexgigs_shop_items i where i.id = p_target_id;
    when 'storefront' then
      select s.user_id, jsonb_build_object('slug', s.slug)
        into v_reported, v_evidence
      from public.nexgigs_storefronts s where s.id = p_target_id;
    when 'gig' then
      select j.poster_id, jsonb_build_object('title', j.title)
        into v_reported, v_evidence
      from public.nexgigs_jobs j where j.id = p_target_id;
    when 'message' then
      select m.sender_id,
             jsonb_build_object('content', left(m.content, 2000), 'sent_at', m.created_at,
                                'conversation_id', m.conversation_id)
        into v_reported, v_evidence
      from public.nexgigs_messages m
      join public.nexgigs_conversations c on c.id = m.conversation_id
      where m.id = p_target_id and v_me in (c.participant_1_id, c.participant_2_id);
    when 'order' then
      select case when o.buyer_id = v_me then o.seller_id else o.buyer_id end,
             jsonb_build_object('total_cents', o.total_cents, 'role',
                                case when o.buyer_id = v_me then 'buyer' else 'seller' end)
        into v_reported, v_evidence
      from public.nexgigs_shop_orders o
      where o.id = p_target_id and v_me in (o.buyer_id, o.seller_id);
    else
      raise exception 'That can''t be reported' using errcode = '22023';
  end case;

  if v_reported is null then
    raise exception 'We couldn''t find what you reported' using errcode = 'P0002';
  end if;
  if v_reported = v_me then
    raise exception 'You can''t report yourself' using errcode = '22023';
  end if;

  insert into public.nexgigs_reports as r
    (reporter_id, target_type, target_id, reported_user_id, reason, details, evidence)
  values (v_me, p_target_type, p_target_id, v_reported, p_reason, v_details, v_evidence)
  on conflict (reporter_id, target_type, target_id) where status = 'open'
  do update set reason = excluded.reason,
                details = coalesce(excluded.details, r.details),
                evidence = excluded.evidence
  returning r.id, (xmax = 0) into v_id, v_created;

  -- Only the report itself: the target may be hidden from the reporter, so
  -- who owns it stays with NexGigs.
  return jsonb_build_object('report_id', v_id, 'created', v_created);
end;
$$;


-- ── Grants ──────────────────────────────────────────────────────────────

revoke execute on function public.nexgigs_profile_guard() from public, anon, authenticated;
revoke execute on function public.nexgigs_refuse_when_suspended() from public, anon, authenticated;
revoke execute on function public.nexgigs_message_safety() from public, anon, authenticated;
revoke execute on function public.nexgigs_shop_order_safety() from public, anon, authenticated;

-- The public read policies call these, so signed-out visitors need them.
grant execute on function public.nexgigs_is_suspended(uuid) to anon, authenticated, service_role;
grant execute on function public.nexgigs_has_block_with(uuid) to anon, authenticated, service_role;
grant execute on function public.nexgigs_has_work_on_job(uuid) to anon, authenticated, service_role;
revoke execute on function public.nexgigs_has_open_order_with(uuid) from public, anon;
grant execute on function public.nexgigs_has_open_order_with(uuid) to authenticated, service_role;

revoke execute on function public.nexgigs_users_blocked(uuid, uuid) from public, anon, authenticated;
grant execute on function public.nexgigs_users_blocked(uuid, uuid) to service_role;
revoke execute on function public.nexgigs_users_have_open_order(uuid, uuid) from public, anon, authenticated;
grant execute on function public.nexgigs_users_have_open_order(uuid, uuid) to service_role;

revoke execute on function public.nexgigs_block_member(uuid) from public, anon;
grant execute on function public.nexgigs_block_member(uuid) to authenticated, service_role;
revoke execute on function public.nexgigs_unblock_member(uuid) from public, anon;
grant execute on function public.nexgigs_unblock_member(uuid) to authenticated, service_role;
revoke execute on function public.nexgigs_open_conversation(uuid) from public, anon;
grant execute on function public.nexgigs_open_conversation(uuid) to authenticated, service_role;
revoke execute on function public.nexgigs_report_submit(text, uuid, text, text) from public, anon;
grant execute on function public.nexgigs_report_submit(text, uuid, text, text) to authenticated, service_role;
