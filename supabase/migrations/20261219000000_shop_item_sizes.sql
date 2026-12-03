-- Sizes on a product listing, each with its own stock.
--
-- Asked for on Dec 3 for Warm Rebel's S-XXL hoodies and tees. A product can
-- list up to 12 sizes ("S", "M", "2XL", "One size", "10.5"), each with its
-- own stock, or all untracked for made-to-order work. The buyer picks one, and
-- checkout holds, returns and retakes stock per size, as it does per listing
-- in 20261203000000_shop_fulfillment.sql. All sizes cost the listing's price.
--
-- size_options: null (no sizes) or [{ "label": "M", "stock": 3 }, ...], in the
-- order the buyer sees them. stock is a whole number or null; every size in a
-- listing is tracked or none is. While a listing has sizes, stock_quantity is
-- their total (null when untracked), kept by a trigger, so discovery, the
-- "sold out" checks and stale-hold release keep working unchanged.
-- Order lines record the size bought as text, so an order still says "M"
-- after the seller renames or removes that size.
--
-- Same checkout and stock functions as 20261203000000, with sizes added.
-- Safe to run more than once.

alter table public.nexgigs_shop_items add column if not exists size_options jsonb;
alter table public.nexgigs_shop_order_lines add column if not exists size_label text;

-- PL/pgSQL so each check runs in order: a malformed value is refused, never
-- an error from reading it.
create or replace function public.nexgigs_shop_sizes_valid(p_sizes jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  v_size jsonb;
  v_labels text[] := '{}';
  v_tracked integer := 0;
  v_total integer := 0;
begin
  if p_sizes is null then
    return true;
  end if;
  if jsonb_typeof(p_sizes) <> 'array' or jsonb_array_length(p_sizes) not between 1 and 12 then
    return false;
  end if;
  for v_size in select value from jsonb_array_elements(p_sizes) loop
    if jsonb_typeof(v_size) <> 'object' or jsonb_typeof(v_size -> 'label') is distinct from 'string' then
      return false;
    end if;
    if char_length(v_size ->> 'label') not between 1 and 12 or v_size ->> 'label' <> btrim(v_size ->> 'label')
       or lower(v_size ->> 'label') = any (v_labels) then
      return false;
    end if;
    v_labels := v_labels || lower(v_size ->> 'label');
    case jsonb_typeof(v_size -> 'stock')
      when 'null' then null;
      when 'number' then
        if (v_size ->> 'stock') !~ '^\d{1,6}$' or (v_size ->> 'stock')::integer > 100000 then
          return false;
        end if;
        v_tracked := v_tracked + 1;
        v_total := v_total + (v_size ->> 'stock')::integer;
      else
        return false;
    end case;
  end loop;
  -- The total becomes the listing's stock, which has the same limit.
  return v_tracked in (0, jsonb_array_length(p_sizes)) and v_total <= 100000;
end $$;

-- Stock of one size; null when untracked or when the listing has no such size.
create or replace function public.nexgigs_shop_size_stock(p_sizes jsonb, p_label text)
returns integer language sql immutable set search_path = '' as $$
  select (e ->> 'stock')::integer from jsonb_array_elements(coalesce(p_sizes, '[]'::jsonb)) e
  where e ->> 'label' = p_label and jsonb_typeof(e -> 'stock') = 'number'
$$;

-- The sizes with p_delta added to one tracked size, kept within 0..100000.
-- Unchanged when there is no such size; null stays null.
create or replace function public.nexgigs_shop_size_adjust(p_sizes jsonb, p_label text, p_delta integer)
returns jsonb language sql immutable set search_path = '' as $$
  select case when p_sizes is null then null else (
    select jsonb_agg(case
      when e ->> 'label' = p_label and jsonb_typeof(e -> 'stock') = 'number'
        then jsonb_set(e, '{stock}', to_jsonb(least(100000, greatest(0, (e ->> 'stock')::integer + p_delta))))
      else e end order by ord)
    from jsonb_array_elements(p_sizes) with ordinality as s(e, ord)
  ) end
$$;

alter table public.nexgigs_shop_items drop constraint if exists nexgigs_shop_items_size_options;
alter table public.nexgigs_shop_items drop constraint if exists nexgigs_shop_items_sizes_products_only;
alter table public.nexgigs_shop_items
  add constraint nexgigs_shop_items_size_options check (public.nexgigs_shop_sizes_valid(size_options)),
  add constraint nexgigs_shop_items_sizes_products_only
    check (size_options is null or coalesce(listing_type, '') = 'product');

-- While a listing has sizes, its stock is their total. A malformed list is
-- left for the check constraint to refuse.
create or replace function public.nexgigs_shop_items_size_stock()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.nexgigs_shop_sizes_valid(new.size_options) then
    select case when count(*) filter (where jsonb_typeof(e -> 'stock') = 'number') = count(*)
                then sum((e ->> 'stock')::integer)::integer end
      into new.stock_quantity
    from jsonb_array_elements(new.size_options) e;
  end if;
  return new;
end $$;

drop trigger if exists nexgigs_shop_items_size_stock on public.nexgigs_shop_items;
create trigger nexgigs_shop_items_size_stock
  before insert or update on public.nexgigs_shop_items
  for each row when (new.size_options is not null)
  execute function public.nexgigs_shop_items_size_stock();

revoke execute on function public.nexgigs_shop_items_size_stock() from public, anon, authenticated;

-- ── Seller changes sizes ────────────────────────────────────────────────

-- p_expected is the list the seller's form loaded. Checkouts change size
-- stock while the seller edits, so the save only lands if it is still that
-- list. Runs as the seller, so the listing's update policy applies too.
-- p_sizes null removes sizes and keeps their total as the listing's own stock.
--
-- Returns 'saved'; 'stale' when the listing isn't theirs or changed since the
-- form loaded; or 'held' when a buyer's unpaid checkout holds units of a size
-- the save would rename or remove (or holds units of the listing itself, when
-- sizes are being added): those units could never be given back, so the
-- seller is asked to wait until the checkout ends, at most about an hour.
-- Whether an unpaid checkout holds units of p_item_id that p_sizes has no
-- size for. Security definer because a seller can't read unpaid orders; it
-- answers only for the caller's own listing.
create or replace function public.nexgigs_shop_item_has_stranded_holds(p_item_id uuid, p_sizes jsonb)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.nexgigs_shop_order_lines l
    join public.nexgigs_shop_orders o on o.id = l.order_id
    join public.nexgigs_shop_items i on i.id = l.item_id
    where l.item_id = p_item_id and i.seller_id = (select auth.uid())
      and l.stock_taken > 0 and o.payment_status = 'awaiting_payment'
      and (l.size_label is null or not exists (
        select 1 from jsonb_array_elements(p_sizes) e where e ->> 'label' = l.size_label))
  )
$$;

revoke execute on function public.nexgigs_shop_item_has_stranded_holds(uuid, jsonb) from public, anon;
grant execute on function public.nexgigs_shop_item_has_stranded_holds(uuid, jsonb) to authenticated, service_role;

drop function if exists public.nexgigs_shop_item_set_sizes(uuid, jsonb, jsonb);
create function public.nexgigs_shop_item_set_sizes(p_item_id uuid, p_expected jsonb, p_sizes jsonb)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  v_current jsonb;
begin
  -- Locked like a checkout locks it, so no hold starts while this decides.
  select size_options into v_current from public.nexgigs_shop_items
  where id = p_item_id and seller_id = (select auth.uid()) and listing_type = 'product'
  for update;
  if not found or v_current is distinct from p_expected then
    return 'stale';
  end if;

  if p_sizes is not null and public.nexgigs_shop_item_has_stranded_holds(p_item_id, p_sizes) then
    return 'held';
  end if;

  update public.nexgigs_shop_items set size_options = p_sizes where id = p_item_id;
  return 'saved';
end $$;

revoke execute on function public.nexgigs_shop_item_set_sizes(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.nexgigs_shop_item_set_sizes(uuid, jsonb, jsonb) to authenticated, service_role;

-- ── Stock follows payment status, per size ──────────────────────────────

create or replace function public.nexgigs_shop_orders_stock()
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
      select id, item_id, stock_taken, size_label from public.nexgigs_shop_order_lines
      where order_id = new.id and stock_taken > 0 for update
    loop
      -- Back to the size it came from while the listing has sizes (none if
      -- the seller has since removed that size). Skipped if the seller has
      -- since stopped tracking stock.
      update public.nexgigs_shop_items
      set size_options = public.nexgigs_shop_size_adjust(size_options, v_line.size_label, v_line.stock_taken),
          stock_quantity = case when size_options is null
            then least(100000, stock_quantity + v_line.stock_taken) else stock_quantity end
      where id = v_line.item_id and stock_quantity is not null;
      update public.nexgigs_shop_order_lines set stock_taken = 0 where id = v_line.id;
    end loop;

  elsif old.payment_status in ('failed', 'expired', 'cancelled') and new.payment_status = 'paid' then
    -- Paid after the order closed and its stock went back: take it again,
    -- or flag the order when someone else bought those units meanwhile.
    for v_line in
      -- Units left of the size bought, or of the listing when it has no sizes.
      select l.id, l.item_id, l.quantity, l.size_label, i.size_options is not null as sized,
             case when i.size_options is null then i.stock_quantity
               else coalesce(public.nexgigs_shop_size_stock(i.size_options, l.size_label), 0) end as stock_quantity
      from public.nexgigs_shop_order_lines l
      join public.nexgigs_shop_items i on i.id = l.item_id
      where l.order_id = new.id and l.stock_tracked and l.stock_taken = 0 and i.stock_quantity is not null
      for update of l, i
    loop
      if v_line.stock_quantity >= v_line.quantity then
        if v_line.sized then
          update public.nexgigs_shop_items
          set size_options = public.nexgigs_shop_size_adjust(size_options, v_line.size_label, -v_line.quantity)
          where id = v_line.item_id;
        else
          update public.nexgigs_shop_items set stock_quantity = stock_quantity - v_line.quantity where id = v_line.item_id;
        end if;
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

-- ── Create, with sizes ──────────────────────────────────────────────────

-- p_lines: [{ item_id, title, listing_type, tier, unit_price_cents, quantity, size }]
-- size: one of the listing's sizes, required when it has sizes, refused otherwise.
-- p_address: { recipient_name, line1, line2, city, state, postal_code } for
-- local_delivery and shipping; ignored otherwise.
--
-- Returns { error } without creating anything when the purchase isn't
-- possible: listing_unavailable, method_unavailable, invalid_quantity,
-- out_of_stock, size_required, size_unavailable, address_required, invalid_address, pickup_spot_missing,
-- delivery_area_unknown, outside_delivery_area. Otherwise the order, as in
-- 1C-1, plus subtotal, shipping and delivery cents.
--
-- A new checkout for an item cancels the buyer's earlier unpaid checkouts
-- for it, so going back and changing the quantity doesn't hold stock twice.
-- superseded_session_ids lists their Stripe sessions for the caller to
-- expire (it comes back with errors too, since those orders are closed).
create or replace function public.nexgigs_shop_order_create(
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
  v_size text;
  v_available integer;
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
  v_size := nullif(v_line ->> 'size', '');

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
         i.delivery_radius_miles, i.delivery_fee_cents, i.shipping_enabled, i.shipping_fee_cents, i.stock_quantity,
         i.size_options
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
      if v_item.size_options is not null and v_size is null then
        return jsonb_build_object('error', 'size_required');
      end if;
      -- Matched exactly: the buyer picked from the labels the listing showed.
      if v_size is not null and not exists (
        select 1 from jsonb_array_elements(coalesce(v_item.size_options, '[]'::jsonb)) e where e ->> 'label' = v_size
      ) then
        return jsonb_build_object('error', 'size_unavailable');
      end if;
    else
      if v_size is not null then
        return jsonb_build_object('error', 'size_unavailable');
      end if;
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
      -- Counted per size when the listing has sizes.
      select case when v_size is null then i.stock_quantity
               else coalesce(public.nexgigs_shop_size_stock(i.size_options, v_size), 0) end
        into v_available from public.nexgigs_shop_items i where i.id = v_item.id;
      if v_available < v_qty then
        perform public.nexgigs_shop_release_stale_holds(v_item.id);
        select case when v_size is null then i.stock_quantity
                 else coalesce(public.nexgigs_shop_size_stock(i.size_options, v_size), 0) end
          into v_available from public.nexgigs_shop_items i where i.id = v_item.id;
      end if;
      if v_available < v_qty then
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
        stock_taken, stock_tracked, size_label
      ) values (
        v_order.id, v_item.id, v_line ->> 'title', v_item.listing_type, nullif(v_line ->> 'tier', ''),
        (v_line ->> 'unit_price_cents')::integer, v_qty, (v_line ->> 'unit_price_cents')::integer * v_qty,
        case when v_item.stock_quantity is null then 0 else v_qty end, v_item.stock_quantity is not null, v_size
      );
      if v_item.stock_quantity is not null and v_size is not null then
        -- The size stock trigger recounts the listing's total.
        update public.nexgigs_shop_items
        set size_options = public.nexgigs_shop_size_adjust(size_options, v_size, -v_qty) where id = v_item.id;
      elsif v_item.stock_quantity is not null then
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
        select coalesce(jsonb_agg(jsonb_build_object('item_id', item_id, 'tier', tier, 'quantity', quantity, 'size', size_label)), '[]'::jsonb)
        from public.nexgigs_shop_order_lines where order_id = v_order.id
      ) = (
        select coalesce(jsonb_agg(jsonb_build_object(
          'item_id', (l ->> 'item_id')::uuid, 'tier', nullif(l ->> 'tier', ''), 'quantity', (l ->> 'quantity')::integer,
          'size', nullif(l ->> 'size', '')
        )), '[]'::jsonb)
        from jsonb_array_elements(p_lines) l
      )
      and (
        select to_jsonb(a) - 'order_id' - 'created_at'
        from public.nexgigs_shop_order_addresses a where a.order_id = v_order.id
      ) is not distinct from v_address,
    'lines', (
      select jsonb_agg(jsonb_build_object(
        'title', title, 'tier', tier, 'unit_price_cents', unit_price_cents, 'quantity', quantity, 'size', size_label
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
