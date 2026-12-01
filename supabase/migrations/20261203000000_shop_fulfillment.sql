-- Phase 1C-2: pickup, local delivery and shipping for products, with stock.
--
-- Each product listing turns pickup, local delivery and shipping on or off on
-- its own. Checkout checks the chosen method, the buyer's address and stock
-- here, in one locked transaction, before any payment is taken:
--   pickup          at the seller's private pickup spot, shown to the buyer
--                   only once the order is paid
--   local delivery  seller-managed, within the listing's radius of the
--                   seller's public city centre, checked against the
--                   centre of the buyer's ZIP code (or city when the ZIP
--                   isn't loaded). Centre to centre, not door to door, so
--                   an address near the edge can be a little over or under.
--   shipping        seller-managed, flat rate, US addresses only
-- Stock is held when checkout starts and returned if the payment fails, the
-- checkout expires or the order is cancelled. Refunds never restock: the
-- seller may not get the item back.

do $$
declare
  missing text;
begin
  select string_agg(need.tbl || '.' || need.col, ', ') into missing
  from (values
    ('nexgigs_profiles', 'city'),
    ('nexgigs_profiles', 'state'),
    ('nexgigs_shop_items', 'listing_type'),
    ('nexgigs_shop_items', 'is_active'),
    ('nexgigs_shop_items', 'shipping_type'),
    ('nexgigs_shop_items', 'shipping_price'),
    ('nexgigs_shop_items', 'meetup_enabled'),
    ('nexgigs_shop_orders', 'id'),
    ('nexgigs_city_centres', 'place_key')
  ) as need(tbl, col)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = need.tbl and c.column_name = need.col
  );
  if missing is not null then
    raise exception 'Shop fulfillment needs these columns: %', missing;
  end if;
end $$;

-- 50 states and DC: where shipping and delivery addresses may be.
create function public.nexgigs_is_us_state(p_state text)
returns boolean language sql immutable parallel safe set search_path = '' as $$
  select coalesce(p_state = any (array[
    'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA',
    'ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR',
    'PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'
  ]), false)
$$;

-- ── Listing settings ────────────────────────────────────────────────────

alter table public.nexgigs_shop_items
  add column pickup_enabled boolean not null default false,
  add column local_delivery_enabled boolean not null default false,
  -- Miles from the seller's public city centre.
  add column delivery_radius_miles integer,
  add column delivery_fee_cents integer not null default 0,
  add column shipping_enabled boolean not null default false,
  add column shipping_fee_cents integer not null default 0,
  -- Units available to buy now (held units already taken off). Null means
  -- stock isn't tracked, such as made-to-order work.
  add column stock_quantity integer;

-- Existing products keep what their wizard choice meant: "Local Pickup",
-- "Meetup" and "Ship or Meetup" allow pickup; "Shipping" and "Ship or
-- Meetup" allow shipping at the listed price.
update public.nexgigs_shop_items
set pickup_enabled = coalesce(shipping_type, 'none') <> 'shipping' or coalesce(meetup_enabled, false),
    shipping_enabled = coalesce(shipping_type, 'none') in ('shipping', 'both'),
    shipping_fee_cents = least(50000, greatest(0, round(coalesce(shipping_price, 0) * 100)))::integer
where listing_type = 'product';

alter table public.nexgigs_shop_items
  add constraint nexgigs_shop_items_delivery_radius
    check (delivery_radius_miles is null or delivery_radius_miles between 1 and 50),
  add constraint nexgigs_shop_items_delivery_needs_radius
    check (not local_delivery_enabled or delivery_radius_miles is not null),
  add constraint nexgigs_shop_items_delivery_fee check (delivery_fee_cents between 0 and 50000),
  add constraint nexgigs_shop_items_shipping_fee check (shipping_fee_cents between 0 and 50000),
  add constraint nexgigs_shop_items_stock check (stock_quantity is null or stock_quantity between 0 and 100000),
  add constraint nexgigs_shop_items_fulfillment_products_only check (
    coalesce(listing_type, '') = 'product'
    or not (pickup_enabled or local_delivery_enabled or shipping_enabled)
  ),
  add constraint nexgigs_shop_items_product_has_method check (
    coalesce(listing_type, '') <> 'product'
    or pickup_enabled or local_delivery_enabled or shipping_enabled
  );

-- Discovery, the listing page and older code read shipping_type,
-- meetup_enabled and shipping_price. Keep them in step with the new
-- settings. Writes that only set the old columns (none, after this
-- release) still update the new ones.
create function public.nexgigs_shop_items_sync_fulfillment()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_new_settings boolean;
begin
  if coalesce(new.listing_type, '') <> 'product' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_new_settings := new.pickup_enabled or new.local_delivery_enabled or new.shipping_enabled;
  else
    v_new_settings := (new.pickup_enabled, new.local_delivery_enabled, new.shipping_enabled, new.shipping_fee_cents)
      is distinct from (old.pickup_enabled, old.local_delivery_enabled, old.shipping_enabled, old.shipping_fee_cents);
    if not v_new_settings
       and (new.shipping_type, new.meetup_enabled, new.shipping_price)
           is not distinct from (old.shipping_type, old.meetup_enabled, old.shipping_price) then
      return new;
    end if;
  end if;

  if v_new_settings then
    -- Discovery reads "none" and "both" as local. Local delivery counts as
    -- local too, so a delivery-and-shipping listing stays in the local filter.
    new.shipping_type := case
      when new.shipping_enabled and (new.pickup_enabled or new.local_delivery_enabled) then 'both'
      when new.shipping_enabled then 'shipping'
      else 'none' end;
    new.meetup_enabled := new.pickup_enabled;
    new.shipping_price := new.shipping_fee_cents / 100.0;
  else
    new.pickup_enabled := coalesce(new.shipping_type, 'none') <> 'shipping' or coalesce(new.meetup_enabled, false);
    new.shipping_enabled := coalesce(new.shipping_type, 'none') in ('shipping', 'both');
    new.shipping_fee_cents := least(50000, greatest(0, round(coalesce(new.shipping_price, 0) * 100)))::integer;
  end if;
  return new;
end $$;

create trigger nexgigs_shop_items_sync_fulfillment
  before insert or update on public.nexgigs_shop_items
  for each row execute function public.nexgigs_shop_items_sync_fulfillment();

-- ── Private pickup spots ────────────────────────────────────────────────

-- One per seller, used by all their pickup listings. Only the seller can
-- read or change it; a buyer sees it through nexgigs_shop_order_pickup_spot
-- once their order is paid.
create table public.nexgigs_seller_pickup_spots (
  seller_id uuid primary key references public.nexgigs_profiles(id) on delete cascade,
  line1 text not null check (char_length(btrim(line1)) between 1 and 200),
  line2 text check (line2 is null or char_length(line2) <= 200),
  city text not null check (char_length(btrim(city)) between 1 and 100),
  state text not null check (public.nexgigs_is_us_state(state)),
  postal_code text not null check (postal_code ~ '^\d{5}(-\d{4})?$'),
  instructions text check (instructions is null or char_length(instructions) <= 500),
  updated_at timestamptz not null default now()
);

alter table public.nexgigs_seller_pickup_spots enable row level security;
revoke all on public.nexgigs_seller_pickup_spots from anon, authenticated;
grant select, insert, update, delete on public.nexgigs_seller_pickup_spots to authenticated;

create policy nexgigs_seller_pickup_spots_own on public.nexgigs_seller_pickup_spots
  for all to authenticated
  using (seller_id = (select auth.uid()))
  with check (seller_id = (select auth.uid()));

-- Whether a seller has saved a pickup spot, so listings only offer pickup
-- when it can be bought. Says nothing about where the spot is.
create function public.nexgigs_seller_has_pickup_spot(p_seller_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.nexgigs_seller_pickup_spots where seller_id = p_seller_id)
$$;

revoke execute on function public.nexgigs_seller_has_pickup_spot(uuid) from public;
grant execute on function public.nexgigs_seller_has_pickup_spot(uuid) to anon, authenticated, service_role;

-- ── Private order addresses ─────────────────────────────────────────────

-- Where a delivery or shipment goes. Readable by the order's buyer, and by
-- its seller only while the order is paid and not under review.
create table public.nexgigs_shop_order_addresses (
  order_id uuid primary key references public.nexgigs_shop_orders(id) on delete restrict,
  recipient_name text not null check (char_length(btrim(recipient_name)) between 1 and 100),
  line1 text not null check (char_length(btrim(line1)) between 1 and 200),
  line2 text check (line2 is null or char_length(line2) <= 200),
  city text not null check (char_length(btrim(city)) between 1 and 100),
  state text not null check (public.nexgigs_is_us_state(state)),
  postal_code text not null check (postal_code ~ '^\d{5}(-\d{4})?$'),
  created_at timestamptz not null default now()
);

alter table public.nexgigs_shop_order_addresses enable row level security;
revoke all on public.nexgigs_shop_order_addresses from anon, authenticated;
grant select on public.nexgigs_shop_order_addresses to authenticated;

create policy nexgigs_shop_order_addresses_parties_read on public.nexgigs_shop_order_addresses
  for select to authenticated
  using (exists (
    select 1 from public.nexgigs_shop_orders o
    where o.id = order_id
      and (
        o.buyer_id = (select auth.uid())
        or (o.seller_id = (select auth.uid())
            and o.payment_status in ('paid', 'partially_refunded')
            and not o.needs_review)
      )
  ));

-- Units this line took from the listing's stock; returned if the order
-- closes unpaid.
-- stock_tracked records whether the item tracked stock at checkout, so a
-- late payment only takes stock for lines that held it in the first place.
alter table public.nexgigs_shop_order_lines
  add column stock_taken integer not null default 0 check (stock_taken >= 0),
  add column stock_tracked boolean not null default false;

-- ── Stock follows payment status ────────────────────────────────────────

create function public.nexgigs_shop_orders_stock()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_line record;
  v_short boolean := false;
begin
  if new.payment_status is not distinct from old.payment_status then
    return new;
  end if;

  if old.payment_status = 'awaiting_payment' and new.payment_status in ('failed', 'expired', 'cancelled') then
    for v_line in
      select id, item_id, stock_taken from public.nexgigs_shop_order_lines
      where order_id = new.id and stock_taken > 0 for update
    loop
      -- Skipped if the seller has since stopped tracking stock.
      update public.nexgigs_shop_items
      set stock_quantity = least(100000, stock_quantity + v_line.stock_taken)
      where id = v_line.item_id and stock_quantity is not null;
      update public.nexgigs_shop_order_lines set stock_taken = 0 where id = v_line.id;
    end loop;

  elsif old.payment_status in ('failed', 'expired', 'cancelled') and new.payment_status = 'paid' then
    -- Paid after the order closed and its stock went back: take it again,
    -- or flag the order when someone else bought those units meanwhile.
    for v_line in
      select l.id, l.item_id, l.quantity, i.stock_quantity
      from public.nexgigs_shop_order_lines l
      join public.nexgigs_shop_items i on i.id = l.item_id
      where l.order_id = new.id and l.stock_tracked and l.stock_taken = 0 and i.stock_quantity is not null
      for update of l, i
    loop
      if v_line.stock_quantity >= v_line.quantity then
        update public.nexgigs_shop_items set stock_quantity = stock_quantity - v_line.quantity where id = v_line.item_id;
        update public.nexgigs_shop_order_lines set stock_taken = v_line.quantity where id = v_line.id;
      else
        v_short := true;
      end if;
    end loop;
    if v_short then
      new.needs_review := true;
      insert into public.nexgigs_shop_order_events (order_id, event, actor, detail)
      values (new.id, 'stock_short', 'system', jsonb_build_object('reason', 'paid_after_close'));
    end if;
  end if;
  return new;
end $$;

create trigger nexgigs_shop_orders_stock
  before update of payment_status on public.nexgigs_shop_orders
  for each row execute function public.nexgigs_shop_orders_stock();

revoke execute on function public.nexgigs_shop_items_sync_fulfillment(), public.nexgigs_shop_orders_stock()
  from public, anon, authenticated;

-- ── Abandoned holds ─────────────────────────────────────────────────────

-- Checkouts abandoned without a Stripe expiry event (none was ever recorded)
-- give their units back once well past their expiry, when Stripe can no
-- longer take the payment. Called by checkout, and by the listing page
-- before it shows low stock, so a stale hold never leaves an item looking
-- sold out. Skip locked: an order a Stripe event is updating right now is
-- left alone rather than waited on. Returns the item's stock afterwards
-- (null when untracked); reveals nothing the listing doesn't already show.
create function public.nexgigs_shop_release_stale_holds(p_item_id uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_stock integer;
begin
  with stale as (
    update public.nexgigs_shop_orders o
    set payment_status = 'expired', updated_at = now()
    where o.id in (
      select o2.id from public.nexgigs_shop_orders o2
      where o2.payment_status = 'awaiting_payment'
        and o2.checkout_expires_at < now() - interval '10 minutes'
        and exists (select 1 from public.nexgigs_shop_order_lines l
                    where l.order_id = o2.id and l.item_id = p_item_id and l.stock_taken > 0)
      for update skip locked
    )
    returning o.id
  )
  insert into public.nexgigs_shop_order_events (order_id, event, actor, from_status, to_status, detail)
  select id, 'expired', 'system', 'awaiting_payment', 'expired', '{"reason": "stale_hold"}'::jsonb from stale;

  select stock_quantity into v_stock from public.nexgigs_shop_items where id = p_item_id;
  return v_stock;
end $$;

revoke execute on function public.nexgigs_shop_release_stale_holds(uuid) from public;
grant execute on function public.nexgigs_shop_release_stale_holds(uuid) to anon, authenticated, service_role;

-- ── Create, with fulfillment ────────────────────────────────────────────

drop function public.nexgigs_shop_order_create(uuid, uuid, uuid, text, integer, jsonb);

-- p_lines: [{ item_id, title, listing_type, tier, unit_price_cents, quantity }]
-- p_address: { recipient_name, line1, line2, city, state, postal_code } for
-- local_delivery and shipping; ignored otherwise.
--
-- Returns { error } without creating anything when the purchase isn't
-- possible: listing_unavailable, method_unavailable, invalid_quantity,
-- out_of_stock, address_required, invalid_address, pickup_spot_missing,
-- delivery_area_unknown, outside_delivery_area. Otherwise the order, as in
-- 1C-1, plus subtotal, shipping and delivery cents.
--
-- A new checkout for an item cancels the buyer's earlier unpaid checkouts
-- for it, so going back and changing the quantity doesn't hold stock twice.
-- superseded_session_ids lists their Stripe sessions for the caller to
-- expire (it comes back with errors too, since those orders are closed).
create function public.nexgigs_shop_order_create(
  p_buyer_id uuid,
  p_seller_id uuid,
  p_idempotency_key uuid,
  p_fulfillment_method text,
  p_fee_bps integer,
  p_lines jsonb,
  p_address jsonb default null
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_order public.nexgigs_shop_orders;
  v_line jsonb;
  v_item record;
  v_qty integer;
  v_address jsonb;
  v_needs_address boolean := p_fulfillment_method in ('local_delivery', 'shipping');
  v_seller_centre record;
  v_buyer_centre record;
  v_shipping integer := 0;
  v_delivery integer := 0;
  v_subtotal bigint;
  v_total bigint;
  v_created boolean := true;
  v_superseded jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) <> 1 then
    raise exception 'A shop order has exactly one line for now';
  end if;
  v_line := p_lines -> 0;
  v_qty := (v_line ->> 'quantity')::integer;

  if v_needs_address and jsonb_typeof(p_address) = 'object' then
    v_address := jsonb_build_object(
      'recipient_name', btrim(coalesce(p_address ->> 'recipient_name', '')),
      'line1', btrim(coalesce(p_address ->> 'line1', '')),
      'line2', nullif(btrim(coalesce(p_address ->> 'line2', '')), ''),
      'city', btrim(coalesce(p_address ->> 'city', '')),
      'state', upper(btrim(coalesce(p_address ->> 'state', ''))),
      'postal_code', btrim(coalesce(p_address ->> 'postal_code', ''))
    );
  end if;

  -- Locked first, so concurrent checkouts for the last units queue up here
  -- and a same-key retry that waited sees the order its twin just made.
  select i.id, i.seller_id, i.is_active, i.listing_type, i.pickup_enabled, i.local_delivery_enabled,
         i.delivery_radius_miles, i.delivery_fee_cents, i.shipping_enabled, i.shipping_fee_cents, i.stock_quantity
    into v_item
  from public.nexgigs_shop_items i where i.id = (v_line ->> 'item_id')::uuid for update;

  select * into v_order from public.nexgigs_shop_orders
  where buyer_id = p_buyer_id and idempotency_key = p_idempotency_key;

  if not found then
    if v_item.id is null or not coalesce(v_item.is_active, false) or v_item.seller_id is distinct from p_seller_id
       or v_item.listing_type is null or v_item.listing_type is distinct from v_line ->> 'listing_type' then
      return jsonb_build_object('error', 'listing_unavailable');
    end if;

    if v_item.listing_type = 'product' then
      -- Parenthesised: PL/pgSQL ends an IF condition at the first bare THEN.
      if not (case p_fulfillment_method
               when 'pickup' then v_item.pickup_enabled
               when 'local_delivery' then v_item.local_delivery_enabled
               when 'shipping' then v_item.shipping_enabled
               else false end) then
        return jsonb_build_object('error', 'method_unavailable');
      end if;
      if v_qty is null or v_qty not between 1 and 10 then
        return jsonb_build_object('error', 'invalid_quantity');
      end if;
    else
      if p_fulfillment_method is distinct from (case v_item.listing_type
           when 'digital' then 'digital' when 'service' then 'service' when 'experience' then 'service' end) then
        return jsonb_build_object('error', 'method_unavailable');
      end if;
      if v_qty is distinct from 1 then
        return jsonb_build_object('error', 'invalid_quantity');
      end if;
    end if;

    if v_needs_address then
      if v_address is null then
        return jsonb_build_object('error', 'address_required');
      end if;
      if char_length(v_address ->> 'recipient_name') not between 1 and 100
         or char_length(v_address ->> 'line1') not between 1 and 200
         or coalesce(char_length(v_address ->> 'line2'), 0) > 200
         or char_length(v_address ->> 'city') not between 1 and 100
         or not public.nexgigs_is_us_state(v_address ->> 'state')
         or (v_address ->> 'postal_code') !~ '^\d{5}(-\d{4})?$' then
        return jsonb_build_object('error', 'invalid_address');
      end if;
    end if;

    if p_fulfillment_method = 'pickup'
       and not exists (select 1 from public.nexgigs_seller_pickup_spots where seller_id = p_seller_id) then
      return jsonb_build_object('error', 'pickup_spot_missing');
    end if;

    if p_fulfillment_method = 'local_delivery' then
      select c.latitude, c.longitude into v_seller_centre
      from public.nexgigs_profiles p
      join public.nexgigs_city_centres c
        on c.kind = 'place' and c.place_key = public.nexgigs_place_key(p.city, p.state)
      where p.id = p_seller_id;
      select c.latitude, c.longitude into v_buyer_centre
      from public.nexgigs_city_centres c
      where (c.kind = 'zip' and c.place_key = left(v_address ->> 'postal_code', 5))
         or (c.kind = 'place' and c.place_key = public.nexgigs_place_key(v_address ->> 'city', v_address ->> 'state'))
      order by (c.kind = 'zip') desc
      limit 1;
      if v_seller_centre.latitude is null or v_buyer_centre.latitude is null then
        return jsonb_build_object('error', 'delivery_area_unknown');
      end if;
      if public.nexgigs_miles(v_seller_centre.latitude, v_seller_centre.longitude,
                              v_buyer_centre.latitude, v_buyer_centre.longitude) > v_item.delivery_radius_miles then
        return jsonb_build_object('error', 'outside_delivery_area');
      end if;
      v_delivery := v_item.delivery_fee_cents;
    elsif p_fulfillment_method = 'shipping' then
      v_shipping := v_item.shipping_fee_cents;
    end if;

    -- Skip locked: an order a Stripe event is updating right now is left
    -- alone rather than waited on (and never deadlocked against).
    with superseded as (
      update public.nexgigs_shop_orders o
      set payment_status = 'cancelled', updated_at = now()
      where o.id in (
        select o2.id from public.nexgigs_shop_orders o2
        where o2.buyer_id = p_buyer_id and o2.payment_status = 'awaiting_payment'
          and exists (select 1 from public.nexgigs_shop_order_lines l where l.order_id = o2.id and l.item_id = v_item.id)
        for update skip locked
      )
      returning o.id, o.stripe_checkout_session_id
    ), logged as (
      insert into public.nexgigs_shop_order_events (order_id, event, actor, from_status, to_status, detail)
      select id, 'cancelled', 'system', 'awaiting_payment', 'cancelled', '{"reason": "superseded"}'::jsonb from superseded
    )
    select coalesce(jsonb_agg(stripe_checkout_session_id) filter (where stripe_checkout_session_id is not null), '[]'::jsonb)
      into v_superseded from superseded;

    if v_item.stock_quantity is not null then
      -- The stock trigger may just have returned superseded units.
      select stock_quantity into v_item.stock_quantity from public.nexgigs_shop_items where id = v_item.id;
      if v_item.stock_quantity < v_qty then
        v_item.stock_quantity := public.nexgigs_shop_release_stale_holds(v_item.id);
      end if;
      if v_item.stock_quantity < v_qty then
        return jsonb_build_object('error', 'out_of_stock', 'superseded_session_ids', v_superseded);
      end if;
    end if;

    v_subtotal := (v_line ->> 'unit_price_cents')::bigint * v_qty;
    v_total := v_subtotal + v_shipping + v_delivery;

    begin
      insert into public.nexgigs_shop_orders (
        buyer_id, seller_id, idempotency_key, fulfillment_method,
        subtotal_cents, shipping_cents, delivery_cents, total_cents, fee_bps, platform_fee_cents
      ) values (
        p_buyer_id, p_seller_id, p_idempotency_key, p_fulfillment_method,
        v_subtotal, v_shipping, v_delivery, v_total, p_fee_bps,
        -- The fee is on the item price, not on the seller's delivery or
        -- shipping charge.
        ((v_subtotal * p_fee_bps + 5000) / 10000)
      ) returning * into v_order;
    exception when unique_violation then
      -- A concurrent request with the same key won the race.
      select * into strict v_order from public.nexgigs_shop_orders
      where buyer_id = p_buyer_id and idempotency_key = p_idempotency_key;
      v_created := false;
    end;

    if v_created then
      insert into public.nexgigs_shop_order_lines (
        order_id, item_id, title, listing_type, tier, unit_price_cents, quantity, line_total_cents,
        stock_taken, stock_tracked
      ) values (
        v_order.id, v_item.id, v_line ->> 'title', v_item.listing_type, nullif(v_line ->> 'tier', ''),
        (v_line ->> 'unit_price_cents')::integer, v_qty, (v_line ->> 'unit_price_cents')::integer * v_qty,
        case when v_item.stock_quantity is null then 0 else v_qty end, v_item.stock_quantity is not null
      );
      if v_item.stock_quantity is not null then
        update public.nexgigs_shop_items set stock_quantity = stock_quantity - v_qty where id = v_item.id;
      end if;
      if v_needs_address then
        insert into public.nexgigs_shop_order_addresses (order_id, recipient_name, line1, line2, city, state, postal_code)
        values (v_order.id, v_address ->> 'recipient_name', v_address ->> 'line1', v_address ->> 'line2',
                v_address ->> 'city', v_address ->> 'state', v_address ->> 'postal_code');
      end if;
      insert into public.nexgigs_shop_order_events (order_id, event, actor, to_status, detail)
      values (v_order.id, 'created', 'buyer', v_order.payment_status,
              jsonb_build_object('fulfillment_method', p_fulfillment_method));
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
    'fulfillment_method', v_order.fulfillment_method,
    'subtotal_cents', v_order.subtotal_cents,
    'shipping_cents', v_order.shipping_cents,
    'delivery_cents', v_order.delivery_cents,
    'total_cents', v_order.total_cents,
    'platform_fee_cents', v_order.platform_fee_cents,
    'superseded_session_ids', v_superseded,
    -- A reused key must describe the same purchase, delivered the same way.
    'matches', v_order.seller_id = p_seller_id
      and v_order.fulfillment_method = p_fulfillment_method
      and (
        select coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'tier', tier, 'quantity', quantity)), '[]'::jsonb)
        from public.nexgigs_shop_order_lines where order_id = v_order.id
      ) = (
        select coalesce(jsonb_agg(jsonb_build_object(
          'item_id', (l ->> 'item_id')::uuid, 'tier', nullif(l ->> 'tier', ''), 'quantity', (l ->> 'quantity')::integer
        )), '[]'::jsonb)
        from jsonb_array_elements(p_lines) l
      )
      and (
        select to_jsonb(a) - 'order_id' - 'created_at'
        from public.nexgigs_shop_order_addresses a where a.order_id = v_order.id
      ) is not distinct from v_address,
    'lines', (
      select jsonb_agg(jsonb_build_object(
        'title', title, 'tier', tier, 'unit_price_cents', unit_price_cents, 'quantity', quantity
      ) order by id)
      from public.nexgigs_shop_order_lines where order_id = v_order.id
    ),
    'address', (
      select to_jsonb(a) - 'order_id' - 'created_at'
      from public.nexgigs_shop_order_addresses a where a.order_id = v_order.id
    )
  );
end $$;

revoke execute on function public.nexgigs_shop_order_create(uuid, uuid, uuid, text, integer, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.nexgigs_shop_order_create(uuid, uuid, uuid, text, integer, jsonb, jsonb)
  to service_role;

-- ── Pickup spot for a paid order ────────────────────────────────────────

-- The seller's pickup spot, for the buyer of a paid pickup order (not once
-- fully refunded, cancelled, under review or lost to a dispute), or for the
-- seller themself. Null otherwise.
create function public.nexgigs_shop_order_pickup_spot(p_order_id uuid)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(s) - 'seller_id' - 'updated_at'
  from public.nexgigs_shop_orders o
  join public.nexgigs_seller_pickup_spots s on s.seller_id = o.seller_id
  where o.id = p_order_id
    and o.fulfillment_method = 'pickup'
    and (
      o.seller_id = (select auth.uid())
      or (o.buyer_id = (select auth.uid())
          and o.payment_status in ('paid', 'partially_refunded')
          and o.fulfillment_status <> 'cancelled'
          and not o.needs_review
          and o.dispute_status <> 'lost')
    )
$$;

revoke execute on function public.nexgigs_shop_order_pickup_spot(uuid) from public, anon;
grant execute on function public.nexgigs_shop_order_pickup_spot(uuid) to authenticated;
revoke execute on function public.nexgigs_is_us_state(text) from public;
grant execute on function public.nexgigs_is_us_state(text) to anon, authenticated, service_role;
