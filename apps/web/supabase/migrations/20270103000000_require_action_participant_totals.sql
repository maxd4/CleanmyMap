-- PURPOSE: require an explicit participant total on persisted actions and use
--   only admissible statistical snapshots for maximum pollution references.
-- CALLER: action creation/update/import/moderation through existing server
--   routes and service-owned SQL functions; public reference RPC readers.
-- AUTHORIZATION_BOUNDARY: existing action RLS and RPC grants are unchanged;
--   statistical snapshots remain service-only and the public RPC returns only
--   aggregate reference values.
-- IDEMPOTENCY: migration is versioned; no existing action row is rewritten.
-- ATOMICITY: PostgreSQL applies the migration transactionally.
-- FAILURE_BEHAVIOR: invalid existing rows stop NOT NULL/CHECK application;
--   no existing row is updated or backfilled. Invalid new writes fail with a
--   native constraint error or the existing RPC validation SQLSTATE.
-- SEARCH_PATH: pinned to pg_catalog, public on the security-definer RPC.
-- GRANTS: function ACL is preserved by CREATE OR REPLACE; no grants added.

alter table public.actions
  alter column volunteers_count drop default,
  alter column volunteers_count set not null;

alter table public.actions
  add constraint actions_volunteers_count_valid
  check (volunteers_count between 1 and 500);

create or replace view public.action_pollution_score_reference_population
with (security_barrier = true, security_invoker = true)
as
with eligible_versions as (
  select
    upper(nullif(trim(v.department_code), '')) as department_code,
    nullif(trim(v.department_name), '') as department_name,
    v.waste_kg,
    v.cigarette_butts,
    v.volunteers_count::numeric as volunteer_count
  from public.action_statistical_versions v
  join public.actions a on a.id = v.action_id
  where v.is_current
    and v.volunteers_count between 1 and 500
    and public.is_current_public_action_statistical_eligible(
      a.status, a.action_phase, a.access_mode,
      a.moderation_visibility, a.review_state, a.data_provenance
    )
    and public.is_action_statistical_version_admissible(
      v.status, v.action_phase, v.access_mode, v.moderation_visibility,
      v.review_state, v.action_date, v.data_provenance, v.publication_kind,
      current_date
    )
), department_references as (
  select
    department_code,
    max(department_name) as department_name,
    max(waste_kg::numeric / volunteer_count)
      filter (where waste_kg is not null and waste_kg >= 0) as waste_per_volunteer,
    max(cigarette_butts::numeric / volunteer_count)
      filter (where cigarette_butts is not null and cigarette_butts >= 0) as butts_per_volunteer,
    count(*) filter (where waste_kg is not null and waste_kg >= 0)::integer as waste_source_count,
    count(*) filter (where cigarette_butts is not null and cigarette_butts >= 0)::integer as butts_source_count,
    count(*)::integer as eligible_action_count
  from eligible_versions
  where department_code is not null
  group by department_code
)
select
  'global'::text as scope,
  null::text as department_code,
  null::text as department_name,
  max(waste_kg::numeric / volunteer_count)
    filter (where waste_kg is not null and waste_kg >= 0) as waste_per_volunteer,
  max(cigarette_butts::numeric / volunteer_count)
    filter (where cigarette_butts is not null and cigarette_butts >= 0) as butts_per_volunteer,
  count(*) filter (where waste_kg is not null and waste_kg >= 0)::integer as waste_source_count,
  count(*) filter (where cigarette_butts is not null and cigarette_butts >= 0)::integer as butts_source_count,
  count(*)::integer as eligible_action_count
from eligible_versions
union all
select
  'department'::text, department_code, department_name,
  waste_per_volunteer, butts_per_volunteer, waste_source_count,
  butts_source_count, eligible_action_count
from department_references;

create or replace function public.action_pollution_score_references_v2()
returns table (
  scope text,
  department_code text,
  department_name text,
  waste_per_volunteer numeric,
  butts_per_volunteer numeric,
  waste_source_count integer,
  butts_source_count integer,
  eligible_action_count integer,
  formula_version text,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    population.scope,
    population.department_code,
    population.department_name,
    population.waste_per_volunteer,
    population.butts_per_volunteer,
    population.waste_source_count,
    population.butts_source_count,
    population.eligible_action_count,
    'pollution-score-references-v2'::text,
    now()
  from public.action_pollution_score_reference_population population;
$$;

comment on constraint actions_volunteers_count_valid on public.actions is
  'Every persisted action has an explicitly supplied integer participant total from 1 to 500; no participant total is imputed.';
