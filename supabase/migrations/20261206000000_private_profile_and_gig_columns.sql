-- Private columns on profiles and gigs.
--
-- Both tables have a SELECT row policy of `using (true)`, and `anon` and
-- `authenticated` held SELECT on the whole table. Row policies decide which
-- ROWS a role may read, not which COLUMNS, so anyone holding the public API
-- key could read every member's phone number, emergency contact, coordinates
-- and payment-provider ids, and every gig's coordinates and address.
--
-- This replaces the table-wide SELECT with column grants that list the public
-- columns. The row policies are unchanged, so the public columns behave as
-- before. The service role is untouched.
--
-- A column that is not listed below is private. That includes any column
-- added later: grant it here on purpose if a browser should be able to read it.
--
-- Owners read their own private columns through the two functions at the end,
-- because a column grant cannot depend on whose row it is.
--
-- Safe to run more than once: revoking SELECT on a table also clears its
-- column grants, so every run ends in the same state.

-- ── nexgigs_profiles ────────────────────────────────────────────────────────
-- Private: contact_phone, contact_email_public, contact_social,
--   emergency_contact_name, emergency_contact_phone, latitude, longitude,
--   zip_code, stripe_connect_account_id, stripe_customer_id,
--   persona_inquiry_id, checkr_candidate_id, checkr_report_id, checkr_status.

revoke select on public.nexgigs_profiles from public, anon, authenticated;

grant select (
  id, first_name, last_initial, avatar_url, bio,
  city, state, neighborhood, languages,
  verification_tier, identity_verified, background_checked,
  persona_verified_at, checkr_completed_at,
  is_gigger, is_poster, is_business, is_admin,
  share_phone_enabled, share_email_enabled, share_social_enabled,
  followers_count, following_count,
  business_name, business_type, business_description, business_website,
  business_logo_url, business_verified, hiring_categories, team_size,
  onboarding_welcomed, onboarding_tour_completed, onboarding_checklist_dismissed,
  created_at
) on public.nexgigs_profiles to anon, authenticated;

-- ── nexgigs_jobs ────────────────────────────────────────────────────────────
-- Private: latitude, longitude, address, zip_code.

revoke select on public.nexgigs_jobs from public, anon, authenticated;

grant select (
  id, poster_id, title, description, category, subcategory,
  job_type, duration_type,
  price, price_min, price_max, hourly_rate, estimated_hours,
  city, state, neighborhood, is_remote,
  requires_license, requires_background_check, verification_required,
  status, is_urgent, urgent_boost_expires_at,
  team_size_needed, is_team_job, milestone_count,
  start_date, end_date,
  views_count, unique_views, saves_count, applications_count,
  created_at, updated_at
) on public.nexgigs_jobs to anon, authenticated;

-- ── Owner access ────────────────────────────────────────────────────────────
-- Each function returns only rows that belong to the caller, so it can run
-- with the owner's rights (security definer) and still hand nobody anyone
-- else's data. A caller with no session gets no rows.

create or replace function public.nexgigs_my_profile()
returns setof public.nexgigs_profiles
language sql
stable
security definer
set search_path = ''
as $$
  select p.*
  from public.nexgigs_profiles p
  where p.id = (select auth.uid());
$$;

comment on function public.nexgigs_my_profile() is
  'The signed-in member''s own profile row, private columns included.';

create or replace function public.nexgigs_my_jobs_private()
returns table (id uuid, zip_code text, address text, latitude numeric, longitude numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select j.id, j.zip_code, j.address, j.latitude, j.longitude
  from public.nexgigs_jobs j
  where j.poster_id = (select auth.uid());
$$;

comment on function public.nexgigs_my_jobs_private() is
  'The private location columns of the gigs the signed-in member posted.';

-- Supabase grants EXECUTE on new functions to anon by default.
revoke all on function public.nexgigs_my_profile() from public, anon;
revoke all on function public.nexgigs_my_jobs_private() from public, anon;
grant execute on function public.nexgigs_my_profile() to authenticated, service_role;
grant execute on function public.nexgigs_my_jobs_private() to authenticated, service_role;

-- ── Self-check ──────────────────────────────────────────────────────────────
-- Fail the migration, and so roll it back, if a private column is still
-- readable through some grant this file did not expect.

do $$
declare
  leaked text;
begin
  select string_agg(format('%s can read %s.%s', r.rolname, c.table_name, c.column_name), '; ')
    into leaked
  from pg_roles r
  cross join (
    values
      ('nexgigs_profiles', 'contact_phone'), ('nexgigs_profiles', 'contact_email_public'),
      ('nexgigs_profiles', 'contact_social'), ('nexgigs_profiles', 'emergency_contact_name'),
      ('nexgigs_profiles', 'emergency_contact_phone'), ('nexgigs_profiles', 'latitude'),
      ('nexgigs_profiles', 'longitude'), ('nexgigs_profiles', 'zip_code'),
      ('nexgigs_profiles', 'stripe_connect_account_id'), ('nexgigs_profiles', 'stripe_customer_id'),
      ('nexgigs_profiles', 'persona_inquiry_id'), ('nexgigs_profiles', 'checkr_candidate_id'),
      ('nexgigs_profiles', 'checkr_report_id'), ('nexgigs_profiles', 'checkr_status'),
      ('nexgigs_jobs', 'latitude'), ('nexgigs_jobs', 'longitude'),
      ('nexgigs_jobs', 'address'), ('nexgigs_jobs', 'zip_code')
  ) as c(table_name, column_name)
  where r.rolname in ('anon', 'authenticated')
    and has_column_privilege(r.rolname, format('public.%I', c.table_name)::regclass, c.column_name, 'SELECT');

  if leaked is not null then
    raise exception 'Private columns are still readable: %', leaked;
  end if;
end;
$$;

notify pgrst, 'reload schema';
