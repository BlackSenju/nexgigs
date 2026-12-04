-- Where each Founding 100 sign-up came from.
--
-- Links to /founders carry ?src=instagram, ?src=flyer and so on (or an
-- ad's utm_source). The server keeps a cleaned-up copy here so the admin
-- Founders tab can count sign-ups per post, platform or flyer. Invite links
-- (?ref=) are already tracked in referred_by.
--
-- Additive and idempotent. Rollback:
--   alter table public.nexgigs_founders drop column signup_source;

alter table public.nexgigs_founders
  add column if not exists signup_source text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'nexgigs_founders_signup_source_check') then
    -- Lowercase letters, digits, - and _, up to 32: the same rule the server uses.
    alter table public.nexgigs_founders add constraint nexgigs_founders_signup_source_check
      check (signup_source is null or signup_source ~ '^[a-z0-9_-]{1,32}$');
  end if;
end $$;
