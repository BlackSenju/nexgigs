-- Whether a member wants NexGigs' news and gig-match emails, and the private
-- token in the unsubscribe link of each one. Emails about their own gigs,
-- orders, messages and account don't look at this.
--
-- It points at the sign-in, not the profile, because the weekly email starts
-- from the list of sign-ins. Holds no name or address.
create table if not exists public.nexgigs_email_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- Lets someone unsubscribe without signing in. Only ever put in their own emails.
  unsubscribe_token uuid not null unique default gen_random_uuid(),
  marketing_opted_out_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.nexgigs_email_preferences enable row level security;
-- No policies: only the server reads or writes this, so a token never reaches anyone else.
revoke all on public.nexgigs_email_preferences from public, anon, authenticated;
grant select, insert, update, delete on public.nexgigs_email_preferences to service_role;
