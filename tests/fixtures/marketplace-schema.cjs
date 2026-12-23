// A small stand-in for the production tables, with Supabase's roles and
// default grants. Tests run the real migrations on top of it.
const BUYER = "b0000000-0000-4000-8000-000000000001";
const SELLER = "c0000000-0000-4000-8000-000000000002";

const SETUP = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  grant select on auth.users to service_role;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

  create table public.nexgigs_profiles (
    id uuid primary key, first_name text not null, last_initial text not null,
    city text not null default '', state text not null default '', zip_code text not null default '',
    bio text, avatar_url text, contact_phone text, business_name text,
    is_gigger boolean default true, share_phone_enabled boolean default true,
    is_admin boolean default false, verification_tier text default 'basic',
    identity_verified boolean default false, background_checked boolean default false,
    business_verified boolean default false, persona_inquiry_id text, persona_verified_at timestamptz,
    checkr_candidate_id text, checkr_report_id text, checkr_status text, checkr_completed_at timestamptz,
    stripe_connect_account_id text, stripe_customer_id text,
    followers_count integer default 0, following_count integer default 0
  );
  create table public.nexgigs_skills (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references public.nexgigs_profiles(id) on delete cascade, skill_name text
  );
  create table public.nexgigs_shop_items (
    id uuid primary key default gen_random_uuid(),
    seller_id uuid references public.nexgigs_profiles(id),
    title text not null, description text, price numeric not null, image_url text,
    listing_type text, category text, total_sold integer default 0,
    created_at timestamptz not null default now(),
    shipping_type text, shipping_price numeric, meetup_enabled boolean, session_format text,
    is_active boolean not null default true
  );
  create table public.nexgigs_storefronts (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.nexgigs_profiles(id),
    slug text not null, status text not null default 'draft'
  );
  create table public.nexgigs_jobs (
    id uuid primary key default gen_random_uuid(),
    poster_id uuid references public.nexgigs_profiles(id),
    title text not null, status text default 'open', views_count integer default 0,
    updated_at timestamptz default now()
  );
  create table public.nexgigs_applications (
    id uuid primary key default gen_random_uuid(),
    job_id uuid references public.nexgigs_jobs(id),
    gigger_id uuid references public.nexgigs_profiles(id),
    message text, status text default 'pending'
  );
  create table public.nexgigs_hired_jobs (
    id uuid primary key default gen_random_uuid(),
    job_id uuid references public.nexgigs_jobs(id),
    poster_id uuid references public.nexgigs_profiles(id),
    gigger_id uuid references public.nexgigs_profiles(id),
    status text default 'active', completed_at timestamptz,
    escrow_payment_intent_id text, payment_released_at timestamptz
  );
  create table public.nexgigs_conversations (
    id uuid primary key default gen_random_uuid(),
    participant_1_id uuid references public.nexgigs_profiles(id),
    participant_2_id uuid references public.nexgigs_profiles(id),
    job_id uuid, last_message_preview text, last_message_at timestamptz default now(),
    participant_1_unread integer default 0, participant_2_unread integer default 0,
    created_at timestamptz default now(), unique (participant_1_id, participant_2_id)
  );
  create table public.nexgigs_messages (
    id uuid primary key default gen_random_uuid(),
    conversation_id uuid references public.nexgigs_conversations(id),
    sender_id uuid references public.nexgigs_profiles(id),
    content text not null, is_read boolean default false, is_hire_proposal boolean default false,
    proposal_job_details jsonb, created_at timestamptz default now()
  );
  alter table public.nexgigs_profiles enable row level security;
  alter table public.nexgigs_shop_items enable row level security;
  alter table public.nexgigs_storefronts enable row level security;
  alter table public.nexgigs_jobs enable row level security;
  alter table public.nexgigs_applications enable row level security;
  alter table public.nexgigs_hired_jobs enable row level security;
  alter table public.nexgigs_conversations enable row level security;
  alter table public.nexgigs_messages enable row level security;
  create policy "Profiles publicly readable" on public.nexgigs_profiles for select using (true);
  create policy "Users manage own profile" on public.nexgigs_profiles for all using (auth.uid() = id);
  create policy "Shop items publicly readable" on public.nexgigs_shop_items for select using (is_active = true);
  create policy "Sellers manage own items" on public.nexgigs_shop_items for all using (auth.uid() = seller_id);
  create policy storefront_public_read on public.nexgigs_storefronts for select using (status = 'published');
  create policy storefront_owner_all on public.nexgigs_storefronts for all
    using (auth.uid() = user_id) with check (auth.uid() = user_id);
  create policy "Jobs publicly readable" on public.nexgigs_jobs for select using (true);
  create policy "Posters manage own jobs" on public.nexgigs_jobs for all using (auth.uid() = poster_id);
  create policy "Users send messages" on public.nexgigs_messages for insert with check (auth.uid() = sender_id);

  grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;

  insert into public.nexgigs_profiles (id, first_name, last_initial, city, state) values
    ('${BUYER}', 'Bea', 'B', 'Milwaukee', 'WI'),
    ('${SELLER}', 'Sal', 'S', 'Oak Creek', 'WI');
`;

module.exports = { BUYER, SELLER, SETUP };
