-- What the "Your plan" card needs to know about a paid plan, kept in step
-- with Stripe by src/lib/plan-sync.ts:
--
--   stripe_status         Stripe's own word for the plan. `status` stays the
--                         one thing features check: 'active' means they're on.
--   cancel_at_period_end  Cancelled, but paid for until current_period_end.
--   grace_ends_at         A payment failed: features stay on until this time.
--   next_tier             A cheaper plan that starts at current_period_end.
--   plan_synced_at        When the last check with Stripe began, so a slow
--                         check can't overwrite a newer one.
--
-- Members can't read these columns from the browser (the table grants select
-- column by column, see 20261204000000); the server shows them their own.
--
-- Additive and idempotent. Rollback: drop the index and the five columns.

alter table public.nexgigs_subscriptions
  add column if not exists stripe_status text,
  add column if not exists cancel_at_period_end boolean not null default false,
  add column if not exists grace_ends_at timestamptz,
  add column if not exists next_tier text,
  add column if not exists plan_synced_at timestamptz;

-- The daily job looks for late payments whose days are up.
create index if not exists nexgigs_subscriptions_grace_idx
  on public.nexgigs_subscriptions (grace_ends_at) where grace_ends_at is not null;
