-- PURPOSE: prevent malformed legacy coverage metadata from escaping through the public map RPC.
-- CALLER: public.actions_map_feed -> public.public_action_map_observed_coverage(jsonb).
-- AUTHORIZATION_BOUNDARY: retain only valid public coordinate pairs and canonical aggregate fields.
-- IDEMPOTENCY: CREATE OR REPLACE preserves the helper signature and map RPC caller.
-- ATOMICITY: function replacement is transactional DDL and does not mutate rows.
-- FAILURE_BEHAVIOR: invalid points and lines are omitted; public valid geometry remains unchanged.
-- SEARCH_PATH: pin pg_catalog and public explicitly.
-- GRANTS: the projection helper remains unavailable to public roles; the map RPC grants are unchanged.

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
        then (
          select coalesce(jsonb_agg(line.points order by line.ordinality), '[]'::jsonb)
          from (
            select coverage_line.ordinality,
              (
                select coalesce(jsonb_agg(
                  jsonb_build_array(coverage_point.value -> 0, coverage_point.value -> 1)
                  order by coverage_point.ordinality
                ), '[]'::jsonb)
                from jsonb_array_elements(case
                  when jsonb_typeof(coverage_line.value) = 'array' then coverage_line.value
                  else '[]'::jsonb end
                ) with ordinality as coverage_point(value, ordinality)
                where case
                  when jsonb_typeof(coverage_point.value) <> 'array' then false
                  when jsonb_array_length(coverage_point.value) < 2 then false
                  when jsonb_typeof(coverage_point.value -> 0) <> 'number' then false
                  when jsonb_typeof(coverage_point.value -> 1) <> 'number' then false
                  else (coverage_point.value ->> 0)::numeric between -180 and 180
                    and (coverage_point.value ->> 1)::numeric between -90 and 90
                end
              ) as points
            from jsonb_array_elements(p_coverage -> 'coordinates')
              with ordinality as coverage_line(value, ordinality)
            where jsonb_typeof(coverage_line.value) = 'array'
          ) as line
          where jsonb_array_length(line.points) >= 2
        ) end,
      'traceCount', case when jsonb_typeof(p_coverage -> 'traceCount') = 'number'
          and (p_coverage ->> 'traceCount')::numeric >= 0
          and trunc((p_coverage ->> 'traceCount')::numeric) = (p_coverage ->> 'traceCount')::numeric
        then p_coverage -> 'traceCount' end,
      'individualDistancesKm', case when jsonb_typeof(p_coverage -> 'individualDistancesKm') = 'array'
        then (
          select coalesce(jsonb_agg(distance.value order by distance.ordinality), '[]'::jsonb)
          from jsonb_array_elements(p_coverage -> 'individualDistancesKm')
            with ordinality as distance(value, ordinality)
          where jsonb_typeof(distance.value) = 'number'
            and (distance.value #>> '{}')::numeric >= 0
        ) end,
      'sources', case when jsonb_typeof(p_coverage -> 'sources') = 'array'
        then (
          select coalesce(jsonb_agg(source.value order by source.ordinality), '[]'::jsonb)
          from jsonb_array_elements(p_coverage -> 'sources')
            with ordinality as source(value, ordinality)
          where source.value in ('"gpx_import"'::jsonb, '"gps_tracking"'::jsonb)
        ) end,
      'coverageDistanceKm', null,
      'coverageVersion', to_jsonb('observed-traces-v1'::text)
    ))
  end;
$$;

revoke all privileges on function public.public_action_map_observed_coverage(jsonb)
  from public, anon, authenticated, service_role;
