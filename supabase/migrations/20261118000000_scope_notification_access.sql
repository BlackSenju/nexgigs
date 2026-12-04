-- Earlier migrations installed unscoped policies named "Service can manage".
-- Service role already bypasses RLS. Remove those policies for normal clients.
drop policy if exists "Service can manage notifications" on public.nexgigs_notifications;
drop policy if exists "Service can manage subscriptions" on public.nexgigs_push_subscriptions;

-- The initial notification migration used read, while the app uses is_read.
-- Preserve read status from that schema when introducing the app column.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'nexgigs_notifications' and column_name = 'is_read'
  ) then
    alter table public.nexgigs_notifications add column is_read boolean not null default false;
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'nexgigs_notifications' and column_name = 'read'
    ) then
      update public.nexgigs_notifications set is_read = coalesce("read", false);
    end if;
  end if;
end
$$;

drop policy if exists "Users can update own push subscriptions" on public.nexgigs_push_subscriptions;
create policy "Users can update own push subscriptions" on public.nexgigs_push_subscriptions
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
