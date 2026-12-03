-- Live chat updates: the messages page subscribes to new rows in
-- nexgigs_messages through Supabase Realtime, but the table was never added
-- to the supabase_realtime publication, so nothing arrived and a chat only
-- updated on reload (found 2026-12-02 on staging and prod).
--
-- Realtime checks RLS for each subscriber, and "Participants view messages"
-- lets only the two people in a conversation read its rows, so this shows
-- no one else's messages. Safe to run again; a database without the
-- publication (local test databases) is left alone.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'nexgigs_messages'
     ) then
    alter publication supabase_realtime add table public.nexgigs_messages;
  end if;
end
$$;
