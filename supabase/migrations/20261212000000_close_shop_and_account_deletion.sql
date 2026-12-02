-- Closing a shop, and deleting an account with a 30-day grace period.
--
-- Close shop: the member keeps their account. New orders stop at once, the
-- shop's listings leave search and the shop page, and the storefront page
-- stays up saying the shop is closed, reviews included. Reopening brings it
-- all back. Orders already placed carry on as usual.
--
-- Delete account: refused while the member still has work open with someone
-- else (see nexgigs_deletion_blockers). Asking closes the shop and hides the
-- member everywhere a suspended member is hidden: profile, listings, shop and
-- gigs. For 30 days, signing back in and choosing "Keep my account" undoes
-- it. After that, nexgigs_erase_account wipes their personal details and
-- personal records. The profile row stays as a blank "Former NexGigs member",
-- because orders, payments, refunds, reports and the reviews they wrote are
-- kept for tax, chargeback and fraud reasons, and they point at it. The
-- daily job (/api/cron/account-deletions) also removes their uploaded files
-- and their sign-in.
--
-- Additive and idempotent. Rollback: drop the functions below, restore
-- nexgigs_is_suspended, nexgigs_profile_guard, nexgigs_shop_order_safety and
-- the "Shop items publicly readable" policy from 20261209000000, then drop
-- the five profile columns.

alter table public.nexgigs_profiles
  add column if not exists shop_closed_at timestamptz,
  add column if not exists deletion_requested_at timestamptz,
  add column if not exists deletion_scheduled_for timestamptz,
  add column if not exists erased_at timestamptz,
  -- The shop was closed by the deletion request, so keeping the account reopens it.
  add column if not exists shop_closed_for_deletion boolean not null default false;

-- The store page says when a shop is closed. The deletion columns stay
-- private: owners read them through nexgigs_my_profile().
grant select (shop_closed_at) on public.nexgigs_profiles to anon, authenticated;

create index if not exists nexgigs_profiles_deletion_due_idx
  on public.nexgigs_profiles (deletion_scheduled_for)
  where deletion_scheduled_for is not null and erased_at is null;


-- ── Account guard: the new columns change only through the functions below ──
-- Same as 20261209000000, with the new columns added.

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
    new.shop_closed_at := null;
    new.deletion_requested_at := null;
    new.deletion_scheduled_for := null;
    new.erased_at := null;
    new.shop_closed_for_deletion := false;
    return new;
  end if;

  if (new.id, new.is_admin, new.verification_tier, new.identity_verified, new.background_checked,
      new.business_verified, new.persona_inquiry_id, new.persona_verified_at, new.checkr_candidate_id,
      new.checkr_report_id, new.checkr_status, new.checkr_completed_at, new.stripe_connect_account_id,
      new.stripe_customer_id, new.followers_count, new.following_count, new.suspended_at,
      new.suspension_reason, new.shop_closed_at, new.deletion_requested_at, new.deletion_scheduled_for,
      new.erased_at, new.shop_closed_for_deletion)
     is distinct from
     (old.id, old.is_admin, old.verification_tier, old.identity_verified, old.background_checked,
      old.business_verified, old.persona_inquiry_id, old.persona_verified_at, old.checkr_candidate_id,
      old.checkr_report_id, old.checkr_status, old.checkr_completed_at, old.stripe_connect_account_id,
      old.stripe_customer_id, old.followers_count, old.following_count, old.suspended_at,
      old.suspension_reason, old.shop_closed_at, old.deletion_requested_at, old.deletion_scheduled_for,
      old.erased_at, old.shop_closed_for_deletion) then
    raise exception 'Only NexGigs can change verification, payout or account status details'
      using errcode = '42501';
  end if;
  return new;
end;
$$;


-- ── Hidden like a suspended member while leaving, and after ──────────────
-- Every policy and trigger that hides or stops a suspended member goes
-- through this function, so a member who asked to delete their account (or
-- whose account is erased) is hidden and stopped the same way, with nothing
-- else to change. suspended_at itself still means only suspension.

create or replace function public.nexgigs_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select p.suspended_at is not null or p.verification_tier = 'suspended'
        or p.deletion_requested_at is not null or p.erased_at is not null
    from public.nexgigs_profiles p where p.id = p_user_id
  ), false);
$$;


-- ── Close shop ──────────────────────────────────────────────────────────

create or replace function public.nexgigs_shop_is_closed(p_seller_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.shop_closed_at is not null from public.nexgigs_profiles p where p.id = p_seller_id), false);
$$;

grant execute on function public.nexgigs_shop_is_closed(uuid) to anon, authenticated, service_role;

drop policy if exists "Shop items publicly readable" on public.nexgigs_shop_items;
create policy "Shop items publicly readable" on public.nexgigs_shop_items
  for select
  using (
    is_active = true
    and not public.nexgigs_is_suspended(seller_id)
    and not public.nexgigs_shop_is_closed(seller_id)
    and not public.nexgigs_has_block_with(seller_id)
  );

-- Same as 20261209000000, plus: a closed shop takes no new orders.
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
  if public.nexgigs_shop_is_closed(new.seller_id) then
    raise exception 'This shop is closed right now' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Closes or reopens the signed-in member's shop. Returns when it closed, or
-- null once open. A member leaving NexGigs can't reopen it.
create or replace function public.nexgigs_set_shop_closed(p_closed boolean)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_profile public.nexgigs_profiles%rowtype;
begin
  if v_me is null then
    raise exception 'Sign in to manage your shop' using errcode = '42501';
  end if;
  select * into v_profile from public.nexgigs_profiles where id = v_me for update;
  if not found then
    raise exception 'That member wasn''t found' using errcode = 'P0002';
  end if;
  if coalesce(p_closed, true) then
    update public.nexgigs_profiles set shop_closed_at = coalesce(shop_closed_at, now())
    where id = v_me returning shop_closed_at into v_profile.shop_closed_at;
    return v_profile.shop_closed_at;
  end if;
  if v_profile.deletion_requested_at is not null or v_profile.erased_at is not null then
    raise exception 'Keep your account first, then reopen your shop' using errcode = '42501';
  end if;
  if v_profile.suspended_at is not null or v_profile.verification_tier = 'suspended' then
    raise exception 'Your account is suspended. Contact support if you think this is a mistake.'
      using errcode = '42501';
  end if;
  update public.nexgigs_profiles set shop_closed_at = null where id = v_me;
  return null;
end;
$$;


-- ── What has to be finished before an account can go ────────────────────
-- Work still open with someone else, as {kind, id, title}:
--   * sell / buy: a paid order not yet handed over (or held for review), as
--     the seller or the buyer;
--   * dispute: a card dispute still open on any of their orders;
--   * refund: an order whose latest refund is still going through, or failed;
--   * gig: a hired gig not finished or cancelled, or finished with payment
--     not yet released.
-- An admin account can't be deleted here, so NexGigs can't lock itself out.
create or replace function public.nexgigs_deletion_blockers(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(b order by b ->> 'kind', b ->> 'id'), '[]'::jsonb)
  from (
    select jsonb_build_object('kind', 'admin', 'id', p.id, 'title', null) as b
    from public.nexgigs_profiles p where p.id = p_user_id and coalesce(p.is_admin, false)
    union all
    select jsonb_build_object(
      'kind', case when o.seller_id = p_user_id then 'sell' else 'buy' end,
      'id', o.id,
      'title', (select l.title from public.nexgigs_shop_order_lines l where l.order_id = o.id limit 1))
    from public.nexgigs_shop_orders o
    where (o.seller_id = p_user_id or o.buyer_id = p_user_id)
      and o.payment_status in ('paid', 'partially_refunded')
      and (o.fulfillment_status = 'unfulfilled' or o.needs_review)
    union all
    select jsonb_build_object('kind', 'dispute', 'id', o.id, 'title', null)
    from public.nexgigs_shop_orders o
    where (o.seller_id = p_user_id or o.buyer_id = p_user_id) and o.dispute_status = 'open'
    union all
    select jsonb_build_object('kind', 'refund', 'id', o.id, 'title', null)
    from public.nexgigs_shop_orders o
    where (o.seller_id = p_user_id or o.buyer_id = p_user_id)
      and (select r.status from public.nexgigs_shop_order_refunds r
           where r.order_id = o.id order by r.created_at desc, r.id desc limit 1) in ('requested', 'failed')
    union all
    select jsonb_build_object('kind', 'gig', 'id', h.id,
      'title', (select j.title from public.nexgigs_jobs j where j.id = h.job_id))
    from public.nexgigs_hired_jobs h
    where (h.poster_id = p_user_id or h.gigger_id = p_user_id)
      and (coalesce(h.status, 'active') not in ('cancelled', 'completed', 'payment_released')
        or (h.status = 'completed' and h.escrow_payment_intent_id is not null and h.payment_released_at is null))
  ) blockers;
$$;

revoke execute on function public.nexgigs_deletion_blockers(uuid) from public, anon, authenticated;
grant execute on function public.nexgigs_deletion_blockers(uuid) to service_role;

-- The same, for the signed-in member only.
create or replace function public.nexgigs_my_deletion_blockers()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when (select auth.uid()) is null then '[]'::jsonb
    else public.nexgigs_deletion_blockers((select auth.uid())) end;
$$;


-- ── Asking to delete, and changing your mind ────────────────────────────

-- Starts the 30 days. Asking again keeps the first date. Closes the shop if
-- it's open, and notes that, so keeping the account reopens only a shop this
-- closed.
create or replace function public.nexgigs_request_account_deletion()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_profile public.nexgigs_profiles%rowtype;
  v_now timestamptz := now();
begin
  if v_me is null then
    raise exception 'Sign in to delete your account' using errcode = '42501';
  end if;
  select * into v_profile from public.nexgigs_profiles where id = v_me for update;
  if not found then
    raise exception 'That member wasn''t found' using errcode = 'P0002';
  end if;
  if v_profile.erased_at is not null then
    raise exception 'This account is already deleted' using errcode = '22023';
  end if;
  if v_profile.deletion_requested_at is not null then
    return v_profile.deletion_scheduled_for;
  end if;
  if jsonb_array_length(public.nexgigs_deletion_blockers(v_me)) > 0 then
    raise exception 'Finish your open orders and gigs before deleting your account'
      using errcode = 'P0001';
  end if;
  update public.nexgigs_profiles
  set deletion_requested_at = v_now,
      deletion_scheduled_for = v_now + interval '30 days',
      shop_closed_at = coalesce(shop_closed_at, v_now),
      shop_closed_for_deletion = (shop_closed_at is null)
  where id = v_me;
  return v_now + interval '30 days';
end;
$$;

-- Keeps the account: undoes the request and reopens the shop if the request
-- closed it. Returns true if there was a request to undo.
create or replace function public.nexgigs_cancel_account_deletion()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_profile public.nexgigs_profiles%rowtype;
begin
  if v_me is null then
    raise exception 'Sign in to keep your account' using errcode = '42501';
  end if;
  select * into v_profile from public.nexgigs_profiles where id = v_me for update;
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
  where id = v_me;
  return true;
end;
$$;


-- ── Erasing, once the 30 days are up (the daily job, as the service role) ──

-- Accounts whose 30 days are up, oldest first.
create or replace function public.nexgigs_accounts_due_for_erasure(p_limit integer default 50)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.nexgigs_profiles p
  where p.deletion_scheduled_for <= now() and p.erased_at is null
  order by p.deletion_scheduled_for
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

-- Wipes one account whose 30 days are up. Returns {outcome}:
--   erased     done;
--   postponed  something new is open (a dispute, say): tried again in 7 days,
--              with {blockers};
--   not_due    not asked for, kept, already erased, or not yet 30 days.
-- Tables that only some databases have are skipped when missing.
create or replace function public.nexgigs_erase_account(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.nexgigs_profiles%rowtype;
  v_blockers jsonb;
  v_target record;
  v_set text;
begin
  select * into v_profile from public.nexgigs_profiles where id = p_user_id for update;
  if not found or v_profile.erased_at is not null or v_profile.deletion_scheduled_for is null
     or v_profile.deletion_scheduled_for > now() then
    return jsonb_build_object('outcome', 'not_due');
  end if;

  v_blockers := public.nexgigs_deletion_blockers(p_user_id);
  if jsonb_array_length(v_blockers) > 0 then
    update public.nexgigs_profiles set deletion_scheduled_for = now() + interval '7 days' where id = p_user_id;
    return jsonb_build_object('outcome', 'postponed', 'blockers', v_blockers);
  end if;

  -- Their own records, which nobody else needs.
  for v_target in
    select t.tbl, t.col from (values
      ('nexgigs_skills', 'user_id'), ('nexgigs_portfolio', 'user_id'),
      ('nexgigs_favorites', 'user_id'), ('nexgigs_saved_jobs', 'user_id'),
      ('nexgigs_job_alerts', 'user_id'), ('nexgigs_notifications', 'user_id'),
      ('nexgigs_push_subscriptions', 'user_id'), ('nexgigs_follows', 'follower_id'),
      ('nexgigs_follows', 'following_id'), ('nexgigs_talent_pool', 'business_user_id'),
      ('nexgigs_talent_pool', 'gigger_id'), ('nexgigs_tutor_profiles', 'user_id'),
      ('nexgigs_guild_members', 'user_id'), ('nexgigs_blocks', 'blocker_id'),
      ('nexgigs_blocks', 'blocked_id'), ('nexgigs_contact_exchanges', 'requester_id'),
      ('nexgigs_contact_exchanges', 'target_id'), ('nexgigs_seller_pickup_spots', 'seller_id'),
      ('nexgigs_insurance_policies', 'user_id'), ('nexgigs_ai_usage', 'user_id'),
      ('nexgigs_support_tickets', 'user_id'), ('nexgigs_job_views', 'viewer_id'),
      ('nexgigs_job_check_ins', 'user_id'), ('nexgigs_wristband_events', 'user_id'),
      ('nexgigs_ghost_counts', 'user_id'), ('nexgigs_user_xp', 'user_id'),
      ('nexgigs_xp', 'user_id'), ('nexgigs_credits', 'user_id'),
      ('nexgigs_storefronts', 'user_id'), ('nexgigs_businesses', 'owner_user_id')
    ) as t(tbl, col)
    where exists (select 1 from information_schema.columns c
                  where c.table_schema = 'public' and c.table_name = t.tbl and c.column_name = t.col)
  loop
    execute format('delete from public.%I where %I = $1', v_target.tbl, v_target.col) using p_user_id;
  end loop;

  -- Applications nobody acted on, gigs still looking for someone, and the
  -- listings. Hired gigs and sold listings stay for the other person's records.
  delete from public.nexgigs_applications where gigger_id = p_user_id and coalesce(status, 'pending') = 'pending';
  update public.nexgigs_jobs set status = 'cancelled' where poster_id = p_user_id and status = 'open';
  update public.nexgigs_shop_items set is_active = false where seller_id = p_user_id and is_active;

  -- The profile itself becomes a blank "Former NexGigs member". Payment
  -- provider ids stay with the payment records; moderation notes stay too.
  select string_agg(format('%I = %s', c.column_name,
      case
        when c.column_name = 'first_name' then quote_literal('Former NexGigs member')
        when c.column_name in ('last_initial', 'city', 'state', 'zip_code') then quote_literal('')
        when c.column_name like 'share\_%\_enabled' or c.column_name in ('is_gigger', 'is_poster', 'is_business')
          then 'false'
        when c.column_name in ('followers_count', 'following_count') then '0'
        else 'null'
      end), ', ')
    into v_set
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = 'nexgigs_profiles'
    and c.column_name in (
      'first_name', 'last_initial', 'city', 'state', 'zip_code', 'bio', 'avatar_url', 'banner_url',
      'neighborhood', 'latitude', 'longitude', 'languages', 'emergency_contact_name',
      'emergency_contact_phone', 'contact_phone', 'contact_email_public', 'contact_social',
      'share_phone_enabled', 'share_email_enabled', 'share_social_enabled',
      'business_name', 'business_type', 'business_description', 'business_website',
      'business_logo_url', 'business_banner_url', 'hiring_categories', 'team_size',
      'persona_inquiry_id', 'checkr_candidate_id', 'checkr_report_id', 'checkr_status',
      'is_gigger', 'is_poster', 'is_business', 'followers_count', 'following_count');
  execute format('update public.nexgigs_profiles set %s, erased_at = now(), deletion_scheduled_for = null where id = $1',
    v_set) using p_user_id;

  return jsonb_build_object('outcome', 'erased');
end;
$$;


-- ── Who may call what ───────────────────────────────────────────────────

revoke execute on function public.nexgigs_set_shop_closed(boolean) from public, anon;
revoke execute on function public.nexgigs_my_deletion_blockers() from public, anon;
revoke execute on function public.nexgigs_request_account_deletion() from public, anon;
revoke execute on function public.nexgigs_cancel_account_deletion() from public, anon;
grant execute on function public.nexgigs_set_shop_closed(boolean) to authenticated, service_role;
grant execute on function public.nexgigs_my_deletion_blockers() to authenticated, service_role;
grant execute on function public.nexgigs_request_account_deletion() to authenticated, service_role;
grant execute on function public.nexgigs_cancel_account_deletion() to authenticated, service_role;

revoke execute on function public.nexgigs_accounts_due_for_erasure(integer) from public, anon, authenticated;
revoke execute on function public.nexgigs_erase_account(uuid) from public, anon, authenticated;
grant execute on function public.nexgigs_accounts_due_for_erasure(integer) to service_role;
grant execute on function public.nexgigs_erase_account(uuid) to service_role;
