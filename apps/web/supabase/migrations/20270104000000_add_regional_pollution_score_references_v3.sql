-- PURPOSE: Introduce French administrative-region maximum pollution
--   references for the map and temporal model while preserving the independent
--   existing global population and all historical v1/v2 contracts.
-- CALLER: Public map server reads through the versioned reference RPC; trusted
--   action persistence owns region attribution.
-- AUTHORIZATION_BOUNDARY: Statistical versions remain service-only. The RPC
--   returns aggregates only and never action identifiers or measurements.
-- IDEMPOTENCY: Additive nullable columns and CREATE OR REPLACE are replay-safe.
-- ATOMICITY: PostgreSQL migration transaction.
-- FAILURE_BEHAVIOR: Invalid or absent attribution stays ungrouped; a region
--   reference is unavailable until a positive eligible metric exists.
-- SEARCH_PATH: pg_catalog, public (pinned on SECURITY DEFINER RPC).
-- GRANTS: No table grants. RPC execution is limited to the existing public
--   read roles and service_role.

alter table public.actions
  add column if not exists region_country_code text,
  add column if not exists region_code text,
  add column if not exists region_name text;

alter table public.action_statistical_versions
  add column if not exists region_country_code text,
  add column if not exists region_code text,
  add column if not exists region_name text;

create or replace function public.sync_current_action_statistical_region()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if public.is_current_public_action_statistical_eligible(
    new.status, new.action_phase, new.access_mode,
    new.moderation_visibility, new.review_state, new.data_provenance
  ) then
    update public.action_statistical_versions v
    set region_country_code = new.region_country_code,
        region_code = new.region_code,
        region_name = new.region_name
    where v.action_id = new.id and v.is_current;
  end if;
  return new;
end;
$$;

drop trigger if exists zzz_sync_current_action_statistical_region on public.actions;
create trigger zzz_sync_current_action_statistical_region
after insert or update
on public.actions
for each row execute function public.sync_current_action_statistical_region();

revoke all on function public.sync_current_action_statistical_region() from public;

create or replace function public.action_pollution_score_references_v3()
returns table (
  scope text,
  region_country_code text,
  region_code text,
  region_name text,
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
  with eligible_versions as (
    select
      case when upper(trim(v.region_country_code)) = 'FR'
        then 'FR'::text else null::text end as region_country_code,
      upper(nullif(trim(v.region_code), '')) as region_code,
      nullif(trim(v.region_name), '') as region_name,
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
  ),
  regional as (
    select
      region_country_code,
      region_code,
      max(region_name) as region_name,
      max(waste_kg::numeric / volunteer_count)
        filter (where waste_kg is not null and waste_kg >= 0) as waste_per_volunteer,
      max(cigarette_butts::numeric / volunteer_count)
        filter (where cigarette_butts is not null and cigarette_butts >= 0) as butts_per_volunteer,
      count(*) filter (where waste_kg is not null and waste_kg >= 0)::integer as waste_source_count,
      count(*) filter (where cigarette_butts is not null and cigarette_butts >= 0)::integer as butts_source_count,
      count(*)::integer as eligible_action_count
    from eligible_versions
    where region_country_code = 'FR'
      and region_code in ('01','02','03','04','06','11','24','27','28','32','44','52','53','75','76','84','93','94')
    group by region_country_code, region_code
  )
  select
    'global'::text, null::text, null::text, null::text,
    max(waste_kg::numeric / volunteer_count)
      filter (where waste_kg is not null and waste_kg >= 0),
    max(cigarette_butts::numeric / volunteer_count)
      filter (where cigarette_butts is not null and cigarette_butts >= 0),
    count(*) filter (where waste_kg is not null and waste_kg >= 0)::integer,
    count(*) filter (where cigarette_butts is not null and cigarette_butts >= 0)::integer,
    count(*)::integer, 'pollution-score-references-v3'::text, now()
  from eligible_versions
  union all
  select
    'region'::text, r.region_country_code, r.region_code, r.region_name,
    r.waste_per_volunteer, r.butts_per_volunteer,
    r.waste_source_count, r.butts_source_count, r.eligible_action_count,
    'pollution-score-references-v3'::text, now()
  from regional r;
$$;

revoke all on function public.action_pollution_score_references_v3() from public;
grant execute on function public.action_pollution_score_references_v3()
  to anon, authenticated, service_role;

comment on function public.action_pollution_score_references_v3() is
  'V3 global and French administrative-region pollution maxima per explicitly recorded volunteer; regional rows require official FR COG region codes.';


-- Recreate the map feed with three official region attribution fields.
-- PURPOSE: Extend the public map RPC with official region attribution for regional comparison.
-- CALLER: anon/authenticated map clients; service_role remains authorized for operations.
-- AUTHORIZATION_BOUNDARY: SECURITY DEFINER reads only rows admitted by the existing public projection predicates and returns no private columns or identifiers.
-- IDEMPOTENCY: Transactional drop/recreate restores the same signature and grants on replay.
-- ATOMICITY: PostgreSQL migration transaction makes replacement and grant restoration atomic.
-- FAILURE_BEHAVIOR: Any DDL or grant failure aborts the transaction and preserves the prior function.
-- SEARCH_PATH: public, pg_catalog.
-- GRANTS: EXECUTE only for anon, authenticated and service_role; no table grants are changed.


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
  action_phase text, published_at timestamptz, department_code text, department_name text, region_country_code text, region_code text, region_name text,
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
    a.action_phase::text, a.published_at, a.department_code, a.department_name, a.region_country_code, a.region_code, a.region_name,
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
    null::text as action_phase, null::timestamptz as published_at, null::text as department_code, null::text as department_name, null::text as region_country_code, null::text as region_code, null::text as region_name,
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
  action_phase, published_at, department_code, department_name, region_country_code, region_code, region_name,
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




-- Persist server-resolved official region attribution atomically with creation.
create or replace function public.create_action_with_relations(
  p_action jsonb,
  p_organizers jsonb,
  p_registrations jsonb,
  p_creator_id text,
  p_client_request_id text default null,
  p_client_request_fingerprint text default null,
  p_organizer_required boolean default true
)
returns table (action_id uuid, replayed boolean)
language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  v_action_id uuid;
  v_replayed boolean;
  v_link jsonb := p_action -> '_enterprise_organization_link';
  v_ai jsonb := p_action -> '_personal_ai_link';
  v_declaration uuid;
  v_revision record;
  v_reference jsonb;
  v_collective jsonb := p_action -> '_collective_environmental_link';
  v_report uuid;
begin
  if v_collective is not null then
    if v_ai is not null or jsonb_typeof(v_collective) <> 'object'
      or jsonb_typeof(v_collective -> 'report_id') <> 'string'
      or jsonb_typeof(v_collective -> 'publish_aggregate') <> 'boolean'
      or p_client_request_id is null or coalesce(p_action ->> 'action_phase','') <> 'pre_action'
    then raise exception 'invalid collective action link' using errcode='22023'; end if;
    v_report := (v_collective ->> 'report_id')::uuid;
    -- Serialize with engagement changes before reading the engagement state.
    perform 1 from public.organization_environmental_reports where id=v_report for share;
    if not found then raise exception 'collective engagement unavailable' using errcode='42501'; end if;
    perform 1 from public.organization_environmental_reports r
      join public.organizations o on o.id=r.organization_id and o.disabled_at is null
      where r.id=v_report and r.contributions_open
        and (public.is_public_environmental_report(r.id) or exists(select 1 from public.environmental_report_invites i
          where i.report_id=r.id and i.actor=p_creator_id))
        and exists(select 1 from public.environmental_report_engagements g
          where g.report_id=r.id and g.actor=p_creator_id and g.active)
        and (not public.is_public_environmental_report(r.id) or (v_collective ->> 'publish_aggregate')::boolean)
      ;
    if not found then raise exception 'collective engagement unavailable' using errcode='42501'; end if;
  end if;
  perform set_config('cleanmymap.action_creation_provenance', 'real', true);

  select result.action_id, result.replayed
  into v_action_id, v_replayed
  from public.create_action_with_relations_legacy(
    p_action, p_organizers, p_registrations, p_creator_id,
    p_client_request_id, p_client_request_fingerprint, p_organizer_required
  ) result;

  if not coalesce(v_replayed, false) then
    update public.actions
    set action_timezone = coalesce(
      nullif(btrim(p_action ->> 'action_timezone'), ''),
      action_timezone,
      'Europe/Paris'
    ),
    region_country_code = case
      when p_action->>'region_country_code' = 'FR'
       and p_action->>'region_code' in ('01','02','03','04','06','11','24','27','28','32','44','52','53','75','76','84','93','94')
      then 'FR' else null end,
    region_code = case
      when p_action->>'region_country_code' = 'FR'
       and p_action->>'region_code' in ('01','02','03','04','06','11','24','27','28','32','44','52','53','75','76','84','93','94')
      then p_action->>'region_code' else null end,
    region_name = case
      when p_action->>'region_country_code' = 'FR'
       and p_action->>'region_code' in ('01','02','03','04','06','11','24','27','28','32','44','52','53','75','76','84','93','94')
      then nullif(btrim(p_action->>'region_name'), '') else null end
    where id = v_action_id;
  end if;

  if v_link is not null then
    if jsonb_typeof(v_link) <> 'object'
      or jsonb_typeof(v_link -> 'organization_id') <> 'string'
      or jsonb_typeof(v_link -> 'request_id') <> 'string'
      or (v_link ? 'site_id' and jsonb_typeof(v_link -> 'site_id') not in ('string', 'null'))
    then
      raise exception using errcode = '22023', message = 'invalid organization action link';
    end if;

    perform public.link_organization_action(
      (v_link ->> 'organization_id')::uuid,
      p_creator_id,
      v_action_id,
      nullif(v_link ->> 'site_id', '')::uuid,
      (v_link ->> 'request_id')::uuid
    );
  end if;

  if v_ai is not null then
    if jsonb_typeof(v_ai) <> 'object' or jsonb_typeof(v_ai -> 'projection') <> 'object'
      or coalesce(v_ai -> 'projection' ->> 'version', '') <> 'personal-ai-cleanwalk-link-v1'
      or p_client_request_id is null or coalesce(p_action ->> 'action_phase', '') <> 'pre_action'
    then raise exception 'invalid AI action link' using errcode = '22023'; end if;
    v_declaration := (v_ai ->> 'declaration_id')::uuid;
    -- The row lock serializes attachment with edits and revocation.
    select d.snapshot, d.methodology_version, d.factor_version into v_revision
      from public.personal_ai_declarations d where d.id = v_declaration
      and d.owner_clerk_id = p_creator_id and d.status = 'ACTIVE' for update;
    if not found then raise exception 'AI declaration access denied' using errcode = '42501'; end if;
    v_reference := jsonb_build_object('version','personal-ai-action-reference-v2',
      'declarationId',v_declaration,'method',v_revision.methodology_version,'factorVersion',v_revision.factor_version);
    if coalesce(v_replayed, false) then
      if not exists (select 1 from public.personal_ai_action_links l where l.action_id = v_action_id
        and l.declaration_id = v_declaration and l.owner_clerk_id = p_creator_id
        and (l.projection = v_ai -> 'projection' or l.projection = v_reference))
      then raise exception 'AI action replay conflict' using errcode = '23505'; end if;
    else
      if jsonb_typeof(v_ai -> 'expected_revision') is distinct from 'object'
        or (v_ai -> 'expected_revision' -> 'snapshot') is distinct from v_revision.snapshot
        or (v_ai -> 'expected_revision' ->> 'method') is distinct from v_revision.methodology_version
        or (v_ai -> 'expected_revision' ->> 'factor') is distinct from v_revision.factor_version
      then raise exception 'AI declaration scientific revision changed' using errcode = 'PT409'; end if;
      update public.personal_ai_declarations set scoped_snapshot = true where id = v_declaration;
      insert into public.personal_ai_action_links(action_id, declaration_id, owner_clerk_id, projection)
        values (v_action_id, v_declaration, p_creator_id, v_reference);
    end if;
  end if;
  if v_collective is not null then
    if coalesce(v_replayed,false) then
      if not exists(select 1 from public.environmental_report_action_links l where l.action_id = v_action_id
        and report_id=v_report and actor=p_creator_id
        and publish_aggregate=(v_collective ->> 'publish_aggregate')::boolean)
      then raise exception 'collective action replay conflict' using errcode='23505'; end if;
    else
      if exists(select 1 from public.personal_ai_action_links l where l.action_id = v_action_id)
      then raise exception 'action already linked' using errcode='23505'; end if;
      insert into public.environmental_report_action_links(action_id,report_id,actor,publish_aggregate)
        values(v_action_id,v_report,p_creator_id,(v_collective ->> 'publish_aggregate')::boolean);
    end if;
  end if;
  return query select v_action_id, v_replayed;
end;
$$;
revoke all on function public.create_action_with_relations(jsonb,jsonb,jsonb,text,text,text,boolean) from public, anon, authenticated;
grant execute on function public.create_action_with_relations(jsonb,jsonb,jsonb,text,text,text,boolean) to service_role;
