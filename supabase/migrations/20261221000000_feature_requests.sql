-- "Behind the Business": requests from nexgigs.com/feature by local business
-- owners who'd like a short video about their business on the NexGigs
-- YouTube channel. A request is only a request; nothing here schedules a
-- visit. Joining NexGigs is not required, so there is no link to an account
-- or to nexgigs_founders.
--
-- Never a street or home address: some owners work from home. The zip code
-- is enough to plan; the address is asked for later, in person, if a visit
-- happens.
--
-- Server-only, like nexgigs_founders: the page's server action inserts with
-- the service role and the admin Features tab reads with it. Signed-out
-- visitors and members can't read or write this table directly.
--
-- Additive and idempotent. Rollback:
--   drop table public.nexgigs_feature_requests;

create table if not exists public.nexgigs_feature_requests (
  id uuid primary key default gen_random_uuid(),
  contact_name text not null check (char_length(contact_name) between 1 and 80),
  business_name text not null check (char_length(business_name) between 1 and 80),
  -- One line about what the business does.
  what_they_do text not null check (char_length(what_they_do) between 1 and 120),
  zip_code text not null check (zip_code ~ '^[0-9]{5}$'),
  -- Inside the launch area (Milwaukee to start) when they asked.
  in_launch_area boolean not null,
  email text check (email is null or char_length(email) between 3 and 320),
  -- US number, digits only.
  phone text check (phone is null or phone ~ '^[2-9][0-9]{9}$'),
  contact_pref text check (contact_pref is null or contact_pref in ('call', 'text', 'email')),
  -- Instagram handle or website, as typed. Shown to admins as plain text.
  link text check (link is null or char_length(link) between 1 and 200),
  note text check (note is null or char_length(note) <= 500),
  consented_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint nexgigs_feature_requests_reachable_check check (email is not null or phone is not null)
);

alter table public.nexgigs_feature_requests
  add column if not exists signup_source text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'nexgigs_feature_requests_signup_source_check') then
    -- Same rule as nexgigs_founders.signup_source and the server's normalizeSignupSource().
    alter table public.nexgigs_feature_requests add constraint nexgigs_feature_requests_signup_source_check
      check (signup_source is null or signup_source ~ '^[a-z0-9_-]{1,32}$');
  end if;
end $$;

create index if not exists nexgigs_feature_requests_created_idx on public.nexgigs_feature_requests (created_at);
-- The action looks for a repeat from the same email or phone before saving.
create index if not exists nexgigs_feature_requests_email_idx on public.nexgigs_feature_requests (lower(email));
create index if not exists nexgigs_feature_requests_phone_idx on public.nexgigs_feature_requests (phone);

alter table public.nexgigs_feature_requests enable row level security;
-- No policies: only the server (service role) reads or writes it.
revoke all on public.nexgigs_feature_requests from public, anon, authenticated;
grant select, insert, update, delete on public.nexgigs_feature_requests to service_role;
