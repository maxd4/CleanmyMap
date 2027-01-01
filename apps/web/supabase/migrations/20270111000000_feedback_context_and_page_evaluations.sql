-- PURPOSE: attach validated page context to existing feedback and store one structured evaluation per account/page.
-- CALLER: authenticated Feedback API handlers using the server-only Supabase client.
-- AUTHORIZATION_BOUNDARY: Clerk identity is resolved by the API; service_role is the only database role with table access.
-- IDEMPOTENCY: nullable submission_key is unique per submitting account; page evaluation uses its account/page primary key.
-- ATOMICITY: each feedback insert, evaluation upsert, or evaluation delete is one PostgreSQL statement.
-- FAILURE_BEHAVIOR: checks and uniqueness reject invalid or duplicate writes without partial mutation.
-- SEARCH_PATH: no SECURITY DEFINER function is introduced.
-- GRANTS: public, anon, and authenticated have no direct access; service_role only.

alter table public.community_bug_reports
  add column if not exists context_page_id text,
  add column if not exists context_revision text,
  add column if not exists submission_key uuid;

alter table public.community_bug_reports
  drop constraint if exists community_bug_reports_context_page_id_check,
  drop constraint if exists community_bug_reports_context_revision_check,
  drop constraint if exists community_bug_reports_context_pair_check,
  drop constraint if exists community_bug_reports_submission_idempotency_unique;

alter table public.community_bug_reports
  add constraint community_bug_reports_context_page_id_check
  check (context_page_id is null or context_page_id ~ '^page-[a-z0-9]+(-[a-z0-9]+)*$');

alter table public.community_bug_reports
  add constraint community_bug_reports_context_revision_check
  check (context_revision is null or context_revision ~ '^[a-z0-9-]{1,80}$');

alter table public.community_bug_reports
  add constraint community_bug_reports_context_pair_check
  check ((context_page_id is null) = (context_revision is null));

alter table public.community_bug_reports
  add constraint community_bug_reports_submission_idempotency_unique
  unique (submitted_by_user_id, submission_key);

create table if not exists public.community_page_evaluations (
  page_id text not null
    check (page_id ~ '^page-[a-z0-9]+(-[a-z0-9]+)*$'),
  submitted_by_user_id text not null
    check (length(btrim(submitted_by_user_id)) between 1 and 255),
  utility_score smallint
    check (utility_score is null or utility_score between 0 and 10),
  requested_priority text
    check (requested_priority is null or requested_priority in ('high', 'medium', 'low')),
  declared_frequency text
    check (declared_frequency is null or declared_frequency in ('never', 'occasionally', 'monthly', 'weekly', 'daily')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (page_id, submitted_by_user_id),
  constraint community_page_evaluations_nonempty_check
    check (utility_score is not null or requested_priority is not null or declared_frequency is not null)
);

create index if not exists idx_community_page_evaluations_page_updated
  on public.community_page_evaluations (page_id, updated_at desc);

alter table public.community_page_evaluations enable row level security;
drop policy if exists community_page_evaluations_service_only
  on public.community_page_evaluations;
create policy community_page_evaluations_service_only
  on public.community_page_evaluations
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

revoke all on public.community_page_evaluations from public, anon, authenticated;
grant select, insert, update, delete on public.community_page_evaluations to service_role;
