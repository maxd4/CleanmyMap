-- PURPOSE: Extend the public map RPC with existing public action timing and department fields.
-- CALLER: anon/authenticated map clients; service_role remains authorized for operations.
-- AUTHORIZATION_BOUNDARY: SECURITY DEFINER reads only rows admitted by the existing public projection predicates and returns no private columns or identifiers.
-- IDEMPOTENCY: Transactional drop/recreate restores the same signature and grants on replay.
-- ATOMICITY: PostgreSQL migration transaction makes replacement and grant restoration atomic.
-- FAILURE_BEHAVIOR: Any DDL or grant failure aborts the transaction and preserves the prior function.
-- SEARCH_PATH: public, pg_catalog.
-- GRANTS: EXECUTE only for anon, authenticated and service_role; no table grants are changed.

begin;

drop function public.actions_map_feed(
  double precision, double precision, double precision, double precision,
  integer, text, date, text[], text, integer
);
create function public.actions_map_feed(
  p_south double precision default null,
  p_west double precision default null,
  p_north double precision default null,
  p_east double precision default null,
  p_zoom integer default null,
  p_status text default null,
  p_floor_date date default null,
  p_types text[] default null,
  p_impact text default null,
  p_limit integer default 80
)
returns table (
  source text, entity_type text, id uuid, created_at timestamptz,
  updated_at timestamptz, status text, observed_at date,
  location_label text, latitude double precision, longitude double precision,
  waste_kg numeric, cigarette_butts integer, volunteers_count integer,
  duration_minutes integer, notes text, derived_geometry_kind text,
  derived_geometry_geojson text, geometry_confidence numeric,
  geometry_source text, action_context text, action_context_source text,
  school_context_confirmed boolean, observed_coverage jsonb,
  public_preparation_data jsonb,
  action_phase text, published_at timestamptz, department_code text, department_name text,
  action_timezone text, event_start_at timestamptz, event_start_time time, event_end_time time
)
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
with effective_limit as (
  select greatest(1, least(coalesce(p_limit, 80), case
    when coalesce(p_zoom, 12) <= 8 then 60
    when coalesce(p_zoom, 12) <= 10 then 120
    when coalesce(p_zoom, 12) <= 12 then 180
    else 300 end)) as value
), action_rows as (
  select 'actions'::text as source, 'action'::text as entity_type, a.id,
    a.created_at, a.updated_at, a.status,
    case when v.action_id is not null then v.action_date else a.action_date end as observed_at,
    case when v.action_id is not null then v.location_label else a.location_label end as location_label,
    a.latitude, a.longitude, v.waste_kg, v.cigarette_butts,
    v.volunteers_count, v.duration_minutes, public.public_action_map_notes(a.notes) as notes,
    a.derived_geometry_kind::text, a.derived_geometry_geojson,
    a.geometry_confidence, a.geometry_source::text,
    case when v.action_id is not null then v.action_context else a.action_context end as action_context,
    a.action_context_source, a.school_context_confirmed,
    public.public_action_map_observed_coverage(a.preparation_data -> 'observedCoverage') as observed_coverage,
    public.public_action_map_preparation(a.preparation_data) as public_preparation_data,
    a.action_phase::text, a.published_at, a.department_code, a.department_name,
    a.action_timezone, a.event_start_at, a.event_start_time, a.event_end_time,
    case
      when coalesce(v.waste_kg, 0) * 5 + coalesce(v.cigarette_butts, 0) * .035
        + coalesce(v.volunteers_count, 0) * 1.6 + coalesce(v.duration_minutes, 0) * .05 >= 80 then 'critique'
      when coalesce(v.waste_kg, 0) * 5 + coalesce(v.cigarette_butts, 0) * .035
        + coalesce(v.volunteers_count, 0) * 1.6 + coalesce(v.duration_minutes, 0) * .05 >= 60 then 'fort'
      when coalesce(v.waste_kg, 0) * 5 + coalesce(v.cigarette_butts, 0) * .035
        + coalesce(v.volunteers_count, 0) * 1.6 + coalesce(v.duration_minutes, 0) * .05 >= 30 then 'moyen'
      else 'faible' end as impact_level
  from public.actions a
  left join public.action_map_statistical_source v on v.action_id = a.id
  where coalesce(a.access_mode, 'public') = 'public'
    and coalesce(a.moderation_visibility, 'visible') = 'visible'
    and coalesce(a.review_state, 'not_required') in ('not_required', 'approved')
    and coalesce(a.data_provenance, 'unknown') <> 'test'
    and (a.status = 'approved' or (a.status = 'pending' and coalesce(a.action_phase, 'post_action_complete') = 'pre_action'))
    and (coalesce(a.action_phase, 'post_action_complete') <> 'pre_action' or public.is_public_future_pre_action_v2(a.action_phase, a.published_at, a.moderation_visibility, a.status, a.event_start_at))
    and not (coalesce(a.action_context, '') = 'school' and coalesce(a.action_phase, 'post_action_complete') = 'pre_action' and public.is_public_future_pre_action_v2(a.action_phase, a.published_at, a.moderation_visibility, a.status, a.event_start_at))
    and (p_floor_date is null or (case when v.action_id is not null then v.action_date else a.action_date end) >= p_floor_date)
    and (p_types is null or 'action' = any(p_types))
    and a.latitude is not null and a.longitude is not null
    and (p_south is null or p_north is null or a.latitude between p_south and p_north)
    and (p_west is null or p_east is null or a.longitude between p_west and p_east)
), spot_rows as (
  select 'trash_spotter_spots'::text as source,
    case when lower(coalesce(s.spot_type, '')) = 'spot' then 'spot' else 'clean_place' end::text as entity_type,
    s.id, s.created_at, null::timestamptz as updated_at, s.status,
    s.observed_at as observed_at, s.label as location_label, s.latitude, s.longitude,
    null::numeric as waste_kg, null::integer as cigarette_butts, null::integer as volunteers_count,
    null::integer as duration_minutes, public.public_action_map_notes(s.notes) as notes,
    s.derived_geometry_kind::text as derived_geometry_kind, s.derived_geometry_geojson,
    s.geometry_confidence, s.geometry_source::text as geometry_source,
    null::text as action_context, null::text as action_context_source,
    null::boolean as school_context_confirmed, null::jsonb as observed_coverage,
    null::jsonb as public_preparation_data,
    null::text as action_phase, null::timestamptz as published_at, null::text as department_code, null::text as department_name,
    null::text as action_timezone, null::timestamptz as event_start_at, null::time as event_start_time, null::time as event_end_time,
    'faible'::text as impact_level
  from public.trash_spotter_spots s
  where s.status in ('validated', 'cleaned')
    and (p_floor_date is null or s.observed_at is null or s.observed_at >= p_floor_date)
    and (p_types is null or (case when lower(coalesce(s.spot_type, '')) = 'spot' then 'spot' else 'clean_place' end) = any(p_types))
    and (
      (s.latitude is not null and s.longitude is not null
        and (p_south is null or p_north is null or s.latitude between p_south and p_north)
        and (p_west is null or p_east is null or s.longitude between p_west and p_east))
      or (s.derived_geometry_kind = 'polygon' and s.derived_geometry_geojson is not null
        and (p_south is null or p_west is null or p_north is null or p_east is null
          or extensions.st_intersects(
            extensions.st_setsrid(extensions.st_geomfromgeojson(s.derived_geometry_geojson), 4326),
            extensions.st_makeenvelope(p_west, p_south, p_east, p_north, 4326)
          )))
    )
)
select source, entity_type, id, created_at, updated_at, status, observed_at,
  location_label, latitude, longitude, waste_kg, cigarette_butts, volunteers_count,
  duration_minutes, notes, derived_geometry_kind, derived_geometry_geojson,
  geometry_confidence, geometry_source, action_context, action_context_source,
  school_context_confirmed, observed_coverage, public_preparation_data,
  action_phase, published_at, department_code, department_name,
  action_timezone, event_start_at, event_start_time, event_end_time
from (select * from action_rows union all select * from spot_rows) map_rows
where p_impact is null or impact_level = p_impact
order by observed_at desc nulls last, created_at desc
limit (select value from effective_limit);
$$;

revoke all privileges on function public.actions_map_feed(
  double precision, double precision, double precision, double precision,
  integer, text, date, text[], text, integer
) from public, anon, authenticated, service_role;
grant execute on function public.actions_map_feed(
  double precision, double precision, double precision, double precision,
  integer, text, date, text[], text, integer
) to anon, authenticated, service_role;

commit;
