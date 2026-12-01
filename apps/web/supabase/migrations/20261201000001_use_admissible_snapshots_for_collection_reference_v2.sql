-- PURPOSE: keep the current collector reference on approved, admissible
--          statistical snapshots while preserving its collectors_count formula.
-- CALLER: public collection-reference consumer (web form).
-- AUTHORIZATION_BOUNDARY: public output remains aggregate-only; source rows and
--                         snapshots remain unavailable to browser roles.
-- IDEMPOTENCY: replacing the stable RPC is safe to replay.
-- ATOMICITY: a read-only stable aggregate observes one statement snapshot.
-- FAILURE_BEHAVIOR: invalid or missing collector counts and measurements are
--                    excluded per metric as before.
-- SEARCH_PATH: fixed to pg_catalog and public.
-- GRANTS: preserve anon/authenticated/service_role EXECUTE grants.

alter table public.action_statistical_versions
  add column if not exists collectors_count integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'action_statistical_versions_collectors_count_check'
      and conrelid = 'public.action_statistical_versions'::regclass
  ) then
    alter table public.action_statistical_versions
      add constraint action_statistical_versions_collectors_count_check
      check (collectors_count is null or (
        collectors_count between 0 and 500
        and (volunteers_count is null or collectors_count <= volunteers_count)
      ));
  end if;
end;
$$;

-- Historical versions predate this field. Capture the currently known value
-- only for each current snapshot; never invent historical collector counts.
update public.action_statistical_versions v
set collectors_count = a.collectors_count
from public.actions a
where v.action_id = a.id
  and v.is_current
  and v.collectors_count is distinct from a.collectors_count;

create or replace function public.capture_action_statistical_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_current public.action_statistical_versions%rowtype;
  v_version_number bigint;
  v_is_admissible boolean;
  v_same_payload boolean;
begin
  v_is_admissible := new.status = 'approved'
    and coalesce(new.action_phase, 'post_action_complete') = 'post_action_complete'
    and coalesce(new.access_mode, 'public') = 'public'
    and coalesce(new.moderation_visibility, 'visible') = 'visible'
    and coalesce(new.review_state, 'not_required') in ('not_required', 'approved')
    and new.published_at is not null
    and coalesce(new.data_provenance, 'unknown') <> 'test';

  if not v_is_admissible then
    return new;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('cleanmymap.action-statistical-version:' || new.id::text, 0)
  );

  select * into v_current
  from public.action_statistical_versions
  where action_id = new.id and is_current
  for update;

  v_same_payload := found
    and (
      v_current.publication_kind = 'approved_published'
      or (
        v_current.publication_kind = 'legacy_approved_unpublished'
        and new.published_at is null
      )
    )
    and v_current.action_date is not distinct from new.action_date
    and v_current.location_label is not distinct from new.location_label
    and v_current.actor_name is not distinct from new.actor_name
    and v_current.organizer_type is not distinct from new.organizer_type
    and v_current.action_context is not distinct from new.action_context
    and v_current.department_code is not distinct from new.department_code
    and v_current.department_name is not distinct from new.department_name
    and v_current.waste_kg is not distinct from new.waste_kg
    and v_current.cigarette_butts is not distinct from new.cigarette_butts
    and v_current.volunteers_count is not distinct from new.volunteers_count
    and v_current.collectors_count is not distinct from new.collectors_count
    and v_current.children_count is not distinct from new.children_count
    and v_current.adult_count is not distinct from new.adult_count
    and v_current.retired_count is not distinct from new.retired_count
    and v_current.duration_minutes is not distinct from new.duration_minutes
    and v_current.notes is not distinct from new.notes
    and v_current.preparation_data is not distinct from coalesce(new.preparation_data, '{}'::jsonb);

  if v_same_payload then
    return new;
  end if;

  update public.action_statistical_versions
  set is_current = false
  where action_id = new.id and is_current;

  select coalesce(max(version_number), 0) + 1
    into v_version_number
  from public.action_statistical_versions
  where action_id = new.id;

  insert into public.action_statistical_versions (
    action_id, version_number, source_updated_at, approved_at, published_at,
    publication_kind, status, action_phase, review_state, access_mode,
    moderation_visibility, data_provenance, action_date, location_label,
    department_code, department_name, actor_name, organizer_type,
    action_context, waste_kg, cigarette_butts, volunteers_count,
    collectors_count, children_count, adult_count, retired_count,
    duration_minutes, notes, preparation_data, is_current
  ) values (
    new.id, v_version_number, new.updated_at, new.review_decided_at,
    new.published_at, 'approved_published', new.status,
    coalesce(new.action_phase, 'post_action_complete'),
    coalesce(new.review_state, 'not_required'), coalesce(new.access_mode, 'public'),
    coalesce(new.moderation_visibility, 'visible'),
    coalesce(new.data_provenance, 'unknown'), new.action_date, new.location_label,
    new.department_code, new.department_name, new.actor_name,
    new.organizer_type, new.action_context, new.waste_kg,
    new.cigarette_butts, new.volunteers_count, new.collectors_count,
    new.children_count, new.adult_count, new.retired_count,
    new.duration_minutes, new.notes, coalesce(new.preparation_data, '{}'::jsonb), true
  );

  return new;
end;
$$;

create or replace function public.action_collection_reference_averages_v2()
returns table (
  waste_per_collector numeric,
  butts_per_collector numeric,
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
  with eligible_actions as (
    select
      v.waste_kg,
      v.cigarette_butts,
      v.collectors_count::numeric as collectors_count
    from public.action_statistical_versions v
    join public.actions a on a.id = v.action_id
    where v.is_current
      and public.is_current_public_action_statistical_eligible(
        a.status, a.action_phase, a.access_mode,
        a.moderation_visibility, a.review_state, a.data_provenance
      )
      and public.is_action_statistical_version_admissible(
        v.status, v.action_phase, v.access_mode, v.moderation_visibility,
        v.review_state, v.action_date, v.data_provenance, v.publication_kind,
        current_date
      )
      and v.collectors_count > 0
      and (
        (v.waste_kg is not null and v.waste_kg between 0 and 100000)
        or (v.cigarette_butts is not null and v.cigarette_butts between 0 and 5000000)
      )
  )
  select
    avg(waste_kg / collectors_count)
      filter (where waste_kg is not null and waste_kg between 0 and 100000),
    avg(cigarette_butts::numeric / collectors_count)
      filter (where cigarette_butts is not null and cigarette_butts between 0 and 5000000),
    count(*) filter (where waste_kg is not null and waste_kg between 0 and 100000)::integer,
    count(*) filter (where cigarette_butts is not null and cigarette_butts between 0 and 5000000)::integer,
    count(*)::integer,
    'action-collection-reference-averages-v2'::text,
    now()
  from eligible_actions;
$$;

revoke all on function public.action_collection_reference_averages_v2() from public;
grant execute on function public.action_collection_reference_averages_v2() to anon, authenticated;
grant execute on function public.action_collection_reference_averages_v2() to service_role;
