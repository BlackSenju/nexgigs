-- Phase 1C-3: what a seller can do with a paid order.
--
--   * mark it fulfilled (shipped, handed over, delivered, done);
--   * refund all or part of it;
--   * cancel it before fulfilling, which refunds what is left and puts
--     tracked stock back.
--
-- Refunds go through Stripe. The order's refunded_cents and payment_status
-- still only change when Stripe's charge.refunded event arrives (through
-- nexgigs_shop_order_apply_stripe_event), so the ledger keeps one source of
-- truth for money. The table below records who asked for each refund and
-- why, and stops two clicks from refunding the same money twice.
--
-- Depends on 20261202000000_shop_order_ledger.sql and
-- 20261203000000_shop_fulfillment.sql.

-- ── When the order was fulfilled ────────────────────────────────────────

alter table public.nexgigs_shop_orders
  add column if not exists fulfilled_at timestamptz;

alter table public.nexgigs_shop_orders
  drop constraint if exists nexgigs_shop_orders_fulfilled_at;
alter table public.nexgigs_shop_orders
  add constraint nexgigs_shop_orders_fulfilled_at
  check ((fulfilled_at is null) = (fulfillment_status <> 'fulfilled'));

grant select (fulfilled_at) on public.nexgigs_shop_orders to authenticated;

-- ── Refund requests ─────────────────────────────────────────────────────

create table if not exists public.nexgigs_shop_order_refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.nexgigs_shop_orders(id) on delete restrict,
  requested_by uuid not null references public.nexgigs_profiles(id) on delete restrict,
  actor text not null check (actor in ('seller', 'admin')),
  -- Chosen by the seller's browser per refund form, so a double click or a
  -- retried request finds the first request instead of making a second.
  idempotency_key uuid not null,
  amount_cents integer not null check (amount_cents > 0),
  reason text check (reason is null or char_length(reason) between 1 and 500),
  -- A cancellation: on success the order is marked cancelled and stock returns.
  cancels_order boolean not null default false,
  status text not null default 'requested' check (status in ('requested', 'succeeded', 'failed')),
  stripe_refund_id text unique,
  failure_reason text check (failure_reason is null or char_length(failure_reason) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint nexgigs_shop_order_refunds_request unique (order_id, idempotency_key),
  constraint nexgigs_shop_order_refunds_stripe_id check ((stripe_refund_id is null) or status <> 'requested')
);

create index if not exists nexgigs_shop_order_refunds_order_idx
  on public.nexgigs_shop_order_refunds (order_id, created_at);

alter table public.nexgigs_shop_order_refunds enable row level security;
revoke all on public.nexgigs_shop_order_refunds from anon, authenticated;
-- The Stripe refund id and the request key stay server-side.
grant select (id, order_id, actor, amount_cents, reason, cancels_order, status, created_at)
  on public.nexgigs_shop_order_refunds to authenticated;

drop policy if exists nexgigs_shop_order_refunds_parties_read on public.nexgigs_shop_order_refunds;
-- Order RLS applies inside the subquery: buyer always, seller once paid.
create policy nexgigs_shop_order_refunds_parties_read on public.nexgigs_shop_order_refunds
  for select to authenticated
  using (exists (select 1 from public.nexgigs_shop_orders o where o.id = order_id));

-- Money already refunded or on its way back, for one locked order.
create or replace function public.nexgigs_shop_order_refund_committed(p_order public.nexgigs_shop_orders)
returns integer
language sql stable set search_path = '' as $$
  select greatest(
    p_order.refunded_cents,
    coalesce((select sum(amount_cents) from public.nexgigs_shop_order_refunds
              where order_id = p_order.id and status = 'succeeded'), 0)::integer
  ) + coalesce((select sum(amount_cents) from public.nexgigs_shop_order_refunds
                where order_id = p_order.id and status = 'requested'), 0)::integer
$$;

-- ── Mark fulfilled (seller, own session) ────────────────────────────────

create or replace function public.nexgigs_shop_order_mark_fulfilled(p_order_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_order public.nexgigs_shop_orders;
begin
  if v_uid is null then
    raise exception 'Sign in to update this order' using errcode = '42501';
  end if;

  select * into v_order from public.nexgigs_shop_orders where id = p_order_id for update;
  -- The same answer for "no such order" and "not your order".
  if v_order.id is null or v_order.seller_id <> v_uid or v_order.paid_at is null then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;

  if v_order.fulfillment_status = 'fulfilled' then
    return jsonb_build_object('outcome', 'unchanged', 'order_id', v_order.id);
  end if;
  if v_order.fulfillment_status = 'cancelled' then
    raise exception 'This order was cancelled' using errcode = '22023';
  end if;
  if v_order.payment_status not in ('paid', 'partially_refunded') then
    raise exception 'This order was refunded, so there is nothing to fulfill' using errcode = '22023';
  end if;
  if v_order.needs_review then
    raise exception 'NexGigs is checking this payment. Wait before fulfilling it' using errcode = '22023';
  end if;
  if v_order.dispute_status = 'open' then
    raise exception 'The buyer disputed this payment. Wait for the dispute to close' using errcode = '22023';
  end if;
  if exists (select 1 from public.nexgigs_shop_order_refunds
             where order_id = v_order.id and cancels_order and status = 'requested') then
    raise exception 'You are cancelling this order. Wait for the refund to go through' using errcode = '22023';
  end if;

  update public.nexgigs_shop_orders
  set fulfillment_status = 'fulfilled', fulfilled_at = now(), updated_at = now()
  where id = v_order.id;

  insert into public.nexgigs_shop_order_events (order_id, event, actor, from_status, to_status)
  values (v_order.id, 'fulfilled', 'seller', 'unfulfilled', 'fulfilled');

  return jsonb_build_object('outcome', 'applied', 'order_id', v_order.id, 'buyer_id', v_order.buyer_id,
    'fulfillment_method', v_order.fulfillment_method);
end $$;

-- ── Refund request (server, after it checked who is asking) ─────────────

-- p_amount_cents null means "everything that is left". A cancellation always
-- refunds everything that is left and needs an unfulfilled order.
create or replace function public.nexgigs_shop_order_refund_request(
  p_actor_id uuid,
  p_actor text,
  p_order_id uuid,
  p_idempotency_key uuid,
  p_amount_cents integer,
  p_reason text,
  p_cancel boolean
)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.nexgigs_shop_orders;
  v_refund public.nexgigs_shop_order_refunds;
  v_left integer;
  v_amount integer;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if p_actor not in ('seller', 'admin') then
    raise exception 'Unknown refund actor: %', p_actor;
  end if;
  if p_actor_id is null or p_idempotency_key is null then
    raise exception 'Refund requests need an actor and a request key';
  end if;
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'Keep the reason under 500 characters' using errcode = '22023';
  end if;

  select * into v_order from public.nexgigs_shop_orders where id = p_order_id for update;
  if v_order.id is null or v_order.paid_at is null
     or (p_actor = 'seller' and v_order.seller_id <> p_actor_id) then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;

  -- A retried request returns the first one, whatever it was asked for.
  select * into v_refund from public.nexgigs_shop_order_refunds
  where order_id = v_order.id and idempotency_key = p_idempotency_key;
  if v_refund.id is not null then
    return jsonb_build_object('outcome', 'existing', 'refund_id', v_refund.id, 'status', v_refund.status,
      'amount_cents', v_refund.amount_cents, 'payment_intent_id', v_order.stripe_payment_intent_id,
      'order_id', v_order.id, 'buyer_id', v_order.buyer_id);
  end if;

  if v_order.payment_status not in ('paid', 'partially_refunded') then
    raise exception 'This order has already been fully refunded' using errcode = '22023';
  end if;
  if v_order.dispute_status = 'open' then
    raise exception 'The buyer disputed this payment, so it can''t be refunded until the dispute closes'
      using errcode = '22023';
  end if;
  if p_actor = 'seller' and v_order.needs_review then
    raise exception 'NexGigs is checking this payment. Contact support to refund it' using errcode = '22023';
  end if;
  if v_order.stripe_payment_intent_id is null then
    raise exception 'This payment can''t be refunded from here. Contact support' using errcode = '22023';
  end if;
  if coalesce(p_cancel, false) and v_order.fulfillment_status <> 'unfulfilled' then
    raise exception 'Only orders you haven''t fulfilled yet can be cancelled' using errcode = '22023';
  end if;

  v_left := v_order.total_cents - public.nexgigs_shop_order_refund_committed(v_order);
  if v_left <= 0 then
    raise exception 'A refund for the rest of this order is already on its way' using errcode = '22023';
  end if;

  v_amount := case when coalesce(p_cancel, false) or p_amount_cents is null then v_left else p_amount_cents end;
  if v_amount <= 0 then
    raise exception 'Enter an amount above $0' using errcode = '22023';
  end if;
  if v_amount > v_left then
    raise exception 'You can refund up to $% on this order', to_char(v_left / 100.0, 'FM999999990.00')
      using errcode = '22023';
  end if;

  insert into public.nexgigs_shop_order_refunds
    (order_id, requested_by, actor, idempotency_key, amount_cents, reason, cancels_order)
  values (v_order.id, p_actor_id, p_actor, p_idempotency_key, v_amount, v_reason, coalesce(p_cancel, false))
  returning * into v_refund;

  insert into public.nexgigs_shop_order_events (order_id, event, actor, detail)
  values (v_order.id, case when v_refund.cancels_order then 'cancel_requested' else 'refund_requested' end, p_actor,
    jsonb_build_object('refund_id', v_refund.id, 'amount_cents', v_amount));

  return jsonb_build_object('outcome', 'created', 'refund_id', v_refund.id, 'status', v_refund.status,
    'amount_cents', v_amount, 'payment_intent_id', v_order.stripe_payment_intent_id,
    'order_id', v_order.id, 'buyer_id', v_order.buyer_id);
end $$;

-- ── Refund result (server, after Stripe answered) ───────────────────────

create or replace function public.nexgigs_shop_order_refund_result(
  p_refund_id uuid,
  p_status text,
  p_stripe_refund_id text,
  p_failure_reason text
)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refund public.nexgigs_shop_order_refunds;
  v_order public.nexgigs_shop_orders;
  v_line record;
  v_cancelled boolean := false;
begin
  if p_status not in ('succeeded', 'failed') then
    raise exception 'Unknown refund result: %', p_status;
  end if;
  if p_status = 'succeeded' and (p_stripe_refund_id is null or p_stripe_refund_id !~ '^re_') then
    raise exception 'A successful refund needs its Stripe refund id';
  end if;

  select * into v_refund from public.nexgigs_shop_order_refunds where id = p_refund_id;
  if v_refund.id is null then
    raise exception 'Refund not found' using errcode = 'P0002';
  end if;
  -- Lock the order first, the same order the request takes its locks in.
  select * into v_order from public.nexgigs_shop_orders where id = v_refund.order_id for update;
  select * into v_refund from public.nexgigs_shop_order_refunds where id = p_refund_id for update;

  if v_refund.status <> 'requested' then
    return jsonb_build_object('outcome', 'unchanged', 'status', v_refund.status, 'order_id', v_order.id);
  end if;

  update public.nexgigs_shop_order_refunds
  set status = p_status,
      stripe_refund_id = case when p_status = 'succeeded' then p_stripe_refund_id else stripe_refund_id end,
      failure_reason = case when p_status = 'failed' then left(coalesce(p_failure_reason, 'Stripe declined the refund'), 200) end,
      updated_at = now()
  where id = v_refund.id;

  if p_status = 'failed' then
    insert into public.nexgigs_shop_order_events (order_id, event, actor, detail)
    values (v_order.id, 'refund_failed', 'stripe',
      jsonb_build_object('refund_id', v_refund.id, 'reason', left(coalesce(p_failure_reason, ''), 200)));
    return jsonb_build_object('outcome', 'applied', 'status', 'failed', 'order_id', v_order.id);
  end if;

  insert into public.nexgigs_shop_order_events (order_id, event, actor, detail)
  values (v_order.id, 'refund_accepted', 'stripe',
    jsonb_build_object('refund_id', v_refund.id, 'amount_cents', v_refund.amount_cents));

  if v_refund.cancels_order and v_order.fulfillment_status = 'unfulfilled' then
    update public.nexgigs_shop_orders
    set fulfillment_status = 'cancelled', updated_at = now()
    where id = v_order.id;
    -- Units this order took go back on sale, unless the seller has since
    -- stopped tracking stock for the listing.
    for v_line in
      select id, item_id, stock_taken from public.nexgigs_shop_order_lines
      where order_id = v_order.id and stock_taken > 0 for update
    loop
      update public.nexgigs_shop_items
      set stock_quantity = least(100000, stock_quantity + v_line.stock_taken)
      where id = v_line.item_id and stock_quantity is not null;
      update public.nexgigs_shop_order_lines set stock_taken = 0 where id = v_line.id;
    end loop;
    insert into public.nexgigs_shop_order_events (order_id, event, actor, from_status, to_status)
    values (v_order.id, 'cancelled', v_refund.actor, 'unfulfilled', 'cancelled');
    v_cancelled := true;
  end if;

  return jsonb_build_object('outcome', 'applied', 'status', 'succeeded', 'order_id', v_order.id,
    'cancelled', v_cancelled, 'buyer_id', v_order.buyer_id);
end $$;

-- ── Execute rights ──────────────────────────────────────────────────────

revoke execute on function public.nexgigs_shop_order_refund_committed(public.nexgigs_shop_orders)
  from public, anon, authenticated;
revoke execute on function public.nexgigs_shop_order_mark_fulfilled(uuid) from public, anon;
grant execute on function public.nexgigs_shop_order_mark_fulfilled(uuid) to authenticated, service_role;
revoke execute on function public.nexgigs_shop_order_refund_request(uuid, text, uuid, uuid, integer, text, boolean)
  from public, anon, authenticated;
grant execute on function public.nexgigs_shop_order_refund_request(uuid, text, uuid, uuid, integer, text, boolean)
  to service_role;
revoke execute on function public.nexgigs_shop_order_refund_result(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.nexgigs_shop_order_refund_result(uuid, text, text, text) to service_role;
