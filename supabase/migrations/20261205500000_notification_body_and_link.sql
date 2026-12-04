-- The app writes and reads notifications as (title, body, link). Some
-- databases were created before that and have (title, message, action_url)
-- with message required, so every notification insert from the app fails
-- there. 20260408_notifications_table.sql could not fix it: it is
-- `create table if not exists`, and the table already existed.
--
-- This makes both shapes work with the app, without dropping anything:
--   - adds body and link where they are missing;
--   - copies message -> body and action_url -> link for existing rows;
--   - stops requiring message, since the app no longer writes it.
-- Safe to run on a database that already has body and link, and safe to run twice.

alter table public.nexgigs_notifications add column if not exists body text;
alter table public.nexgigs_notifications add column if not exists link text;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'nexgigs_notifications' and column_name = 'message'
  ) then
    execute 'update public.nexgigs_notifications set body = message where body is null and message is not null';
    execute 'alter table public.nexgigs_notifications alter column message drop not null';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'nexgigs_notifications' and column_name = 'action_url'
  ) then
    execute 'update public.nexgigs_notifications set link = action_url where link is null and action_url is not null';
  end if;
end
$$;
