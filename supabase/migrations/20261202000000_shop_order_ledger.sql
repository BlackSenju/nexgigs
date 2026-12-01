-- Phase 1C-1: shop order ledger.
--
-- Every shop checkout now has an order row before Stripe is called. The row
-- holds immutable line and money snapshots in integer cents, and Stripe
-- webhook events move it between payment states exactly once.
--
-- Nothing here is writable by browsers. Buyers can read their own orders;
-- sellers can read an order only once it has been paid. All writes go through
-- the functions below, which only the service role may execute.

do $$
declare
  missing text;
begin
  select string_agg(need.tbl || '.' || need.col, ', ') into missing
  from (values
    ('nexgigs_profiles', 'id'),
    ('nexgigs_shop_items', 'id'),
    ('nexgigs_shop_items', 'seller_id')
  ) as need(tbl, col)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = need.tbl and c.column_name = need.col
  );
  if missing is not null then
    raise exception 'Shop orders need these columns: %', missing;
  end if;
end $$;

-- Production already has an older nexgigs_shop_orders from before the
-- ledger: never written by the app, no idempotency_key, no rows. It is kept
-- as nexgigs_shop_orders_legacy rather than dropped, closed to browsers, and
-- contact exchanges are pointed at the new table below. Refuses to run if the
-- old table or its contact-exchange links hold anything.
do $$
begin
  if to_regclass('public.nexgigs_shop_orders') is null
     or exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'nexgigs_shop_orders'
                  and column_name = 'idempotency_key') then
    return;
  end if;
  if exists (select 1 from public.nexgigs_shop_orders) then
    raise exception 'The old nexgigs_shop_orders has rows; move them before running the order ledger';
  end if;
  if to_regclass('public.nexgigs_contact_exchanges') is not null then
    if exists (select 1 from public.nexgigs_contact_exchanges where order_id is not null) then
      raise exception 'Contact exchanges link to old shop orders; clear order_id before running the order ledger';
    end if;
    alter table public.nexgigs_contact_exchanges drop constraint if exists nexgigs_contact_exchanges_order_id_fkey;
  end if;
  alter table public.nexgigs_shop_orders rename to nexgigs_shop_orders_legacy;
  if exists (select 1 from pg_constraint where conname = 'nexgigs_shop_orders_pkey'
             and conrelid = 'public.nexgigs_shop_orders_legacy'::regclass) then
    alter table public.nexgigs_shop_orders_legacy rename constraint nexgigs_shop_orders_pkey to nexgigs_shop_orders_legacy_pkey;
  end if;
  alter table public.nexgigs_shop_orders_legacy enable row level security;
  revoke all on public.nexgigs_shop_orders_legacy from anon, authenticated;
end $$;

-- ── Tables ──────────────────────────────────────────────────────────────

create table public.nexgigs_shop_orders (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.nexgigs_profiles(id) on delete restrict,
  seller_id uuid not null references public.nexgigs_profiles(id) on delete restrict,
  -- Chosen by the buyer's browser per checkout attempt, so a double click or
  -- a retried request returns the same order instead of making a second one.
  idempotency_key uuid not null,
  payment_status text not null default 'awaiting_payment' check (payment_status in (
    'awaiting_payment', 'paid', 'failed', 'expired', 'cancelled', 'refunded', 'partially_refunded'
  )),
  fulfillment_status text not null default 'unfulfilled'
    check (fulfillment_status in ('unfulfilled', 'fulfilled', 'cancelled')),
  dispute_status text not null default 'none' check (dispute_status in ('none', 'open', 'won', 'lost')),
  -- Set when Stripe reports a payment that doesn't match the order; someone
  -- has to check it in Stripe before anything is fulfilled.
  needs_review boolean not null default false,
  fulfillment_method text not null
    check (fulfillment_method in ('digital', 'service', 'pickup', 'local_delivery', 'shipping')),
  currency text not null default 'usd' check (currency = 'usd'),
  subtotal_cents integer not null check (subtotal_cents > 0),
  shipping_cents integer not null default 0 check (shipping_cents >= 0),
  delivery_cents integer not null default 0 check (delivery_cents >= 0),
  -- Sales tax is not collected yet; the column exists so the snapshot is
  -- complete once a tax approach is approved.
  tax_cents integer not null default 0 check (tax_cents >= 0),
  discount_cents integer not null default 0 check (discount_cents >= 0),
  total_cents integer not null check (total_cents between 1 and 99999999),
  fee_bps integer not null check (fee_bps between 0 and 10000),
  platform_fee_cents integer not null check (platform_fee_cents >= 0),
  refunded_cents integer not null default 0,
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text unique,
  -- Fixed when the order is made, so every Stripe call for it sends the same
  -- parameters under the same idempotency key.
  checkout_expires_at timestamptz not null default (now() + interval '1 hour'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint nexgigs_shop_orders_not_own check (buyer_id <> seller_id),
  constraint nexgigs_shop_orders_total check (
    total_cents = subtotal_cents + shipping_cents + delivery_cents + tax_cents - discount_cents
  ),
  constraint nexgigs_shop_orders_fee check (platform_fee_cents <= total_cents),
  constraint nexgigs_shop_orders_refund check (refunded_cents between 0 and total_cents),
  constraint nexgigs_shop_orders_paid_at check (
    (paid_at is null) = (payment_status in ('awaiting_payment', 'failed', 'expired', 'cancelled'))
  ),
  constraint nexgigs_shop_orders_request unique (buyer_id, idempotency_key)
);

create index nexgigs_shop_orders_buyer_idx on public.nexgigs_shop_orders (buyer_id, created_at desc);
create index nexgigs_shop_orders_seller_idx on public.nexgigs_shop_orders (seller_id, created_at desc)
  where paid_at is not null;

create table public.nexgigs_shop_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.nexgigs_shop_orders(id) on delete restrict,
  -- Listings are soft-deleted today; set null keeps the snapshot if one is ever removed.
  item_id uuid references public.nexgigs_shop_items(id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  listing_type text not null,
  tier text check (tier in ('basic', 'standard', 'premium')),
  unit_price_cents integer not null check (unit_price_cents > 0),
  quantity integer not null check (quantity between 1 and 99),
  line_total_cents integer not null,
  constraint nexgigs_shop_order_lines_total check (line_total_cents = unit_price_cents * quantity)
);

create index nexgigs_shop_order_lines_order_idx on public.nexgigs_shop_order_lines (order_id);

create table public.nexgigs_shop_order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.nexgigs_shop_orders(id) on delete restrict,
  event text not null,
  actor text not null check (actor in ('buyer', 'seller', 'stripe', 'system', 'admin')),
  from_status text,
  to_status text,
  stripe_event_id text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index nexgigs_shop_order_events_order_idx on public.nexgigs_shop_order_events (order_id, id);

-- One row per Stripe event that touched a shop order, so retries and
-- duplicate deliveries are recognised and skipped.
create table public.nexgigs_shop_stripe_events (
  id text primary key check (id ~ '^evt_'),
  type text not null,
  order_id uuid not null references public.nexgigs_shop_orders(id) on delete restrict,
  outcome text not null check (outcome in ('applied', 'ignored', 'mismatch')),
  processed_at timestamptz not null default now()
);

-- The audit trail is append-only, even for the service role.
create function public.nexgigs_shop_order_events_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Shop order events are append-only';
end $$;

create trigger nexgigs_shop_order_events_append_only
  before update or delete on public.nexgigs_shop_order_events
  for each row execute function public.nexgigs_shop_order_events_append_only();

-- Contact exchanges (from the gigs side) can name the shop order they came
-- from; that link now points at the ledger.
do $$
begin
  if to_regclass('public.nexgigs_contact_exchanges') is not null
     and exists (select 1 from information_schema.columns where table_schema = 'public'
                 and table_name = 'nexgigs_contact_exchanges' and column_name = 'order_id')
     and not exists (select 1 from pg_constraint where conname = 'nexgigs_contact_exchanges_order_id_fkey') then
    alter table public.nexgigs_contact_exchanges add constraint nexgigs_contact_exchanges_order_id_fkey
      foreign key (order_id) references public.nexgigs_shop_orders(id) on delete set null;
  end if;
end $$;

-- ── Access ──────────────────────────────────────────────────────────────

alter table public.nexgigs_shop_orders enable row level security;
alter table public.nexgigs_shop_order_lines enable row level security;
alter table public.nexgigs_shop_order_events enable row level security;
alter table public.nexgigs_shop_stripe_events enable row level security;

-- Supabase grants new tables to anon and authenticated by default.
revoke all on public.nexgigs_shop_orders, public.nexgigs_shop_order_lines,
  public.nexgigs_shop_order_events, public.nexgigs_shop_stripe_events
  from anon, authenticated;
-- Column grants keep Stripe references and the request key server-side.
grant select (
  id, buyer_id, seller_id, payment_status, fulfillment_status, dispute_status, needs_review,
  fulfillment_method, currency, subtotal_cents, shipping_cents, delivery_cents, tax_cents,
  discount_cents, total_cents, fee_bps, platform_fee_cents, refunded_cents, checkout_expires_at,
  created_at, updated_at, paid_at
) on public.nexgigs_shop_orders to authenticated;
grant select on public.nexgigs_shop_order_lines to authenticated;

create policy nexgigs_shop_orders_parties_read on public.nexgigs_shop_orders
  for select to authenticated
  using (buyer_id = (select auth.uid()) or (seller_id = (select auth.uid()) and paid_at is not null));

-- Order RLS applies inside the subquery, so lines follow their order.
create policy nexgigs_shop_order_lines_parties_read on public.nexgigs_shop_order_lines
  for select to authenticated
  using (exists (select 1 from public.nexgigs_shop_orders o where o.id = order_id));

-- ── Create ──────────────────────────────────────────────────────────────

-- p_lines: [{ item_id, title, listing_type, tier, unit_price_cents, quantity }]
-- Totals and the platform fee are computed here, in integer cents, so the
-- Stripe session is built from exactly what was stored.
create function public.nexgigs_shop_order_create(
  p_buyer_id uuid,
  p_seller_id uuid,
  p_idempotency_key uuid,
  p_fulfillment_method text,
  p_fee_bps integer,
  p_lines jsonb
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_order public.nexgigs_shop_orders;
  v_subtotal bigint;
  v_count integer;
  v_created boolean := true;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) <> 1 then
    raise exception 'A shop order has exactly one line for now';
  end if;

  select * into v_order from public.nexgigs_shop_orders
  where buyer_id = p_buyer_id and idempotency_key = p_idempotency_key;

  if not found then
    select sum((l->>'unit_price_cents')::bigint * (l->>'quantity')::bigint), count(*)
      into v_subtotal, v_count
    from jsonb_array_elements(p_lines) l;

    begin
      insert into public.nexgigs_shop_orders (
        buyer_id, seller_id, idempotency_key, fulfillment_method,
        subtotal_cents, total_cents, fee_bps, platform_fee_cents
      ) values (
        p_buyer_id, p_seller_id, p_idempotency_key, p_fulfillment_method,
        v_subtotal, v_subtotal, p_fee_bps, ((v_subtotal * p_fee_bps + 5000) / 10000)
      ) returning * into v_order;
    exception when unique_violation then
      -- A concurrent request with the same key won the race.
      select * into strict v_order from public.nexgigs_shop_orders
      where buyer_id = p_buyer_id and idempotency_key = p_idempotency_key;
      v_created := false;
    end;

    if v_created then
      insert into public.nexgigs_shop_order_lines (
        order_id, item_id, title, listing_type, tier, unit_price_cents, quantity, line_total_cents
      )
      select v_order.id, (l->>'item_id')::uuid, l->>'title', l->>'listing_type', nullif(l->>'tier', ''),
        (l->>'unit_price_cents')::integer, (l->>'quantity')::integer,
        (l->>'unit_price_cents')::integer * (l->>'quantity')::integer
      from jsonb_array_elements(p_lines) l;

      insert into public.nexgigs_shop_order_events (order_id, event, actor, to_status)
      values (v_order.id, 'created', 'buyer', v_order.payment_status);
    end if;
  else
    v_created := false;
  end if;

  return jsonb_build_object(
    'order_id', v_order.id,
    'created', v_created,
    'payment_status', v_order.payment_status,
    'stripe_checkout_session_id', v_order.stripe_checkout_session_id,
    'checkout_expires_at', v_order.checkout_expires_at,
    'total_cents', v_order.total_cents,
    'platform_fee_cents', v_order.platform_fee_cents,
    -- A reused key must describe the same purchase.
    'matches', v_order.seller_id = p_seller_id and (
      select coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'tier', tier, 'quantity', quantity)), '[]'::jsonb)
      from public.nexgigs_shop_order_lines where order_id = v_order.id
    ) = (
      select coalesce(jsonb_agg(jsonb_build_object(
        'item_id', (l->>'item_id')::uuid, 'tier', nullif(l->>'tier', ''), 'quantity', (l->>'quantity')::integer
      )), '[]'::jsonb)
      from jsonb_array_elements(p_lines) l
    ),
    'lines', (
      select jsonb_agg(jsonb_build_object(
        'title', title, 'tier', tier, 'unit_price_cents', unit_price_cents, 'quantity', quantity
      ) order by id)
      from public.nexgigs_shop_order_lines where order_id = v_order.id
    )
  );
end $$;

-- Records the Stripe Checkout Session made for an order. Refused for a
-- different session than the one recorded, and for an order that is no
-- longer awaiting payment, so a closed order never gets a payable session.
create function public.nexgigs_shop_order_attach_checkout(p_order_id uuid, p_session_id text)
returns boolean
language plpgsql set search_path = '' as $$
declare
  v_current text;
  v_status text;
begin
  select stripe_checkout_session_id, payment_status into v_current, v_status
  from public.nexgigs_shop_orders where id = p_order_id for update;
  if not found then return false; end if;
  if v_current is not null then return v_current = p_session_id; end if;
  if v_status <> 'awaiting_payment' then return false; end if;

  update public.nexgigs_shop_orders
  set stripe_checkout_session_id = p_session_id, updated_at = now()
  where id = p_order_id;
  insert into public.nexgigs_shop_order_events (order_id, event, actor)
  values (p_order_id, 'checkout_started', 'system');
  return true;
end $$;

-- Closes an order whose Stripe session could not be created. Orders with a
-- session are left for Stripe's own expiry event.
create function public.nexgigs_shop_order_cancel_unstarted(p_order_id uuid, p_reason text)
returns boolean
language plpgsql set search_path = '' as $$
begin
  update public.nexgigs_shop_orders
  set payment_status = 'cancelled', updated_at = now()
  where id = p_order_id and payment_status = 'awaiting_payment' and stripe_checkout_session_id is null;
  if not found then return false; end if;
  insert into public.nexgigs_shop_order_events (order_id, event, actor, from_status, to_status, detail)
  values (p_order_id, 'cancelled', 'system', 'awaiting_payment', 'cancelled', jsonb_build_object('reason', p_reason));
  return true;
end $$;

-- ── Stripe events ───────────────────────────────────────────────────────

-- p_action is the normalised meaning of the Stripe event:
--   paid            Checkout collected the payment (needs amount + currency)
--   payment_failed  a delayed payment method failed
--   expired         the Checkout Session expired unpaid
--   refund          p_refunded_cents is the charge's cumulative refunded amount
--   dispute         p_dispute_status is open, won or lost
--
-- Returns { outcome, order_id, buyer_id, seller_id, from_status, to_status }.
-- Outcomes 'applied', 'ignored' and 'mismatch' are recorded against the event
-- ID; 'duplicate', 'unknown_order' and 'retry' are not, so Stripe can send
-- the event again later ('retry' means it arrived before the payment).
create function public.nexgigs_shop_order_apply_stripe_event(
  p_event_id text,
  p_event_type text,
  p_action text,
  p_order_id uuid default null,
  p_session_id text default null,
  p_payment_intent_id text default null,
  p_amount_cents integer default null,
  p_currency text default null,
  p_refunded_cents integer default null,
  p_dispute_status text default null
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_order public.nexgigs_shop_orders;
  v_from text;
  v_to text;
  v_outcome text := 'applied';
  v_event text;
  v_detail jsonb := '{}'::jsonb;
begin
  if p_action not in ('paid', 'payment_failed', 'expired', 'refund', 'dispute') then
    raise exception 'Unknown shop payment action: %', p_action;
  end if;
  if exists (select 1 from public.nexgigs_shop_stripe_events where id = p_event_id) then
    return jsonb_build_object('outcome', 'duplicate');
  end if;

  if p_order_id is not null then
    select * into v_order from public.nexgigs_shop_orders where id = p_order_id for update;
  elsif p_payment_intent_id is not null then
    select * into v_order from public.nexgigs_shop_orders
    where stripe_payment_intent_id = p_payment_intent_id for update;
  end if;
  if v_order.id is null then
    return jsonb_build_object('outcome', 'unknown_order');
  end if;
  -- A concurrent delivery of the same event may have finished while we waited.
  if exists (select 1 from public.nexgigs_shop_stripe_events where id = p_event_id) then
    return jsonb_build_object('outcome', 'duplicate');
  end if;

  v_from := v_order.payment_status;
  v_to := v_from;

  if p_action in ('paid', 'payment_failed', 'expired') then
    if v_order.stripe_checkout_session_id is not null
       and v_order.stripe_checkout_session_id is distinct from p_session_id then
      v_outcome := 'mismatch';
      v_event := 'stripe_session_mismatch';
      v_detail := jsonb_build_object('session_id', p_session_id);
    end if;
  elsif v_order.paid_at is null and v_order.needs_review then
    -- The payment itself is under review; keep the event for whoever checks it.
    v_outcome := 'mismatch';
    v_event := 'stripe_event_during_review';
    v_detail := jsonb_build_object('payment_intent_id', p_payment_intent_id,
      'refunded_cents', p_refunded_cents, 'dispute_status', p_dispute_status);
  elsif v_order.paid_at is null then
    -- Refunds and disputes can only follow a recorded payment.
    return jsonb_build_object('outcome', 'retry', 'order_id', v_order.id);
  elsif p_payment_intent_id is distinct from v_order.stripe_payment_intent_id then
    v_outcome := 'mismatch';
    v_event := 'stripe_payment_mismatch';
    v_detail := jsonb_build_object('payment_intent_id', p_payment_intent_id);
  end if;

  if v_outcome = 'applied' then
    case p_action
    when 'paid' then
      if v_order.paid_at is not null then
        v_outcome := 'ignored';
      elsif p_amount_cents is distinct from v_order.total_cents or p_currency is distinct from v_order.currency then
        v_outcome := 'mismatch';
        v_event := 'stripe_amount_mismatch';
        v_detail := jsonb_build_object('amount_cents', p_amount_cents, 'currency', p_currency);
      else
        -- Stripe is authoritative: money collected after a session was
        -- closed on our side still makes the order paid, flagged for review.
        v_to := 'paid';
        v_event := 'paid';
        v_detail := jsonb_build_object('after_close', v_from <> 'awaiting_payment');
        update public.nexgigs_shop_orders
        set payment_status = v_to, paid_at = now(), updated_at = now(),
            stripe_payment_intent_id = p_payment_intent_id,
            stripe_checkout_session_id = coalesce(stripe_checkout_session_id, p_session_id)
        where id = v_order.id;
      end if;
    when 'payment_failed', 'expired' then
      if v_from <> 'awaiting_payment' then
        v_outcome := 'ignored';
      else
        v_to := case p_action when 'expired' then 'expired' else 'failed' end;
        v_event := v_to;
        update public.nexgigs_shop_orders set payment_status = v_to, updated_at = now() where id = v_order.id;
      end if;
    when 'refund' then
      -- Stripe reports the cumulative refund, so an older event never lowers it.
      if p_refunded_cents is null or p_refunded_cents <= v_order.refunded_cents then
        v_outcome := 'ignored';
      else
        v_to := case when least(p_refunded_cents, v_order.total_cents) = v_order.total_cents
                  then 'refunded' else 'partially_refunded' end;
        v_event := v_to;
        v_detail := jsonb_build_object('refunded_cents', least(p_refunded_cents, v_order.total_cents));
        update public.nexgigs_shop_orders
        set payment_status = v_to, refunded_cents = least(p_refunded_cents, total_cents), updated_at = now()
        where id = v_order.id;
      end if;
    when 'dispute' then
      if p_dispute_status not in ('open', 'won', 'lost') then
        raise exception 'Unknown dispute status: %', p_dispute_status;
      end if;
      -- A late "created" event must not reopen a closed dispute.
      if p_dispute_status = v_order.dispute_status
         or (p_dispute_status = 'open' and v_order.dispute_status in ('won', 'lost')) then
        v_outcome := 'ignored';
      else
        v_event := 'dispute_' || p_dispute_status;
        v_detail := jsonb_build_object('from', v_order.dispute_status, 'to', p_dispute_status);
        update public.nexgigs_shop_orders
        set dispute_status = p_dispute_status, updated_at = now()
        where id = v_order.id;
      end if;
    end case;
  end if;

  -- An unmatched payment never completes the order on its own, and the
  -- order stops looking like it is waiting for one.
  if v_outcome = 'mismatch' and not v_order.needs_review then
    update public.nexgigs_shop_orders set needs_review = true, updated_at = now() where id = v_order.id;
  end if;

  insert into public.nexgigs_shop_stripe_events (id, type, order_id, outcome)
  values (p_event_id, p_event_type, v_order.id, v_outcome);
  if v_event is not null then
    insert into public.nexgigs_shop_order_events (order_id, event, actor, from_status, to_status, stripe_event_id, detail)
    values (v_order.id, v_event, 'stripe', v_from, v_to, p_event_id, v_detail);
  end if;

  return jsonb_build_object(
    'outcome', v_outcome, 'order_id', v_order.id, 'buyer_id', v_order.buyer_id,
    'seller_id', v_order.seller_id, 'from_status', v_from, 'to_status', v_to
  );
end $$;

revoke execute on function
  public.nexgigs_shop_order_create(uuid, uuid, uuid, text, integer, jsonb),
  public.nexgigs_shop_order_attach_checkout(uuid, text),
  public.nexgigs_shop_order_cancel_unstarted(uuid, text),
  public.nexgigs_shop_order_apply_stripe_event(text, text, text, uuid, text, text, integer, text, integer, text)
  from public, anon, authenticated;
grant execute on function
  public.nexgigs_shop_order_create(uuid, uuid, uuid, text, integer, jsonb),
  public.nexgigs_shop_order_attach_checkout(uuid, text),
  public.nexgigs_shop_order_cancel_unstarted(uuid, text),
  public.nexgigs_shop_order_apply_stripe_event(text, text, text, uuid, text, text, integer, text, integer, text)
  to service_role;
