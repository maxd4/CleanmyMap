-- PURPOSE: preserve clean_place observation dates and geographic geometry in the public map projection.
-- CALLER: anon/authenticated map clients through public.actions_map_feed.
-- AUTHORIZATION_BOUNDARY: keep the bounded SECURITY DEFINER RPC and its current public-row filters; expose only allowlisted note metadata.
-- IDEMPOTENCY: CREATE OR REPLACE preserves the function signature and grants.
-- ATOMICITY: helper and RPC replacement are transactional DDL.
-- FAILURE_BEHAVIOR: malformed metadata lines are omitted; public note text remains available.
-- SEARCH_PATH: both functions pin public and pg_catalog explicitly.
-- GRANTS: internal projection helpers stay private; map RPC remains executable by anon, authenticated and service_role; no table or statistics grants change.

create or replace function public.public_action_map_observed_coverage(p_coverage jsonb)
returns jsonb
language sql
immutable
set search_path = pg_catalog, public
as $$
  select case
    when jsonb_typeof(p_coverage) = 'object'
      and p_coverage ->> 'type' = 'MultiLineString'
    then jsonb_strip_nulls(jsonb_build_object(
      'type', 'MultiLineString',
      'coordinates', case when jsonb_typeof(p_coverage -> 'coordinates') = 'array'
        then p_coverage -> 'coordinates' end,
      'traceCount', case when jsonb_typeof(p_coverage -> 'traceCount') = 'number'
        then p_coverage -> 'traceCount' end,
      'individualDistancesKm', case when jsonb_typeof(p_coverage -> 'individualDistancesKm') = 'array'
        then (
          select coalesce(jsonb_agg(distance.value order by distance.ordinality), '[]'::jsonb)
          from jsonb_array_elements(p_coverage -> 'individualDistancesKm')
            with ordinality as distance(value, ordinality)
          where jsonb_typeof(distance.value) = 'number'
        ) end,
      'sources', case when jsonb_typeof(p_coverage -> 'sources') = 'array'
        then (
          select coalesce(jsonb_agg(source.value order by source.ordinality), '[]'::jsonb)
          from jsonb_array_elements(p_coverage -> 'sources')
            with ordinality as source(value, ordinality)
          where source.value in ('"gpx_import"'::jsonb, '"gps_tracking"'::jsonb)
        ) end,
      'coverageDistanceKm', null,
      'coverageVersion', case when jsonb_typeof(p_coverage -> 'coverageVersion') = 'string'
        then p_coverage -> 'coverageVersion' else to_jsonb('observed-traces-v1'::text) end
    ))
  end;
$$;

revoke all privileges on function public.public_action_map_observed_coverage(jsonb)
  from public, anon, authenticated, service_role;

create or replace function public.public_action_map_notes(p_notes text)
returns text
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  v_line text;
  v_ordinal bigint;
  v_raw_metadata jsonb;
  v_public_metadata jsonb;
  v_metadata_line text;
  v_lines text[] := array[]::text[];
  v_public_notes text;
begin
  if p_notes is null or p_notes = '' then
    return p_notes;
  end if;

  for v_line, v_ordinal in
    select line_value, line_ordinal
    from regexp_split_to_table(p_notes, E'\r?\n') with ordinality as lines(line_value, line_ordinal)
    order by line_ordinal
  loop
    if lower(left(btrim(v_line), 10)) = '[cmm-meta]' then
      v_raw_metadata := null;
      begin
        v_raw_metadata := substring(btrim(v_line) from 11)::jsonb;
      exception when others then
        -- Metadata is never required to retain the public prose or geometry.
        v_raw_metadata := null;
      end;

      if jsonb_typeof(v_raw_metadata) = 'object' then
        v_public_metadata := jsonb_strip_nulls(jsonb_build_object(
          'associationName', case when jsonb_typeof(v_raw_metadata -> 'associationName') = 'string'
            then to_jsonb(nullif(btrim(v_raw_metadata ->> 'associationName'), '')) end,
          'groupJoinEnabled', case when jsonb_typeof(v_raw_metadata -> 'groupJoinEnabled') = 'boolean'
            then v_raw_metadata -> 'groupJoinEnabled' end,
          'placeType', case when jsonb_typeof(v_raw_metadata -> 'placeType') = 'string'
            then to_jsonb(nullif(btrim(v_raw_metadata ->> 'placeType'), '')) end,
          'departureLocationLabel', case when jsonb_typeof(v_raw_metadata -> 'departureLocationLabel') = 'string'
            then to_jsonb(nullif(btrim(v_raw_metadata ->> 'departureLocationLabel'), '')) end,
          'arrivalLocationLabel', case when jsonb_typeof(v_raw_metadata -> 'arrivalLocationLabel') = 'string'
            then to_jsonb(nullif(btrim(v_raw_metadata ->> 'arrivalLocationLabel'), '')) end,
          'routeStyle', case when v_raw_metadata ->> 'routeStyle' in ('direct', 'souple')
            then v_raw_metadata -> 'routeStyle' end,
          'routeAdjustmentMessage', case when jsonb_typeof(v_raw_metadata -> 'routeAdjustmentMessage') = 'string'
            then to_jsonb(nullif(btrim(v_raw_metadata ->> 'routeAdjustmentMessage'), '')) end,
          'submissionMode', case when v_raw_metadata ->> 'submissionMode' in ('quick', 'complete')
            then v_raw_metadata -> 'submissionMode' end,
          'wasteMeasurementMethod', case when v_raw_metadata ->> 'wasteMeasurementMethod' in (
              'balance_suspendue', 'balance_au_sol', 'estimation_visuelle', 'autre', 'inconnue'
            ) then v_raw_metadata -> 'wasteMeasurementMethod' end,
          'cigaretteButtsKg', case when jsonb_typeof(v_raw_metadata -> 'cigaretteButtsKg') = 'number'
              or v_raw_metadata -> 'cigaretteButtsKg' = 'null'::jsonb
            then v_raw_metadata -> 'cigaretteButtsKg' end,
          'wasteBreakdown', case when jsonb_typeof(v_raw_metadata -> 'wasteBreakdown') = 'object'
            then jsonb_strip_nulls(jsonb_build_object(
              'recyclablesKg', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,recyclablesKg}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,recyclablesKg}' end,
              'glassKg', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,glassKg}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,glassKg}' end,
              'householdWasteKg', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,householdWasteKg}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,householdWasteKg}' end,
              'otherWasteKg', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,otherWasteKg}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,otherWasteKg}' end,
              'unusualObjects', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,unusualObjects}') = 'string' then v_raw_metadata #> '{wasteBreakdown,unusualObjects}' end,
              'specialHandlingWaste', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,specialHandlingWaste}') = 'string' then v_raw_metadata #> '{wasteBreakdown,specialHandlingWaste}' end,
              'characterizationKg', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,characterizationKg}') = 'object'
                then jsonb_strip_nulls(jsonb_build_object(
                  'plastic', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,characterizationKg,plastic}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,characterizationKg,plastic}' end,
                  'rubber', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,characterizationKg,rubber}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,characterizationKg,rubber}' end,
                  'textile', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,characterizationKg,textile}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,characterizationKg,textile}' end,
                  'paper_cardboard', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,characterizationKg,paper_cardboard}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,characterizationKg,paper_cardboard}' end,
                  'wood', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,characterizationKg,wood}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,characterizationKg,wood}' end,
                  'metal', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,characterizationKg,metal}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,characterizationKg,metal}' end,
                  'glass', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,characterizationKg,glass}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,characterizationKg,glass}' end,
                  'ceramic', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,characterizationKg,ceramic}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,characterizationKg,ceramic}' end,
                  'sanitary_medical', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,characterizationKg,sanitary_medical}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,characterizationKg,sanitary_medical}' end
                )) end,
              'megotsKg', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,megotsKg}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,megotsKg}' end,
              'megotsCondition', case when v_raw_metadata #>> '{wasteBreakdown,megotsCondition}' in ('propre', 'humide', 'mouille') then v_raw_metadata #> '{wasteBreakdown,megotsCondition}' end,
              'plastiqueKg', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,plastiqueKg}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,plastiqueKg}' end,
              'verreKg', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,verreKg}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,verreKg}' end,
              'metalKg', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,metalKg}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,metalKg}' end,
              'mixteKg', case when jsonb_typeof(v_raw_metadata #> '{wasteBreakdown,mixteKg}') in ('number', 'null') then v_raw_metadata #> '{wasteBreakdown,mixteKg}' end,
              'triQuality', case when v_raw_metadata #>> '{wasteBreakdown,triQuality}' in ('faible', 'moyenne', 'elevee') then v_raw_metadata #> '{wasteBreakdown,triQuality}' end
            )) end
        ));

        if v_public_metadata <> '{}'::jsonb then
          v_metadata_line := '[cmm-meta]' || v_public_metadata::text;
          v_lines := array_append(v_lines, v_metadata_line);
        end if;
      end if;
    elsif lower(btrim(v_line)) = '[google-sheet-sync]' then
      continue;
    else
      v_lines := array_append(v_lines, v_line);
    end if;
  end loop;

  v_public_notes := array_to_string(v_lines, E'\n');
  return nullif(btrim(v_public_notes), '');
end;
$$;

revoke all privileges on function public.public_action_map_notes(text)
  from public, anon, authenticated, service_role;

create or replace function public.actions_map_feed(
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
  public_preparation_data jsonb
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
    null::jsonb as public_preparation_data, 'faible'::text as impact_level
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
  school_context_confirmed, observed_coverage, public_preparation_data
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
