-- Closes security holes that already exist in production's schema (found on
-- the nexgigs-staging copy, which mirrors prod):
--
--   1. "Service can manage ..." policies were `for all using (true)`, so any
--      signed-in user could read, write or delete every row. On
--      nexgigs_subscriptions that let users set their own tier, which fires
--      update_user_subscription_tier() and raises their verification tier.
--      The service role bypasses RLS, so these policies are dropped. Only the
--      owner-scoped access the app still uses with the user's own session is
--      added back.
--   2. SECURITY DEFINER functions were executable by anon and authenticated.
--      Trigger functions and RPCs nothing calls are revoked. RPCs that take a
--      user ID now check it against auth.uid(). Every flagged function gets a
--      fixed search_path.
--   3. "Team splits visible to participants" compared nexgigs_hired_jobs.id to
--      nexgigs_hired_jobs.job_id (a self-comparison), so job posters never saw
--      their team's splits.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

-- Subscriptions: only Stripe webhooks and admin tools (service role) write.
drop policy if exists "Service can manage subscriptions" on public.nexgigs_subscriptions;
revoke insert, update, delete, truncate on public.nexgigs_subscriptions from anon, authenticated;
-- Profiles, the jobs list and the admin page show other users' active tier,
-- so active rows stay readable. Stripe IDs and prices stay server-side.
revoke select on public.nexgigs_subscriptions from anon, authenticated;
grant select (id, user_id, tier, status, current_period_end, created_at)
  on public.nexgigs_subscriptions to anon, authenticated;
drop policy if exists "Active subscription tiers are public" on public.nexgigs_subscriptions;
create policy "Active subscription tiers are public" on public.nexgigs_subscriptions
  for select to anon, authenticated using (status = 'active');

-- Credits: rewards redemption inserts the user's own rows. Nobody edits them.
drop policy if exists "Service can manage credits" on public.nexgigs_credits;
revoke all on public.nexgigs_credits from anon;
revoke update, delete, truncate on public.nexgigs_credits from authenticated;
drop policy if exists "Users can add own credits" on public.nexgigs_credits;
create policy "Users can add own credits" on public.nexgigs_credits
  for insert to authenticated
  with check (user_id = auth.uid() and amount >= 0 and type in ('earned', 'redeemed'));

-- Support tickets: users open their own tickets. Admin replies go through the
-- service role.
drop policy if exists "Service can manage tickets" on public.nexgigs_support_tickets;
revoke all on public.nexgigs_support_tickets from anon;
revoke update, delete, truncate on public.nexgigs_support_tickets from authenticated;
drop policy if exists "Users can open own tickets" on public.nexgigs_support_tickets;
create policy "Users can open own tickets" on public.nexgigs_support_tickets
  for insert to authenticated
  with check (
    user_id = auth.uid() and status = 'open'
    and admin_response is null and responded_at is null
  );

-- Talent pool: business users save, annotate and remove giggers from the
-- browser and from server actions with their own session.
drop policy if exists "Service can manage talent pool" on public.nexgigs_talent_pool;
revoke all on public.nexgigs_talent_pool from anon;
revoke truncate on public.nexgigs_talent_pool from authenticated;
drop policy if exists "Business users add to own talent pool" on public.nexgigs_talent_pool;
create policy "Business users add to own talent pool" on public.nexgigs_talent_pool
  for insert to authenticated
  with check (
    business_user_id = auth.uid()
    and exists (
      select 1 from public.nexgigs_subscriptions s
      where s.user_id = auth.uid() and s.status = 'active'
        and s.tier in ('business_growth', 'enterprise')
    )
  );
drop policy if exists "Users update own talent pool" on public.nexgigs_talent_pool;
create policy "Users update own talent pool" on public.nexgigs_talent_pool
  for update to authenticated
  using (business_user_id = auth.uid()) with check (business_user_id = auth.uid());
drop policy if exists "Users remove from own talent pool" on public.nexgigs_talent_pool;
create policy "Users remove from own talent pool" on public.nexgigs_talent_pool
  for delete to authenticated using (business_user_id = auth.uid());

-- Beta testers: signup and admin listing both use the service role.
drop policy if exists "Service can manage beta testers" on public.nexgigs_beta_testers;
revoke all on public.nexgigs_beta_testers from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Team pay splits: join the split to its own hired job.
-- ---------------------------------------------------------------------------
drop policy if exists "Team splits visible to participants" on public.nexgigs_team_pay_splits;
create policy "Team splits visible to participants" on public.nexgigs_team_pay_splits
  for select using (
    auth.uid() = member_id
    or auth.uid() in (
      select h.poster_id from public.nexgigs_hired_jobs h
      where h.id = nexgigs_team_pay_splits.job_id
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Functions
-- ---------------------------------------------------------------------------

-- Functions whose bodies stay as they are: pin search_path only.
alter function public.can_user_post_job(uuid) set search_path = public, pg_temp;
alter function public.get_poster_service_fee(uuid) set search_path = public, pg_temp;
alter function public.get_user_commission_rate(uuid) set search_path = public, pg_temp;
alter function public.decrement_applications(uuid) set search_path = public, pg_temp;
alter function public.increment_views(uuid) set search_path = public, pg_temp;
alter function public.set_updated_at() set search_path = public, pg_temp;
alter function public.update_user_subscription_tier() set search_path = public, pg_temp;

-- Trigger functions. Triggers fire without EXECUTE, so nobody needs it.
revoke execute on function
  public.update_user_subscription_tier(),
  public.set_updated_at(),
  public.nexgigs_storefront_track_slug()
  from public, anon, authenticated;

-- No app code calls these. They read other users' tiers or change job counts.
revoke execute on function
  public.can_user_post_job(uuid),
  public.get_poster_service_fee(uuid),
  public.get_user_commission_rate(uuid),
  public.decrement_applications(uuid)
  from public, anon, authenticated;
grant execute on function
  public.can_user_post_job(uuid),
  public.get_poster_service_fee(uuid),
  public.get_user_commission_rate(uuid),
  public.decrement_applications(uuid)
  to service_role;

-- Logged-out job views still count, so anon keeps this one.
revoke execute on function public.increment_views(uuid) from public;
grant execute on function public.increment_views(uuid) to anon, authenticated, service_role;

-- RPCs that take a user ID: the caller may only act as themselves.
create or replace function public.check_ai_usage(p_user_id uuid, p_feature text, p_limit integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  usage_count int;
begin
  if auth.uid() is null or p_user_id is distinct from auth.uid() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select count(*) into usage_count
  from public.nexgigs_ai_usage
  where user_id = p_user_id and feature = p_feature
    and used_at > now() - interval '24 hours';
  return usage_count < p_limit;
end;
$$;

create or replace function public.record_ai_usage(p_user_id uuid, p_feature text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_user_id is distinct from auth.uid() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.nexgigs_ai_usage (user_id, feature) values (p_user_id, p_feature);
end;
$$;

create or replace function public.toggle_favorite_item(user_input uuid, item_input uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  was_favorited boolean;
begin
  if auth.uid() is null or user_input is distinct from auth.uid() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  delete from public.nexgigs_favorites where user_id = user_input and item_id = item_input;
  get diagnostics was_favorited = row_count;
  if was_favorited then
    return false;
  end if;
  insert into public.nexgigs_favorites (user_id, item_id) values (user_input, item_input);
  return true;
end;
$$;

create or replace function public.toggle_follow(follower_input uuid, following_input uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  was_following boolean;
begin
  if auth.uid() is null or follower_input is distinct from auth.uid() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if follower_input = following_input then
    return false;
  end if;

  delete from public.nexgigs_follows where follower_id = follower_input and following_id = following_input;
  get diagnostics was_following = row_count;

  if was_following then
    update public.nexgigs_profiles set followers_count = greatest(coalesce(followers_count, 0) - 1, 0) where id = following_input;
    update public.nexgigs_profiles set following_count = greatest(coalesce(following_count, 0) - 1, 0) where id = follower_input;
    return false;
  end if;

  insert into public.nexgigs_follows (follower_id, following_id) values (follower_input, following_input);
  update public.nexgigs_profiles set followers_count = coalesce(followers_count, 0) + 1 where id = following_input;
  update public.nexgigs_profiles set following_count = coalesce(following_count, 0) + 1 where id = follower_input;
  return true;
end;
$$;

create or replace function public.toggle_save_job(job_id_input uuid, user_id_input uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  was_saved boolean;
begin
  if auth.uid() is null or user_id_input is distinct from auth.uid() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  delete from public.nexgigs_saved_jobs where job_id = job_id_input and user_id = user_id_input;
  get diagnostics was_saved = row_count;

  if was_saved then
    update public.nexgigs_jobs set saves_count = greatest(coalesce(saves_count, 0) - 1, 0) where id = job_id_input;
    return false;
  end if;

  insert into public.nexgigs_saved_jobs (job_id, user_id) values (job_id_input, user_id_input);
  update public.nexgigs_jobs set saves_count = coalesce(saves_count, 0) + 1 where id = job_id_input;
  return true;
end;
$$;

create or replace function public.track_unique_view(job_id_input uuid, viewer_id_input uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  is_new boolean;
begin
  if auth.uid() is null or viewer_id_input is distinct from auth.uid() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.nexgigs_job_views (job_id, viewer_id)
  values (job_id_input, viewer_id_input)
  on conflict (job_id, viewer_id) do nothing;
  get diagnostics is_new = row_count;

  if is_new then
    update public.nexgigs_jobs set unique_views = coalesce(unique_views, 0) + 1 where id = job_id_input;
  end if;
  -- Always increment total views.
  update public.nexgigs_jobs set views_count = coalesce(views_count, 0) + 1 where id = job_id_input;
  return is_new;
end;
$$;

create or replace function public.update_view_duration(job_id_input uuid, viewer_id_input uuid, seconds_input integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or viewer_id_input is distinct from auth.uid() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.nexgigs_job_views
  set duration_seconds = greatest(duration_seconds, seconds_input)
  where job_id = job_id_input and viewer_id = viewer_id_input;
end;
$$;

-- Only someone who applied may refresh the count, and it is recounted from
-- the applications so repeated calls cannot inflate it.
create or replace function public.increment_applications(job_id_input uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.nexgigs_applications a
    where a.job_id = job_id_input and a.gigger_id = auth.uid()
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.nexgigs_jobs
  set applications_count = (
    select count(*) from public.nexgigs_applications a where a.job_id = job_id_input
  )
  where id = job_id_input;
end;
$$;

-- create or replace keeps the old grants, so set them explicitly.
revoke execute on function
  public.check_ai_usage(uuid, text, integer),
  public.record_ai_usage(uuid, text),
  public.toggle_favorite_item(uuid, uuid),
  public.toggle_follow(uuid, uuid),
  public.toggle_save_job(uuid, uuid),
  public.track_unique_view(uuid, uuid),
  public.update_view_duration(uuid, uuid, integer),
  public.increment_applications(uuid)
  from public, anon;
grant execute on function
  public.check_ai_usage(uuid, text, integer),
  public.record_ai_usage(uuid, text),
  public.toggle_favorite_item(uuid, uuid),
  public.toggle_follow(uuid, uuid),
  public.toggle_save_job(uuid, uuid),
  public.track_unique_view(uuid, uuid),
  public.update_view_duration(uuid, uuid, integer),
  public.increment_applications(uuid)
  to authenticated, service_role;
