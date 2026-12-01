-- Rate limits that hold across server instances.
--
-- The app runs on serverless functions, so a counter kept in one instance's
-- memory only bounds bursts on that instance. This keeps one row per limited
-- key in Postgres; nexgigs_rate_limit_hit() counts a hit and says whether the
-- caller is still within its allowance.
--
-- Keys are SHA-256 hashes made by the app (scope + identifier), so this table
-- never holds an email address, IP address or user ID in the clear.
--
-- Only the service role may read the table or call the function.

create table if not exists public.nexgigs_rate_limits (
  key text primary key check (length(key) between 1 and 200),
  window_start timestamptz not null default now(),
  hits integer not null default 1 check (hits >= 1)
);

alter table public.nexgigs_rate_limits enable row level security;
-- No policies: with RLS on, anon and authenticated can't read or write it.
revoke all on table public.nexgigs_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.nexgigs_rate_limits to service_role;

create index if not exists nexgigs_rate_limits_window_start_idx
  on public.nexgigs_rate_limits (window_start);

-- Counts one hit against p_key and returns true while the caller is within
-- p_max hits per p_window_seconds. A fixed window: the first hit starts it,
-- and the count resets once the window has passed.
create or replace function public.nexgigs_rate_limit_hit(
  p_key text,
  p_window_seconds integer,
  p_max integer
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hits integer;
begin
  if p_key is null or length(p_key) not between 1 and 200
     or p_window_seconds is null or p_window_seconds not between 1 and 86400
     or p_max is null or p_max < 1 then
    raise exception 'invalid rate limit arguments';
  end if;

  insert into public.nexgigs_rate_limits as r (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case
      when r.window_start <= now() - make_interval(secs => p_window_seconds) then 1
      else r.hits + 1
    end,
    window_start = case
      when r.window_start <= now() - make_interval(secs => p_window_seconds) then now()
      else r.window_start
    end
  returning r.hits into v_hits;

  -- Keep the table small: about one call in fifty clears keys idle for a day.
  if random() < 0.02 then
    delete from public.nexgigs_rate_limits where window_start < now() - interval '1 day';
  end if;

  return v_hits <= p_max;
end;
$$;

revoke all on function public.nexgigs_rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.nexgigs_rate_limit_hit(text, integer, integer) to service_role;

comment on function public.nexgigs_rate_limit_hit(text, integer, integer) is
  'Counts a hit for a hashed key; true while within p_max per p_window_seconds. Service role only.';
