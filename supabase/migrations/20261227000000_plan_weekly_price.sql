-- A plan billed monthly can also offer a weekly price, and the customer picks.
-- price stays the monthly price; price_weekly is the optional weekly one.
-- NexGigs doesn't charge plans itself yet: the choice goes to the seller in a
-- message.
--
-- Additive and idempotent. Rollback:
--   alter table public.nexgigs_shop_items drop column price_weekly;
alter table public.nexgigs_shop_items add column if not exists price_weekly numeric;

alter table public.nexgigs_shop_items drop constraint if exists nexgigs_shop_items_price_weekly;
alter table public.nexgigs_shop_items add constraint nexgigs_shop_items_price_weekly check (
  price_weekly is null
  or (coalesce(recurring_interval, '') = 'monthly' and price_weekly >= 1 and price_weekly <= 10000)
);
