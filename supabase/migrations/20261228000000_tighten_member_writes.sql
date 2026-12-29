-- Six tables members could write or read more freely than the app needs.
-- Applied to the live database on Dec 25, 2026 as tighten_member_writes and
-- server_only_activity_log. Changes access only; no stored data changes.

-- Notifications come from the server only.
drop policy if exists "Authenticated users can insert notifications" on public.nexgigs_notifications;

-- The email log is written by the server only.
drop policy if exists "Authenticated users can insert email log" on public.nexgigs_email_log;

-- Business listings are approved by an admin. No page uses this table yet, so
-- members only read it until one does.
revoke insert, update, delete on public.nexgigs_businesses from anon, authenticated;

-- Members see the ghost reports they filed. Admins read them all through the server.
drop policy if exists "Ghost reports publicly readable" on public.nexgigs_ghost_reports;
drop policy if exists "Reporters read own ghost reports" on public.nexgigs_ghost_reports;
create policy "Reporters read own ghost reports" on public.nexgigs_ghost_reports
  for select to authenticated using ((select auth.uid()) = reporter_id);

-- The old shop reviews table has no purchase check. Reviews are saved in
-- nexgigs_shop_order_reviews, tied to a paid order.
drop policy if exists "Buyers submit reviews" on public.nexgigs_shop_reviews;

-- The activity log is written by src/lib/audit.ts with the server's key.
drop policy if exists "Authenticated users can insert audit log" on public.nexgigs_audit_log;
