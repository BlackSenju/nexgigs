-- NexGigs 2.0 Phase 1B: local shop search in the database.
--
-- Before this, /shop fetched the newest 100 listings and dropped far ones in
-- the app, so an older nearby listing could be missed. This moves the
-- distance filter into SQL, ahead of the limit.
--
-- Privacy: distance is measured between public place centres only (the
-- seller's city from their profile, the buyer's city/ZIP or rounded browser
-- location). No person's coordinates are read or stored here.
--
-- Rows in nexgigs_city_centres come from the US Census Gazetteer (public
-- domain), loaded with scripts/load-city-centres.mjs using the service role.
-- Clients can read them but never write them, so a seller can't move their
-- city closer to buyers.

-- The listing and profile tables were created in the dashboard, not in a
-- migration, and plpgsql only checks column names when a function runs. Fail
-- here instead of shipping a search that errors on every call.
do $$
declare
  v_missing text;
begin
  select string_agg(format('%s.%s', r.tbl, r.col), ', ') into v_missing
  from (values
    ('nexgigs_shop_items', 'id'), ('nexgigs_shop_items', 'seller_id'), ('nexgigs_shop_items', 'title'),
    ('nexgigs_shop_items', 'description'), ('nexgigs_shop_items', 'price'), ('nexgigs_shop_items', 'image_url'),
    ('nexgigs_shop_items', 'listing_type'), ('nexgigs_shop_items', 'category'), ('nexgigs_shop_items', 'total_sold'),
    ('nexgigs_shop_items', 'created_at'), ('nexgigs_shop_items', 'shipping_type'), ('nexgigs_shop_items', 'shipping_price'),
    ('nexgigs_shop_items', 'meetup_enabled'), ('nexgigs_shop_items', 'session_format'), ('nexgigs_shop_items', 'is_active'),
    ('nexgigs_profiles', 'id'), ('nexgigs_profiles', 'first_name'), ('nexgigs_profiles', 'last_initial'),
    ('nexgigs_profiles', 'city'), ('nexgigs_profiles', 'state')
  ) as r(tbl, col)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = r.tbl and c.column_name = r.col
  );
  if v_missing is not null then
    raise exception 'Shop city search needs these columns: %', v_missing;
  end if;
end;
$$;

create table if not exists public.nexgigs_city_centres (
  -- "oak creek, wi" for places, "53154" for ZIP codes.
  place_key text primary key check (place_key = btrim(place_key) and place_key <> ''),
  kind text not null check (kind in ('place', 'zip')),
  label text not null,
  state text check (state is null or state ~ '^[A-Z]{2}$'),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  constraint nexgigs_city_centres_place_has_state check (kind = 'zip' or state is not null)
);

-- City-only lookups ("Oak Creek") match on the name part of the key.
create index if not exists nexgigs_city_centres_city_name_idx
  on public.nexgigs_city_centres (split_part(place_key, ', ', 1))
  where kind = 'place';

-- The search reads every active listing; keep that a narrow index scan.
create index if not exists nexgigs_shop_items_active_created_idx
  on public.nexgigs_shop_items (created_at desc)
  where is_active;

alter table public.nexgigs_city_centres enable row level security;

drop policy if exists "City centres are public" on public.nexgigs_city_centres;
create policy "City centres are public"
  on public.nexgigs_city_centres for select
  to anon, authenticated
  using (true);

revoke insert, update, delete, truncate on public.nexgigs_city_centres from anon, authenticated;
grant select on public.nexgigs_city_centres to anon, authenticated;

-- Normalised key for a city + two-letter state. Must match placeKey() in
-- scripts/gazetteer.cjs: accents folded via NFD ("Cañon" -> "canon"), spacing
-- collapsed, case and periods dropped, "Saint" -> "st". Null when either part
-- is blank: a bare city name is ambiguous, and a wrong guess would show a
-- false distance.
create or replace function public.nexgigs_place_key(p_city text, p_state text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when nullif(btrim(coalesce(p_city, '')), '') is null
      or nullif(btrim(coalesce(p_state, '')), '') is null then null
    else
      regexp_replace(
        regexp_replace(
          lower(btrim(regexp_replace(
            regexp_replace(normalize(p_city, NFD), '[\u0300-\u036f]', '', 'g'),
            '\s+', ' ', 'g'))),
          '\.', '', 'g'),
        '^saint ', 'st '
      ) || ', ' || lower(btrim(p_state))
  end
$$;

-- Great-circle distance in miles (same radius as src/lib/distance.ts).
create or replace function public.nexgigs_miles(
  p_lat1 double precision, p_lng1 double precision,
  p_lat2 double precision, p_lng2 double precision
)
returns double precision
language sql
immutable
parallel safe
set search_path = ''
as $$
  select 3959 * 2 * asin(least(1, sqrt(
    power(sin(radians(p_lat2 - p_lat1) / 2), 2)
    + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lng2 - p_lng1) / 2), 2)
  )))
$$;

-- Resolve what a buyer typed: "53154", "Oak Creek, WI", "Oak Creek WI", or a
-- bare "Franklin". A bare name resolves when only one state has that place,
-- or when exactly one match is in p_prefer_state (the buyer's own state, or
-- the marketplace's home state). No row when it stays ambiguous (the app may
-- then try another geocoder, without storing the result).
drop function if exists public.nexgigs_find_place(text);
create or replace function public.nexgigs_find_place(p_query text, p_prefer_state text default null)
returns table (label text, latitude double precision, longitude double precision)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_text text := btrim(regexp_replace(left(coalesce(p_query, ''), 80), '\s+', ' ', 'g'));
  v_key text;
begin
  if v_text ~ '^\d{5}(-\d{4})?$' then
    v_key := left(v_text, 5);
  elsif v_text ~ ',' then
    v_key := public.nexgigs_place_key(split_part(v_text, ',', 1), split_part(v_text, ',', 2));
  elsif v_text ~ ' [A-Za-z]{2}$' then
    v_key := public.nexgigs_place_key(left(v_text, length(v_text) - 3), right(v_text, 2));
    if not exists (select 1 from public.nexgigs_city_centres c where c.place_key = v_key) then
      v_key := null;
    end if;
  end if;

  if v_key is not null then
    return query
      select c.label, c.latitude, c.longitude
      from public.nexgigs_city_centres c
      where c.place_key = v_key;
    return;
  end if;

  -- City name only: one match anywhere, else one match in the preferred state.
  v_key := public.nexgigs_place_key(v_text, 'xx');
  if v_key is null then
    return;
  end if;
  return query
    select m.label, m.latitude, m.longitude
    from (
      select c.label, c.latitude, c.longitude,
        count(*) over () as matches,
        count(*) filter (where c.state = upper(btrim(p_prefer_state))) over () as preferred_matches,
        c.state = upper(btrim(coalesce(p_prefer_state, ''))) as preferred
      from public.nexgigs_city_centres c
      where c.kind = 'place'
        and split_part(c.place_key, ', ', 1) = left(v_key, length(v_key) - 4)
    ) m
    where m.matches = 1 or (m.preferred_matches = 1 and m.preferred);
end;
$$;

-- The location-aware shop search. Runs as the caller (security invoker), so
-- the existing RLS on listings and profiles still decides what is visible.
--
-- Ways of buying (mirrors reachOf() in src/lib/shop-discovery.ts):
--   local:  pickup/meetup products, in-person services. Needs the seller's
--           city within the radius.
--   ships:  products that ship. Any distance.
--   online: digital products, video sessions. Any distance.
-- Listings with no fulfillment details only show when the seller is nearby.
create or replace function public.nexgigs_search_shop_nearby(
  p_latitude double precision,
  p_longitude double precision,
  p_radius_miles integer,
  p_fulfillment text default 'any',
  p_listing_type text default null,
  p_search text default null,
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_fulfillment text := coalesce(p_fulfillment, 'any');
  v_pattern text;
  v_result jsonb;
begin
  if p_latitude is null or p_longitude is null
     or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'invalid location' using errcode = '22023';
  end if;
  if p_radius_miles is null or p_radius_miles not in (5, 10, 25, 50, 100) then
    raise exception 'invalid radius' using errcode = '22023';
  end if;
  if v_fulfillment not in ('any', 'local', 'ships', 'online') then
    raise exception 'invalid fulfillment filter' using errcode = '22023';
  end if;

  -- Escape LIKE wildcards so search text only ever matches literally.
  if nullif(btrim(coalesce(p_search, '')), '') is not null then
    v_pattern := '%' || replace(replace(replace(left(btrim(p_search), 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with candidates as (
    select
      i.id, i.title, i.price, i.image_url, i.listing_type, i.category, i.total_sold, i.created_at,
      i.shipping_price,
      p.id as seller_id, p.first_name, p.last_initial, p.city, p.state,
      c.latitude as centre_lat, c.longitude as centre_lng,
      -- coalesce(..., false): a NULL column must mean "no", or NOT on these
      -- flags would be NULL and drop listings silently.
      coalesce(i.listing_type = 'product' and coalesce(i.shipping_type, 'none') in ('shipping', 'both'), false) as ships,
      coalesce(i.listing_type = 'digital'
        or (coalesce(i.listing_type, '') not in ('digital', 'product') and i.session_format in ('video', 'both')), false) as online,
      coalesce((i.listing_type = 'product'
          and (coalesce(i.shipping_type, 'none') in ('none', 'meetup', 'both') or coalesce(i.meetup_enabled, false)))
        or (coalesce(i.listing_type, '') not in ('digital', 'product') and i.session_format in ('in_person', 'both')), false) as local
    from public.nexgigs_shop_items i
    left join public.nexgigs_profiles p on p.id = i.seller_id
    left join public.nexgigs_city_centres c
      on c.kind = 'place' and c.place_key = public.nexgigs_place_key(p.city, p.state)
    where i.is_active
      and (p_listing_type is null or i.listing_type = p_listing_type)
      and (v_pattern is null or i.title ilike v_pattern or i.description ilike v_pattern)
  ),
  measured as (
    select x.*,
      case when x.centre_lat is null then null
        else public.nexgigs_miles(p_latitude, p_longitude, x.centre_lat, x.centre_lng) end as miles
    from candidates x
  ),
  placed as (
    -- Unrounded miles against the radius: at 25.4 mi a seller is outside a
    -- 25 mi search, even though the card would round it to "about 25 mi".
    select m.*,
      coalesce(m.miles <= p_radius_miles, false) as nearby,
      case
        when v_fulfillment = 'local' then case when m.local and m.miles <= p_radius_miles then 'local' end
        when v_fulfillment = 'ships' then case when m.ships then 'ships' end
        when v_fulfillment = 'online' then case when m.online then 'online' end
        when m.local and m.miles <= p_radius_miles then 'local'
        when m.ships then 'ships'
        when m.online then 'online'
      end as reach
    from measured m
  ),
  shown as (
    select pl.*,
      case
        when pl.reach = 'local' then 0
        when pl.reach = 'ships' then 1
        when pl.reach = 'online' then 2
        else 3
      end as rank
    from placed pl
    where pl.reach is not null
       -- Older listings with no fulfillment details: only when nearby.
       or (v_fulfillment = 'any' and not pl.local and not pl.ships and not pl.online and pl.nearby)
    order by rank, case when pl.reach = 'local' then pl.miles end, pl.created_at desc
    limit v_limit
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'title', s.title,
        'price', s.price,
        'image_url', s.image_url,
        'listing_type', s.listing_type,
        'category', s.category,
        'total_sold', coalesce(s.total_sold, 0),
        'created_at', s.created_at,
        'seller', case when s.seller_id is null then null else jsonb_build_object(
          'id', s.seller_id, 'first_name', s.first_name, 'last_initial', s.last_initial,
          'city', s.city, 'state', s.state) end,
        'reach', s.reach,
        'nearby', s.nearby,
        'distance_miles', case when s.nearby then greatest(1, round(s.miles))::integer end,
        'shipping_price', case when s.ships and s.shipping_price > 0 then s.shipping_price end
      ) order by s.rank, case when s.reach = 'local' then s.miles end, s.created_at desc)
      from shown s
    ), '[]'::jsonb),
    -- Pickup/in-person listings hidden only because we couldn't place the
    -- seller (ones that also ship are still shown, so they don't count).
    'unplaced_local', case when v_fulfillment in ('any', 'local')
      then (select count(*) from placed u where u.local and u.miles is null and u.reach is null)
      else 0 end,
    -- False until the Census loader has run: the app then falls back to the
    -- no-location listing rather than hiding every local seller.
    'centres_loaded', exists (select 1 from public.nexgigs_city_centres where kind = 'place')
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.nexgigs_search_shop_nearby(double precision, double precision, integer, text, text, text, integer) from public;
grant execute on function public.nexgigs_search_shop_nearby(double precision, double precision, integer, text, text, text, integer) to anon, authenticated;
grant execute on function public.nexgigs_find_place(text, text) to anon, authenticated;
grant execute on function public.nexgigs_place_key(text, text) to anon, authenticated;
grant execute on function public.nexgigs_miles(double precision, double precision, double precision, double precision) to anon, authenticated;
