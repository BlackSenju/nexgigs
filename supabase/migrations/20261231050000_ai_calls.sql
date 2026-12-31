-- What each AI call used, so the real cost of an AI feature can be added up
-- instead of estimated. One row per call that reached the AI service,
-- whether or not anything came of it: a draft that was thrown away cost
-- money too. The listing helper is the first feature to write here.
--
-- It holds no member and no text: only the feature, how the call ended, the
-- model and the two token counts. Server only: nobody reads or writes it
-- from the browser.
--
-- Cost so far, by feature and outcome:
--   select feature, outcome, model, count(*) as calls,
--          sum(input_tokens) as input_tokens, sum(output_tokens) as output_tokens
--   from public.nexgigs_ai_calls group by 1, 2, 3 order by 1, 2;
--
-- Additive and idempotent, and safe to apply before or after the code that
-- uses it: until it exists, saving a row fails quietly and drafts still work.
-- Rollback: drop table public.nexgigs_ai_calls;

create table if not exists public.nexgigs_ai_calls (
  id uuid primary key default gen_random_uuid(),
  feature text not null check (char_length(feature) between 1 and 60),
  outcome text not null check (char_length(outcome) between 1 and 40),
  model text not null check (char_length(model) between 1 and 80),
  input_tokens integer not null check (input_tokens >= 0),
  output_tokens integer not null check (output_tokens >= 0),
  created_at timestamptz not null default now()
);

create index if not exists nexgigs_ai_calls_created_at_idx on public.nexgigs_ai_calls (created_at);

alter table public.nexgigs_ai_calls enable row level security;
-- No policies: nobody reads or writes it from the browser. The server adds
-- rows and may clear old ones, but never rewrites one.
revoke all on public.nexgigs_ai_calls from public, anon, authenticated, service_role;
grant select, insert, delete on public.nexgigs_ai_calls to service_role;
