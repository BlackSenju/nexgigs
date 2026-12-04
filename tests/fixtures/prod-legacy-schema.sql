-- Production objects that predate the repo's migrations, copied from the
-- nexgigs-staging schema (which mirrors prod) on 2026-11-30. Policies and
-- function bodies are as found there, holes included, so the hardening
-- migration is tested against what it will really meet.

create table public.nexgigs_profiles (
  id uuid primary key references auth.users(id),
  first_name text,
  verification_tier text default 'basic',
  is_business boolean default false,
  identity_verified boolean default false,
  followers_count integer default 0,
  following_count integer default 0
);
alter table public.nexgigs_profiles enable row level security;
create policy "Profiles are publicly readable" on public.nexgigs_profiles for select using (true);

create table public.nexgigs_jobs (
  id uuid primary key default gen_random_uuid(),
  poster_id uuid references public.nexgigs_profiles(id),
  title text not null,
  views_count integer default 0,
  applications_count integer default 0,
  unique_views integer default 0,
  saves_count integer default 0,
  created_at timestamptz default now()
);
alter table public.nexgigs_jobs enable row level security;
create policy "Jobs are publicly readable" on public.nexgigs_jobs for select using (true);

create table public.nexgigs_applications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.nexgigs_jobs(id),
  gigger_id uuid references public.nexgigs_profiles(id),
  created_at timestamptz default now(),
  unique (job_id, gigger_id)
);
alter table public.nexgigs_applications enable row level security;
create policy "Giggers manage own applications" on public.nexgigs_applications
  for all using (auth.uid() = gigger_id);

create table public.nexgigs_hired_jobs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.nexgigs_jobs(id) on delete cascade,
  poster_id uuid references public.nexgigs_profiles(id) on delete cascade,
  gigger_id uuid references public.nexgigs_profiles(id) on delete cascade,
  agreed_price numeric not null
);
alter table public.nexgigs_hired_jobs enable row level security;
create policy "Hired jobs visible to participants" on public.nexgigs_hired_jobs
  for select using ((auth.uid() = poster_id) or (auth.uid() = gigger_id));

create table public.nexgigs_team_pay_splits (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.nexgigs_hired_jobs(id) on delete cascade,
  member_id uuid references public.nexgigs_profiles(id) on delete cascade,
  percentage integer not null,
  status text default 'pending'
);
alter table public.nexgigs_team_pay_splits enable row level security;
create policy "Team splits visible to participants" on public.nexgigs_team_pay_splits
  for select using ((auth.uid() = member_id) or (auth.uid() in (
    select nexgigs_hired_jobs.poster_id from nexgigs_hired_jobs
    where (nexgigs_hired_jobs.id = nexgigs_hired_jobs.job_id))));

create table public.nexgigs_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references public.nexgigs_profiles(id) on delete cascade,
  tier text not null,
  price_monthly numeric,
  stripe_subscription_id text,
  status text default 'active',
  current_period_end timestamptz,
  created_at timestamptz default now()
);
alter table public.nexgigs_subscriptions enable row level security;
create policy "Service can manage subscriptions" on public.nexgigs_subscriptions for all using (true) with check (true);
create policy "Users can view own subscription" on public.nexgigs_subscriptions for select using (auth.uid() = user_id);
create policy "Users view own subscriptions" on public.nexgigs_subscriptions for select using (auth.uid() = user_id);

create table public.nexgigs_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric not null default 0,
  type text not null,
  description text,
  xp_spent integer default 0,
  created_at timestamptz not null default now()
);
alter table public.nexgigs_credits enable row level security;
create policy "Users can view own credits" on public.nexgigs_credits for select using (auth.uid() = user_id);
create policy "Service can manage credits" on public.nexgigs_credits for all using (true) with check (true);

create table public.nexgigs_support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null,
  description text not null,
  category text not null default 'general',
  priority text not null default 'normal',
  status text not null default 'open',
  admin_response text,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.nexgigs_support_tickets enable row level security;
create policy "Users can view own tickets" on public.nexgigs_support_tickets for select using (auth.uid() = user_id);
create policy "Service can manage tickets" on public.nexgigs_support_tickets for all using (true) with check (true);

create table public.nexgigs_talent_pool (
  id uuid primary key default gen_random_uuid(),
  business_user_id uuid not null references auth.users(id) on delete cascade,
  gigger_id uuid not null references auth.users(id) on delete cascade,
  note text,
  tags text[] default '{}',
  created_at timestamptz not null default now(),
  unique (business_user_id, gigger_id)
);
alter table public.nexgigs_talent_pool enable row level security;
create policy "Users can view own talent pool" on public.nexgigs_talent_pool for select using (auth.uid() = business_user_id);
create policy "Service can manage talent pool" on public.nexgigs_talent_pool for all using (true) with check (true);

create table public.nexgigs_beta_testers (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  device_type text not null default 'android',
  notes text,
  invited boolean default false,
  invited_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.nexgigs_beta_testers enable row level security;
create policy "Service can manage beta testers" on public.nexgigs_beta_testers for all using (true) with check (true);

create table public.nexgigs_ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  feature text not null,
  used_at timestamptz not null default now()
);
alter table public.nexgigs_ai_usage enable row level security;
create policy "Users can view own usage" on public.nexgigs_ai_usage for select using (auth.uid() = user_id);

create table public.nexgigs_follows (
  id uuid primary key default gen_random_uuid(),
  follower_id uuid, following_id uuid,
  created_at timestamptz default now(),
  unique (follower_id, following_id)
);
alter table public.nexgigs_follows enable row level security;
create policy "Follows publicly readable" on public.nexgigs_follows for select using (true);
create policy "Users manage own follows" on public.nexgigs_follows for all using (auth.uid() = follower_id);

create table public.nexgigs_saved_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid, job_id uuid,
  created_at timestamptz default now(),
  unique (user_id, job_id)
);
alter table public.nexgigs_saved_jobs enable row level security;
create policy "Users manage own saved jobs" on public.nexgigs_saved_jobs for all using (auth.uid() = user_id);

create table public.nexgigs_favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid, item_id uuid,
  created_at timestamptz default now(),
  unique (user_id, item_id)
);
alter table public.nexgigs_favorites enable row level security;
create policy "Users manage own favorites" on public.nexgigs_favorites for all using (auth.uid() = user_id);

create table public.nexgigs_job_views (
  id uuid primary key default gen_random_uuid(),
  job_id uuid, viewer_id uuid,
  duration_seconds integer default 0,
  created_at timestamptz default now(),
  unique (job_id, viewer_id)
);
alter table public.nexgigs_job_views enable row level security;
create policy "Job views insertable by authenticated" on public.nexgigs_job_views
  for insert with check (auth.uid() is not null);

-- ---------------------------------------------------------------------------
-- Functions, verbatim from staging (no search_path, executable by everyone).
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.can_user_post_job(user_id_input uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
AS $function$
DECLARE
  user_tier TEXT;
  job_count INTEGER;
BEGIN
  SELECT tier INTO user_tier FROM nexgigs_subscriptions
  WHERE user_id = user_id_input AND status = 'active'
  ORDER BY created_at DESC LIMIT 1;
  IF user_tier IS NULL OR user_tier NOT LIKE 'business%' THEN
    RETURN true;
  END IF;
  IF user_tier = 'business_starter' THEN
    SELECT COUNT(*) INTO job_count FROM nexgigs_jobs
    WHERE poster_id = user_id_input
    AND created_at >= date_trunc('month', NOW());
    RETURN job_count < 10;
  END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.check_ai_usage(p_user_id uuid, p_feature text, p_limit integer)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
AS $function$
DECLARE
  usage_count int;
BEGIN
  SELECT COUNT(*) INTO usage_count
  FROM nexgigs_ai_usage
  WHERE user_id = p_user_id
    AND feature = p_feature
    AND used_at > now() - interval '24 hours';
  RETURN usage_count < p_limit;
END;
$function$;

CREATE OR REPLACE FUNCTION public.decrement_applications(job_id_input uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER
AS $function$
BEGIN
  UPDATE nexgigs_jobs SET applications_count = GREATEST(COALESCE(applications_count, 0) - 1, 0) WHERE id = job_id_input;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_poster_service_fee(user_id_input uuid)
 RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER
AS $function$
DECLARE
  user_tier TEXT;
BEGIN
  SELECT tier INTO user_tier FROM nexgigs_subscriptions
  WHERE user_id = user_id_input AND status = 'active'
  ORDER BY created_at DESC LIMIT 1;
  RETURN CASE
    WHEN user_tier = 'enterprise' THEN 0.03
    WHEN user_tier IN ('business_growth', 'premium') THEN 0.05
    ELSE 0.07
  END;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_commission_rate(user_id_input uuid)
 RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER
AS $function$
DECLARE
  user_tier TEXT;
BEGIN
  SELECT tier INTO user_tier FROM nexgigs_subscriptions
  WHERE user_id = user_id_input AND status = 'active'
  ORDER BY created_at DESC LIMIT 1;
  RETURN CASE
    WHEN user_tier = 'elite' THEN 0.00
    WHEN user_tier = 'pro' THEN 0.02
    ELSE 0.03
  END;
END;
$function$;

CREATE OR REPLACE FUNCTION public.increment_applications(job_id_input uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER
AS $function$
BEGIN
  UPDATE nexgigs_jobs SET applications_count = COALESCE(applications_count, 0) + 1 WHERE id = job_id_input;
END;
$function$;

CREATE OR REPLACE FUNCTION public.increment_views(job_id_input uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER
AS $function$
BEGIN
  UPDATE nexgigs_jobs SET views_count = COALESCE(views_count, 0) + 1 WHERE id = job_id_input;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_ai_usage(p_user_id uuid, p_feature text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER
AS $function$
BEGIN
  INSERT INTO nexgigs_ai_usage (user_id, feature) VALUES (p_user_id, p_feature);
END;
$function$;

CREATE OR REPLACE FUNCTION public.toggle_favorite_item(user_input uuid, item_input uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
AS $function$
DECLARE
  was_favorited BOOLEAN;
BEGIN
  DELETE FROM nexgigs_favorites WHERE user_id = user_input AND item_id = item_input;
  GET DIAGNOSTICS was_favorited = ROW_COUNT;
  IF was_favorited THEN
    RETURN false;
  ELSE
    INSERT INTO nexgigs_favorites (user_id, item_id) VALUES (user_input, item_input);
    RETURN true;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.toggle_follow(follower_input uuid, following_input uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
AS $function$
DECLARE
  was_following BOOLEAN;
BEGIN
  IF follower_input = following_input THEN
    RETURN false;
  END IF;
  DELETE FROM nexgigs_follows WHERE follower_id = follower_input AND following_id = following_input;
  GET DIAGNOSTICS was_following = ROW_COUNT;
  IF was_following THEN
    UPDATE nexgigs_profiles SET followers_count = GREATEST(COALESCE(followers_count, 0) - 1, 0) WHERE id = following_input;
    UPDATE nexgigs_profiles SET following_count = GREATEST(COALESCE(following_count, 0) - 1, 0) WHERE id = follower_input;
    RETURN false;
  ELSE
    INSERT INTO nexgigs_follows (follower_id, following_id) VALUES (follower_input, following_input);
    UPDATE nexgigs_profiles SET followers_count = COALESCE(followers_count, 0) + 1 WHERE id = following_input;
    UPDATE nexgigs_profiles SET following_count = COALESCE(following_count, 0) + 1 WHERE id = follower_input;
    RETURN true;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.toggle_save_job(job_id_input uuid, user_id_input uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
AS $function$
DECLARE
  was_saved BOOLEAN;
BEGIN
  DELETE FROM nexgigs_saved_jobs WHERE job_id = job_id_input AND user_id = user_id_input;
  GET DIAGNOSTICS was_saved = ROW_COUNT;
  IF was_saved THEN
    UPDATE nexgigs_jobs SET saves_count = GREATEST(COALESCE(saves_count, 0) - 1, 0) WHERE id = job_id_input;
    RETURN false;
  ELSE
    INSERT INTO nexgigs_saved_jobs (job_id, user_id) VALUES (job_id_input, user_id_input);
    UPDATE nexgigs_jobs SET saves_count = COALESCE(saves_count, 0) + 1 WHERE id = job_id_input;
    RETURN true;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.track_unique_view(job_id_input uuid, viewer_id_input uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
AS $function$
DECLARE
  is_new BOOLEAN;
BEGIN
  INSERT INTO nexgigs_job_views (job_id, viewer_id)
  VALUES (job_id_input, viewer_id_input)
  ON CONFLICT (job_id, viewer_id) DO NOTHING;
  GET DIAGNOSTICS is_new = ROW_COUNT;
  IF is_new THEN
    UPDATE nexgigs_jobs SET unique_views = COALESCE(unique_views, 0) + 1 WHERE id = job_id_input;
  END IF;
  UPDATE nexgigs_jobs SET views_count = COALESCE(views_count, 0) + 1 WHERE id = job_id_input;
  RETURN is_new;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_user_subscription_tier()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
AS $function$
BEGIN
  IF NEW.status = 'active' THEN
    UPDATE nexgigs_profiles
    SET verification_tier = CASE
      WHEN NEW.tier IN ('elite', 'business_growth', 'enterprise') THEN 'premium'
      WHEN NEW.tier IN ('pro', 'business_starter') THEN 'verified'
      ELSE verification_tier
    END,
    is_business = CASE
      WHEN NEW.tier IN ('business_starter', 'business_growth', 'enterprise') THEN true
      ELSE is_business
    END
    WHERE id = NEW.user_id;
  END IF;
  IF NEW.status = 'cancelled' OR NEW.status = 'expired' THEN
    UPDATE nexgigs_profiles
    SET verification_tier = CASE WHEN identity_verified THEN 'verified' ELSE 'basic' END,
    is_business = false
    WHERE id = NEW.user_id;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER on_subscription_change AFTER INSERT OR UPDATE ON public.nexgigs_subscriptions
  FOR EACH ROW EXECUTE FUNCTION update_user_subscription_tier();

CREATE OR REPLACE FUNCTION public.update_view_duration(job_id_input uuid, viewer_id_input uuid, seconds_input integer)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER
AS $function$
BEGIN
  UPDATE nexgigs_job_views
  SET duration_seconds = GREATEST(duration_seconds, seconds_input)
  WHERE job_id = job_id_input AND viewer_id = viewer_id_input;
END;
$function$;
