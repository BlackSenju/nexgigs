-- Testimonials: what members say about NexGigs itself, shown on the home
-- and Business pages once an admin approves them. Reviews of gigs and shop
-- orders stay where they are (nexgigs_ratings, nexgigs_shop_order_reviews);
-- this table never feeds anyone's rating.
--
-- Who can post: a member who has finished at least one gig or shop order,
-- in a role that work gave them (gigger, hirer, seller, buyer). Admins
-- can't: NexGigs doesn't quote itself.
--
-- Server-only table. Members write through the functions below, visitors
-- read approved ones through nexgigs_testimonials_public(), and the admin
-- Testimonials tab uses the service role.
--
-- Additive and idempotent. Rollback: drop the trigger
-- nexgigs_profiles_testimonial on nexgigs_profiles, the functions below,
-- the table, then the sequence.

-- Every version number is used once, ever, so removing a testimonial and
-- posting a new one can't reuse a number an admin has on their screen.
create sequence if not exists public.nexgigs_testimonial_version_seq as integer;
revoke all on sequence public.nexgigs_testimonial_version_seq from public, anon, authenticated;
grant usage, select on sequence public.nexgigs_testimonial_version_seq to service_role;

create table if not exists public.nexgigs_testimonials (
  -- One each.
  member_id uuid primary key references public.nexgigs_profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  quote text not null check (char_length(quote) between 20 and 400),
  role text not null check (role in ('gigger', 'hirer', 'seller', 'buyer')),
  -- The member agreed to show their profile photo beside it.
  show_photo boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  -- New with every change, so an admin can only approve the words they read.
  version integer not null default nextval('public.nexgigs_testimonial_version_seq'),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.nexgigs_profiles(id) on delete set null
);

create index if not exists nexgigs_testimonials_status_idx
  on public.nexgigs_testimonials (status, submitted_at desc);

alter table public.nexgigs_testimonials enable row level security;
-- No policies: nobody reads or writes the table directly.
revoke all on public.nexgigs_testimonials from public, anon, authenticated;
grant select, insert, update, delete on public.nexgigs_testimonials to service_role;

-- What finished work makes this member: any of gigger, hirer, seller, buyer.
-- Refunded and disputed orders don't count, as with order reviews.
create or replace function public.nexgigs_testimonial_roles(p_user_id uuid)
returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when exists (select 1 from public.nexgigs_hired_jobs h
      where h.gigger_id = p_user_id and h.status in ('completed', 'payment_released')) then 'gigger' end,
    case when exists (select 1 from public.nexgigs_hired_jobs h
      where h.poster_id = p_user_id and h.status in ('completed', 'payment_released')) then 'hirer' end,
    case when exists (select 1 from public.nexgigs_shop_orders o
      where o.seller_id = p_user_id and o.fulfillment_status = 'fulfilled'
        and o.payment_status in ('paid', 'partially_refunded') and o.dispute_status not in ('open', 'lost')) then 'seller' end,
    case when exists (select 1 from public.nexgigs_shop_orders o
      where o.buyer_id = p_user_id and o.fulfillment_status = 'fulfilled'
        and o.payment_status in ('paid', 'partially_refunded') and o.dispute_status not in ('open', 'lost')) then 'buyer' end
  ], null);
$$;

-- The signed-in member's own testimonial, if any, and the roles they can post as.
create or replace function public.nexgigs_my_testimonial()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'is_admin', coalesce((select p.is_admin from public.nexgigs_profiles p where p.id = v_me), false),
    'roles', to_jsonb(public.nexgigs_testimonial_roles(v_me)),
    'testimonial', (
      select jsonb_build_object('rating', t.rating, 'quote', t.quote, 'role', t.role,
        'show_photo', t.show_photo, 'status', t.status)
      from public.nexgigs_testimonials t where t.member_id = v_me)
  );
end $$;

-- Post or change your testimonial. Either way it waits for an admin, and a
-- changed one stops showing until it's approved again.
create or replace function public.nexgigs_testimonial_submit(
  p_rating integer,
  p_quote text,
  p_role text,
  p_show_photo boolean
)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_quote text := btrim(coalesce(p_quote, ''));
  v_roles text[];
  v_version integer;
begin
  if v_me is null then
    raise exception 'Sign in to post a testimonial' using errcode = '42501';
  end if;
  if public.nexgigs_is_suspended(v_me) then
    raise exception 'Your account can''t post right now. Contact support if you think this is a mistake.' using errcode = '42501';
  end if;
  if exists (select 1 from public.nexgigs_profiles p where p.id = v_me and p.is_admin) then
    raise exception 'NexGigs admins can''t post testimonials' using errcode = '42501';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'Pick from 1 to 5 stars' using errcode = '22023';
  end if;
  if char_length(v_quote) not between 20 and 400 then
    raise exception 'Write between 20 and 400 characters' using errcode = '22023';
  end if;
  v_roles := public.nexgigs_testimonial_roles(v_me);
  if cardinality(v_roles) = 0 then
    raise exception 'You can post a testimonial once you''ve finished a gig or a shop order' using errcode = '42501';
  end if;
  if p_role is null or not (p_role = any (v_roles)) then
    raise exception 'Pick a role you''ve finished work in' using errcode = '22023';
  end if;

  insert into public.nexgigs_testimonials as t (member_id, rating, quote, role, show_photo)
  values (v_me, p_rating, v_quote, p_role, coalesce(p_show_photo, false))
  on conflict (member_id) do update
    set rating = excluded.rating, quote = excluded.quote, role = excluded.role,
        show_photo = excluded.show_photo, status = 'pending', version = excluded.version,
        submitted_at = now(), reviewed_at = null, reviewed_by = null
  returning t.version into v_version;

  return jsonb_build_object('status', 'pending', 'version', v_version);
end $$;

-- Take your own testimonial down. True when there was one.
create or replace function public.nexgigs_testimonial_remove()
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  delete from public.nexgigs_testimonials where member_id = auth.uid();
  return found;
end $$;

-- What anyone can see: approved ones, newest first, with a first name and
-- last initial, and the photo only if the member agreed. Hides members who
-- are suspended or leaving, and ones whose finished work has since been
-- refunded or disputed. Never returns who the member is.
create or replace function public.nexgigs_testimonials_public(p_limit integer default 3)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'rating', s.rating, 'quote', s.quote, 'role', s.role,
      'first_name', s.first_name, 'last_initial', s.last_initial, 'photo', s.photo
    ) order by s.reviewed_at desc), '[]'::jsonb)
  from (
    select t.rating, t.quote, t.role, t.reviewed_at, p.first_name, p.last_initial,
      case when t.show_photo then p.avatar_url end as photo
    from public.nexgigs_testimonials t
    join public.nexgigs_profiles p on p.id = t.member_id
    where t.status = 'approved' and not public.nexgigs_is_suspended(t.member_id)
      and t.role = any (public.nexgigs_testimonial_roles(t.member_id))
    order by t.reviewed_at desc
    limit least(greatest(coalesce(p_limit, 3), 0), 12)
  ) s;
$$;

-- The admin tab's list, newest first. `hidden` says why an approved one
-- isn't on the site: 'account' (suspended or leaving) or 'work' (what they
-- finished was refunded or disputed).
create or replace function public.nexgigs_testimonials_admin(p_limit integer default 500)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'member_id', s.member_id, 'rating', s.rating, 'quote', s.quote, 'role', s.role,
      'status', s.status, 'version', s.version, 'submitted_at', s.submitted_at,
      'first_name', s.first_name, 'last_initial', s.last_initial, 'photo', s.photo,
      'hidden', case
        when public.nexgigs_is_suspended(s.member_id) then 'account'
        when not (s.role = any (public.nexgigs_testimonial_roles(s.member_id))) then 'work' end
    ) order by s.submitted_at desc), '[]'::jsonb)
  from (
    select t.*, p.first_name, p.last_initial, case when t.show_photo then p.avatar_url end as photo
    from public.nexgigs_testimonials t
    join public.nexgigs_profiles p on p.id = t.member_id
    order by t.submitted_at desc
    limit least(greatest(coalesce(p_limit, 500), 0), 500)
  ) s;
$$;

-- Keeps a testimonial true to what was approved when the profile changes:
--   account erased (nexgigs_erase_account): the testimonial goes with it;
--   photo changed or removed: the photo comes off, the words stay;
--   name changed: it waits for an admin again.
create or replace function public.nexgigs_testimonial_follow_profile()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.erased_at is not null and old.erased_at is null then
    delete from public.nexgigs_testimonials where member_id = new.id;
    return null;
  end if;
  if new.avatar_url is distinct from old.avatar_url then
    update public.nexgigs_testimonials set show_photo = false where member_id = new.id and show_photo;
  end if;
  if (new.first_name, new.last_initial) is distinct from (old.first_name, old.last_initial) then
    update public.nexgigs_testimonials
    set status = case when status = 'approved' then 'pending' else status end,
        version = nextval('public.nexgigs_testimonial_version_seq')
    where member_id = new.id;
  end if;
  return null;
end $$;

drop trigger if exists nexgigs_profiles_testimonial on public.nexgigs_profiles;
create trigger nexgigs_profiles_testimonial
  after update on public.nexgigs_profiles
  for each row when (
    old.erased_at is distinct from new.erased_at or old.avatar_url is distinct from new.avatar_url
    or old.first_name is distinct from new.first_name or old.last_initial is distinct from new.last_initial)
  execute function public.nexgigs_testimonial_follow_profile();

revoke execute on function public.nexgigs_testimonial_roles(uuid) from public, anon, authenticated;
revoke execute on function public.nexgigs_testimonial_follow_profile() from public, anon, authenticated;
revoke execute on function public.nexgigs_testimonials_admin(integer) from public, anon, authenticated;
revoke execute on function public.nexgigs_my_testimonial() from public, anon;
revoke execute on function public.nexgigs_testimonial_submit(integer, text, text, boolean) from public, anon;
revoke execute on function public.nexgigs_testimonial_remove() from public, anon;
revoke execute on function public.nexgigs_testimonials_public(integer) from public;
grant execute on function public.nexgigs_testimonial_roles(uuid) to service_role;
grant execute on function public.nexgigs_testimonials_admin(integer) to service_role;
grant execute on function public.nexgigs_my_testimonial() to authenticated, service_role;
grant execute on function public.nexgigs_testimonial_submit(integer, text, text, boolean) to authenticated, service_role;
grant execute on function public.nexgigs_testimonial_remove() to authenticated, service_role;
grant execute on function public.nexgigs_testimonials_public(integer) to anon, authenticated, service_role;
