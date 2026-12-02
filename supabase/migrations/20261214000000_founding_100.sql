-- The Founding 100: early sign-ups from nexgigs.com/founders, before the full
-- launch. Milwaukee-area sellers and gig workers first; anyone else joins the
-- waitlist for their area. Android founders give the Google account they use
-- on Google Play, so an admin can add them to the closed test.
--
-- Server-only: the page and the admin tab use the service role. Nothing here
-- is readable or writable by signed-out visitors or members directly.
--
-- Additive and idempotent. Rollback: drop table public.nexgigs_founders.

create table if not exists public.nexgigs_founders (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) between 3 and 320),
  first_name text not null check (char_length(first_name) between 1 and 50),
  zip_code text not null check (zip_code ~ '^[0-9]{5}$'),
  -- Inside the launch area (Milwaukee to start) when they signed up.
  in_launch_area boolean not null,
  offers text not null check (offers in ('sell', 'services', 'both')),
  business_name text check (business_name is null or char_length(business_name) <= 80),
  instagram text check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  device text not null check (device in ('android', 'iphone', 'other')),
  -- The Google account they use on Google Play, for the Android closed test.
  play_email text check (play_email is null or char_length(play_email) between 3 and 320),
  -- Their own invite code, and whose invite brought them.
  referral_code text not null unique check (referral_code ~ '^[A-Z2-9]{8}$'),
  referred_by uuid references public.nexgigs_founders(id) on delete set null,
  -- Secret for the "stop these emails" link; never shown anywhere else.
  manage_token uuid not null default gen_random_uuid() unique,
  consented_at timestamptz not null,
  unsubscribed_at timestamptz,
  -- When an admin added their Google account to the Play closed test and emailed them the link.
  play_added_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists nexgigs_founders_email_key on public.nexgigs_founders (lower(email));
create index if not exists nexgigs_founders_created_idx on public.nexgigs_founders (created_at);
create index if not exists nexgigs_founders_referred_by_idx on public.nexgigs_founders (referred_by);

alter table public.nexgigs_founders enable row level security;
-- No policies: only the server (service role) reads or writes it.
revoke all on public.nexgigs_founders from public, anon, authenticated;
grant select, insert, update, delete on public.nexgigs_founders to service_role;
