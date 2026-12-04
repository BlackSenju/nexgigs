-- A finished gig only holds a block or suspension open for 14 days.
--
-- 20261209000000_safety_reports_blocks_suspension.sql counts a hire as work
-- still under way unless it's 'cancelled' or 'payment_released'. The gig
-- payment loop (20261216000000) ends every paid gig as 'completed', so every
-- finished gig counted as open work for ever: two people who once did a gig
-- together could keep messaging after one blocked the other, or while one was
-- suspended. Found by the Codex review on PR #24.
--
-- Same function as before, with 'completed' added to the finished statuses.
-- A finished gig still allows messages for 14 days after completed_at.
-- Safe to run more than once.

create or replace function public.nexgigs_users_have_open_order(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.nexgigs_shop_orders o
    where ((o.buyer_id = p_a and o.seller_id = p_b) or (o.buyer_id = p_b and o.seller_id = p_a))
      and o.paid_at is not null
      and (o.dispute_status = 'open'
        or (o.payment_status in ('paid', 'partially_refunded')
            and (((o.fulfillment_status = 'unfulfilled' or o.needs_review)
                  and o.paid_at > now() - interval '60 days')
              or o.fulfilled_at > now() - interval '14 days')))
  ) or exists (
    select 1 from public.nexgigs_hired_jobs h
    where ((h.poster_id = p_a and h.gigger_id = p_b) or (h.poster_id = p_b and h.gigger_id = p_a))
      and (coalesce(h.status, 'active') not in ('cancelled', 'payment_released', 'completed')
        or h.completed_at > now() - interval '14 days')
  );
$$;

revoke execute on function public.nexgigs_users_have_open_order(uuid, uuid) from public, anon, authenticated;
grant execute on function public.nexgigs_users_have_open_order(uuid, uuid) to service_role;
