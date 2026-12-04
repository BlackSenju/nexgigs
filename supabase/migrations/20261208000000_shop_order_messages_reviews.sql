-- Phase 1C-3b: messaging about shop orders, buyer reviews of fulfilled
-- orders, and refunds Stripe turns down after first accepting them.
--
-- Messaging. nexgigs_conversations only lets participants read rows, so the
-- app's own insert (starting a chat) and updates (preview, unread counts)
-- were refused or silently changed nothing. Starting a chat now goes through
-- functions that check who is asking; the preview and unread counts are kept
-- by a trigger on new messages; and the send policy now also checks that the
-- sender is in the conversation, not only that they are who they say.
--
-- Reviews. One per order, written by the buyer once the seller marks it
-- fulfilled, for 90 days after that. Reviews are read through
-- nexgigs_shop_reviews(), which returns ratings and first names only, never
-- order IDs or who bought what.
--
-- Refunds. A refund Stripe accepted can still fail later (a closed card,
-- for example), and Stripe then sends refund.failed. That marks our refund
-- failed, takes it off the order's refunded total, and flags the order for
-- NexGigs to sort out with the buyer. A cancelled order stays cancelled.

-- ── Messaging ───────────────────────────────────────────────────────────

-- The one conversation between two people, made if there isn't one yet.
-- Not callable directly: the functions below decide who may start one.
create or replace function public.nexgigs_conversation_between(p_a uuid, p_b uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_a is null or p_b is null or p_a = p_b then
    raise exception 'A conversation needs two different people' using errcode = '22023';
  end if;
  -- Rows exist in either order; this lock stops two first messages racing
  -- into two conversations.
  perform pg_advisory_xact_lock(hashtextextended(least(p_a, p_b)::text || greatest(p_a, p_b)::text, 0));

  select id into v_id from public.nexgigs_conversations
  where (participant_1_id = p_a and participant_2_id = p_b)
     or (participant_1_id = p_b and participant_2_id = p_a)
  order by created_at
  limit 1;
  if v_id is not null then
    return v_id;
  end if;

  insert into public.nexgigs_conversations (participant_1_id, participant_2_id)
  values (p_a, p_b)
  returning id into v_id;
  return v_id;
end $$;

-- "Message" on a profile, listing or storefront.
create or replace function public.nexgigs_open_conversation(p_other_user_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Sign in to send messages' using errcode = '42501';
  end if;
  if p_other_user_id = v_me then
    raise exception 'You can''t message yourself' using errcode = '22023';
  end if;
  if not exists (select 1 from public.nexgigs_profiles where id = p_other_user_id) then
    raise exception 'That member wasn''t found' using errcode = 'P0002';
  end if;
  return public.nexgigs_conversation_between(v_me, p_other_user_id);
end $$;

-- "Message the seller" / "Message the buyer" on an order. Only the two
-- people on a paid order; an abandoned checkout gives the seller nothing
-- to talk about.
create or replace function public.nexgigs_shop_order_conversation(p_order_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_order public.nexgigs_shop_orders;
begin
  if v_me is null then
    raise exception 'Sign in to send messages' using errcode = '42501';
  end if;
  select * into v_order from public.nexgigs_shop_orders where id = p_order_id;
  if v_order.id is null or v_me not in (v_order.buyer_id, v_order.seller_id) or v_order.paid_at is null then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'conversation_id', public.nexgigs_conversation_between(v_order.buyer_id, v_order.seller_id),
    'role', case when v_me = v_order.buyer_id then 'buyer' else 'seller' end
  );
end $$;

-- Opening a conversation clears your unread count and marks what the other
-- person sent as read.
create or replace function public.nexgigs_mark_conversation_read(p_conversation_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Sign in to read messages' using errcode = '42501';
  end if;
  update public.nexgigs_conversations
  set participant_1_unread = case when participant_1_id = v_me then 0 else participant_1_unread end,
      participant_2_unread = case when participant_2_id = v_me then 0 else participant_2_unread end
  where id = p_conversation_id and v_me in (participant_1_id, participant_2_id);
  if found then
    update public.nexgigs_messages
    set is_read = true
    where conversation_id = p_conversation_id and sender_id <> v_me and is_read is distinct from true;
  end if;
end $$;

-- New messages: 1 to 5,000 characters, stamped now and unread. A trigger
-- rather than a CHECK constraint, because a NOT VALID constraint would still
-- refuse updates (like marking read) to older messages outside those limits.
create or replace function public.nexgigs_message_before_insert()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.content is null or char_length(btrim(new.content)) not between 1 and 5000 then
    raise exception 'Messages must be 1 to 5,000 characters' using errcode = '22023';
  end if;
  -- The sender's clock doesn't decide where a conversation sorts.
  new.created_at := now();
  new.is_read := false;
  return new;
end $$;

drop trigger if exists nexgigs_message_before_insert on public.nexgigs_messages;
create trigger nexgigs_message_before_insert
  before insert on public.nexgigs_messages
  for each row execute function public.nexgigs_message_before_insert();

-- Every new message updates its conversation's preview and the other
-- person's unread count, whoever inserted it.
create or replace function public.nexgigs_message_after_insert()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.nexgigs_conversations
  set last_message_preview = left(new.content, 100),
      last_message_at = new.created_at,
      participant_1_unread = case when new.sender_id = participant_2_id
        then least(coalesce(participant_1_unread, 0) + 1, 999) else participant_1_unread end,
      participant_2_unread = case when new.sender_id = participant_1_id
        then least(coalesce(participant_2_unread, 0) + 1, 999) else participant_2_unread end
  where id = new.conversation_id;
  return new;
end $$;

drop trigger if exists nexgigs_message_after_insert on public.nexgigs_messages;
create trigger nexgigs_message_after_insert
  after insert on public.nexgigs_messages
  for each row execute function public.nexgigs_message_after_insert();

-- Sending needed only sender_id = auth.uid(), so anyone who learned a
-- conversation's ID could post into it. Insert policies are OR'd together,
-- so every existing one goes, whatever it is called, before the new one.
do $$
declare
  v_policy record;
begin
  for v_policy in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'nexgigs_messages' and cmd in ('INSERT', 'ALL')
  loop
    execute format('drop policy %I on public.nexgigs_messages', v_policy.policyname);
  end loop;
end $$;
create policy "Users send messages" on public.nexgigs_messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and exists (
      select 1 from public.nexgigs_conversations c
      where c.id = conversation_id
        and (select auth.uid()) in (c.participant_1_id, c.participant_2_id)
    )
  );


-- ── Reviews ─────────────────────────────────────────────────────────────

create table if not exists public.nexgigs_shop_order_reviews (
  order_id uuid primary key references public.nexgigs_shop_orders(id) on delete cascade,
  buyer_id uuid not null references public.nexgigs_profiles(id) on delete cascade,
  seller_id uuid not null references public.nexgigs_profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists nexgigs_shop_order_reviews_seller_idx
  on public.nexgigs_shop_order_reviews (seller_id, created_at desc);
create index if not exists nexgigs_shop_order_reviews_buyer_idx
  on public.nexgigs_shop_order_reviews (buyer_id);
-- Item reviews are found through the order's lines.
create index if not exists nexgigs_shop_order_lines_item_idx
  on public.nexgigs_shop_order_lines (item_id);

alter table public.nexgigs_shop_order_reviews enable row level security;

-- The two people on the order see its review in full; everyone else reads
-- reviews through nexgigs_shop_reviews().
drop policy if exists "Order parties read the review" on public.nexgigs_shop_order_reviews;
create policy "Order parties read the review" on public.nexgigs_shop_order_reviews
  for select to authenticated
  using ((select auth.uid()) in (buyer_id, seller_id));

revoke all on public.nexgigs_shop_order_reviews from anon, authenticated;
grant select on public.nexgigs_shop_order_reviews to authenticated;
grant all on public.nexgigs_shop_order_reviews to service_role;

-- The buyer reviews a fulfilled order, or changes their review, for 90
-- days after the seller marked it fulfilled.
create or replace function public.nexgigs_shop_order_review_submit(
  p_order_id uuid,
  p_rating integer,
  p_comment text
)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_order public.nexgigs_shop_orders;
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  v_existed boolean;
begin
  if v_me is null then
    raise exception 'Sign in to leave a review' using errcode = '42501';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'Pick from 1 to 5 stars' using errcode = '22023';
  end if;
  if v_comment is not null and char_length(v_comment) > 1000 then
    raise exception 'Keep your review under 1,000 characters' using errcode = '22023';
  end if;

  select * into v_order from public.nexgigs_shop_orders where id = p_order_id for update;
  if v_order.id is null or v_order.buyer_id <> v_me then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if v_order.fulfillment_status <> 'fulfilled' or v_order.fulfilled_at is null then
    raise exception 'You can review this order once the seller marks it fulfilled' using errcode = '22023';
  end if;
  if v_order.payment_status not in ('paid', 'partially_refunded') or v_order.dispute_status in ('open', 'lost') then
    raise exception 'This order was refunded or disputed, so it can''t be reviewed' using errcode = '22023';
  end if;
  if v_order.fulfilled_at < now() - interval '90 days' then
    raise exception 'Reviews close 90 days after an order is fulfilled' using errcode = '22023';
  end if;

  select exists (select 1 from public.nexgigs_shop_order_reviews where order_id = v_order.id) into v_existed;

  insert into public.nexgigs_shop_order_reviews (order_id, buyer_id, seller_id, rating, comment)
  values (v_order.id, v_order.buyer_id, v_order.seller_id, p_rating, v_comment)
  on conflict (order_id) do update
    set rating = excluded.rating, comment = excluded.comment, updated_at = now();

  insert into public.nexgigs_shop_order_events (order_id, event, actor, detail)
  values (v_order.id, case when v_existed then 'review_updated' else 'reviewed' end, 'buyer',
    jsonb_build_object('rating', p_rating));

  return jsonb_build_object(
    'outcome', case when v_existed then 'updated' else 'created' end,
    'order_id', v_order.id, 'seller_id', v_order.seller_id
  );
end $$;

-- Public reviews for one seller or one listing: the count, the average and
-- the newest few, each with the reviewer's first name and last initial.
create or replace function public.nexgigs_shop_reviews(
  p_seller_id uuid default null,
  p_item_id uuid default null,
  p_limit integer default 5
)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 5), 0), 20);
  v_result jsonb;
begin
  if (p_seller_id is null) = (p_item_id is null) then
    raise exception 'Ask for one seller or one listing' using errcode = '22023';
  end if;

  with picked as (
    select r.order_id, r.rating, r.comment, r.created_at, r.buyer_id
    from public.nexgigs_shop_order_reviews r
    where (p_seller_id is not null and r.seller_id = p_seller_id)
       or (p_item_id is not null and exists (
            select 1 from public.nexgigs_shop_order_lines l
            where l.order_id = r.order_id and l.item_id = p_item_id))
  ), newest as (
    select p.rating, p.comment, p.created_at, pr.first_name, pr.last_initial
    from picked p
    left join public.nexgigs_profiles pr on pr.id = p.buyer_id
    order by p.created_at desc
    limit v_limit
  )
  select jsonb_build_object(
    'count', (select count(*) from picked),
    'average', (select round(avg(rating)::numeric, 1) from picked),
    'reviews', coalesce((select jsonb_agg(jsonb_build_object(
        'rating', n.rating, 'comment', n.comment, 'created_at', n.created_at,
        'first_name', n.first_name, 'last_initial', n.last_initial
      ) order by n.created_at desc) from newest n), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;

-- ── Refunds Stripe later turns down ─────────────────────────────────────

create or replace function public.nexgigs_shop_order_refund_failed(
  p_refund_id uuid,
  p_stripe_refund_id text,
  p_reason text
)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_refund public.nexgigs_shop_order_refunds;
  v_order public.nexgigs_shop_orders;
  v_accepted integer;
  v_refunded integer;
begin
  select * into v_refund from public.nexgigs_shop_order_refunds
  where (p_refund_id is not null and id = p_refund_id)
     or (p_stripe_refund_id is not null and stripe_refund_id = p_stripe_refund_id)
  order by (id = p_refund_id) desc nulls last
  limit 1;
  if v_refund.id is null then
    return jsonb_build_object('outcome', 'unknown_refund');
  end if;
  -- A Stripe refund ID on our row must be the one Stripe is talking about.
  if p_stripe_refund_id is not null and v_refund.stripe_refund_id is not null
     and v_refund.stripe_refund_id <> p_stripe_refund_id then
    return jsonb_build_object('outcome', 'mismatch', 'order_id', v_refund.order_id);
  end if;

  select * into v_order from public.nexgigs_shop_orders where id = v_refund.order_id for update;
  select * into v_refund from public.nexgigs_shop_order_refunds where id = v_refund.id for update;
  if v_refund.status = 'failed' then
    return jsonb_build_object('outcome', 'unchanged', 'order_id', v_order.id);
  end if;

  -- Stripe's refunded total (from charge.refunded) no longer includes this
  -- refund. Take it off if that total had counted it, so the order stops
  -- saying the money went back and support can refund it again. A total
  -- below our accepted refunds hadn't caught up yet, so it is left alone.
  if v_refund.status = 'succeeded' then
    select coalesce(sum(amount_cents), 0)::integer into v_accepted
    from public.nexgigs_shop_order_refunds
    where order_id = v_order.id and status = 'succeeded';
    if v_order.refunded_cents >= v_accepted then
      v_refunded := greatest(0, v_order.refunded_cents - v_refund.amount_cents);
      update public.nexgigs_shop_orders
      set refunded_cents = v_refunded,
          payment_status = case
            when payment_status not in ('refunded', 'partially_refunded') then payment_status
            when v_refunded = 0 then 'paid'
            else 'partially_refunded' end
      where id = v_order.id;
    end if;
  end if;

  update public.nexgigs_shop_order_refunds
  set status = 'failed',
      stripe_refund_id = coalesce(stripe_refund_id, p_stripe_refund_id),
      failure_reason = left(coalesce(nullif(p_reason, ''), 'Stripe could not return the money'), 200),
      updated_at = now()
  where id = v_refund.id;

  -- The buyer may not have their money; someone has to check before the
  -- seller does anything more with this order.
  update public.nexgigs_shop_orders set needs_review = true, updated_at = now() where id = v_order.id;

  insert into public.nexgigs_shop_order_events (order_id, event, actor, detail)
  values (v_order.id, 'refund_failed', 'stripe', jsonb_build_object(
    'refund_id', v_refund.id, 'amount_cents', v_refund.amount_cents,
    'reason', left(coalesce(p_reason, ''), 200), 'after_acceptance', v_refund.status = 'succeeded'));

  return jsonb_build_object(
    'outcome', 'applied', 'order_id', v_order.id, 'buyer_id', v_order.buyer_id,
    'seller_id', v_order.seller_id, 'amount_cents', v_refund.amount_cents,
    'cancels_order', v_refund.cancels_order
  );
end $$;

-- ── Execute rights ──────────────────────────────────────────────────────

revoke execute on function public.nexgigs_conversation_between(uuid, uuid) from public, anon, authenticated;
grant execute on function public.nexgigs_conversation_between(uuid, uuid) to service_role;

revoke execute on function public.nexgigs_open_conversation(uuid) from public, anon;
grant execute on function public.nexgigs_open_conversation(uuid) to authenticated, service_role;
revoke execute on function public.nexgigs_shop_order_conversation(uuid) from public, anon;
grant execute on function public.nexgigs_shop_order_conversation(uuid) to authenticated, service_role;
revoke execute on function public.nexgigs_mark_conversation_read(uuid) from public, anon;
grant execute on function public.nexgigs_mark_conversation_read(uuid) to authenticated, service_role;
revoke execute on function public.nexgigs_message_after_insert() from public, anon, authenticated;
revoke execute on function public.nexgigs_message_before_insert() from public, anon, authenticated;

revoke execute on function public.nexgigs_shop_order_review_submit(uuid, integer, text) from public, anon;
grant execute on function public.nexgigs_shop_order_review_submit(uuid, integer, text) to authenticated, service_role;
-- Reviews are public: signed-out visitors see them on listings too.
revoke execute on function public.nexgigs_shop_reviews(uuid, uuid, integer) from public;
grant execute on function public.nexgigs_shop_reviews(uuid, uuid, integer) to anon, authenticated, service_role;

revoke execute on function public.nexgigs_shop_order_refund_failed(uuid, text, text) from public, anon, authenticated;
grant execute on function public.nexgigs_shop_order_refund_failed(uuid, text, text) to service_role;
