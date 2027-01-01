-- PURPOSE: Make the exact current records behind global and regional pollution
--   maxima auditable, and retain legacy publication provenance on corrections.
-- CALLER: The admin-only Web moderation API invokes a bounded records RPC;
--   the public map keeps using the aggregate V3 RPC.
-- AUTHORIZATION_BOUNDARY: Action identifiers and record measurements are
--   returned only to service_role. Public V3 remains aggregate-only.
-- IDEMPOTENCY: CREATE OR REPLACE functions and trigger recreation are replay-safe.
-- ATOMICITY: The migration is transactional; each correction remains one action
--   update and one statistical-version capture.
-- FAILURE_BEHAVIOR: Invalid cursors or limits are bounded; concurrent action
--   edits are rejected by the caller's updated_at compare-and-swap.
-- SEARCH_PATH: pg_catalog, public (pinned on every SECURITY DEFINER function).
-- GRANTS: Helper and audit RPC execute only for service_role; public V3 retains
--   its existing anon, authenticated and service_role grants.

create or replace function public.action_pollution_reference_records_v1()
returns table (
  action_id uuid,
  action_updated_at timestamptz,
  action_date date,
  waste_kg numeric,
  cigarette_butts integer,
  volunteers_count integer,
  waste_per_volunteer numeric,
  butts_per_volunteer numeric,
  region_country_code text,
  region_code text,
  region_name text,
  data_provenance text,
  publication_kind text,
  published_at timestamptz,
  version_number bigint
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    v.action_id,
    a.updated_at,
    v.action_date,
    v.waste_kg,
    v.cigarette_butts,
    v.volunteers_count,
    case when v.waste_kg is not null and v.waste_kg >= 0
      then v.waste_kg::numeric / v.volunteers_count else null end,
    case when v.cigarette_butts is not null and v.cigarette_butts >= 0
      then v.cigarette_butts::numeric / v.volunteers_count else null end,
    upper(nullif(trim(v.region_country_code), '')),
    upper(nullif(trim(v.region_code), '')),
    nullif(trim(v.region_name), ''),
    v.data_provenance,
    v.publication_kind,
    v.published_at,
    v.version_number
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
    );
$$;

revoke all on function public.action_pollution_reference_records_v1()
  from public, anon, authenticated;
grant execute on function public.action_pollution_reference_records_v1()
  to service_role;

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
  with records as materialized (
    select * from public.action_pollution_reference_records_v1()
  ), regional as (
    select
      region_country_code,
      region_code,
      max(region_name) as region_name,
      max(waste_per_volunteer) as waste_per_volunteer,
      max(butts_per_volunteer) as butts_per_volunteer,
      count(*) filter (where waste_per_volunteer is not null)::integer as waste_source_count,
      count(*) filter (where butts_per_volunteer is not null)::integer as butts_source_count,
      count(*)::integer as eligible_action_count
    from records
    where region_country_code = 'FR'
      and region_code in ('01','02','03','04','06','11','24','27','28','32','44','52','53','75','76','84','93','94')
    group by region_country_code, region_code
  )
  select
    'global'::text, null::text, null::text, null::text,
    max(waste_per_volunteer), max(butts_per_volunteer),
    count(*) filter (where waste_per_volunteer is not null)::integer,
    count(*) filter (where butts_per_volunteer is not null)::integer,
    count(*)::integer, 'pollution-score-references-v3'::text, now()
  from records
  union all
  select
    'region'::text, r.region_country_code, r.region_code, r.region_name,
    r.waste_per_volunteer, r.butts_per_volunteer,
    r.waste_source_count, r.butts_source_count, r.eligible_action_count,
    'pollution-score-references-v3'::text, now()
  from regional r;
$$;

revoke all on function public.action_pollution_score_references_v3()
  from public, anon, authenticated, service_role;
grant execute on function public.action_pollution_score_references_v3()
  to anon, authenticated, service_role;

create or replace function public.admin_action_pollution_reference_records_v1(
  p_after_action_id uuid default null,
  p_limit integer default 50
)
returns table (
  action_id uuid,
  action_updated_at timestamptz,
  action_date date,
  waste_kg numeric,
  cigarette_butts integer,
  volunteers_count integer,
  waste_per_volunteer numeric,
  butts_per_volunteer numeric,
  region_country_code text,
  region_code text,
  region_name text,
  data_provenance text,
  publication_kind text,
  published_at timestamptz,
  version_number bigint,
  global_waste_maximum boolean,
  global_butts_maximum boolean,
  regional_waste_maximum boolean,
  regional_butts_maximum boolean
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with records as materialized (
    select * from public.action_pollution_reference_records_v1()
  ), maxima as (
    select
      max(waste_per_volunteer) as global_waste,
      max(butts_per_volunteer) as global_butts
    from records
  ), annotated as (
    select
      r.*,
      max(r.waste_per_volunteer) over (partition by r.region_country_code, r.region_code) as regional_waste,
      max(r.butts_per_volunteer) over (partition by r.region_country_code, r.region_code) as regional_butts,
      m.global_waste,
      m.global_butts
    from records r cross join maxima m
  )
  select
    a.action_id, a.action_updated_at, a.action_date, a.waste_kg,
    a.cigarette_butts, a.volunteers_count, a.waste_per_volunteer,
    a.butts_per_volunteer, a.region_country_code, a.region_code,
    a.region_name, a.data_provenance, a.publication_kind, a.published_at,
    a.version_number,
    a.waste_per_volunteer is not null and a.waste_per_volunteer = a.global_waste,
    a.butts_per_volunteer is not null and a.butts_per_volunteer = a.global_butts,
    a.region_country_code = 'FR'
      and a.region_code in ('01','02','03','04','06','11','24','27','28','32','44','52','53','75','76','84','93','94')
      and a.waste_per_volunteer is not null and a.waste_per_volunteer = a.regional_waste,
    a.region_country_code = 'FR'
      and a.region_code in ('01','02','03','04','06','11','24','27','28','32','44','52','53','75','76','84','93','94')
      and a.butts_per_volunteer is not null and a.butts_per_volunteer = a.regional_butts
  from annotated a
  where p_after_action_id is null or a.action_id > p_after_action_id
  order by a.action_id
  limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

revoke all on function public.admin_action_pollution_reference_records_v1(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.admin_action_pollution_reference_records_v1(uuid, integer)
  to service_role;

-- An approved historical row with no known publication timestamp stays legacy
-- after correction. The new statistical version contains corrected values but
-- never fabricates when the action was originally published.
create or replace function public.preserve_legacy_action_publication_kind()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status = 'approved' and new.published_at is null then
    update public.action_statistical_versions v
    set publication_kind = 'legacy_approved_unpublished',
        published_at = null
    where v.action_id = new.id and v.is_current;
  end if;
  return new;
end;
$$;

revoke all on function public.preserve_legacy_action_publication_kind()
  from public, anon, authenticated, service_role;

drop trigger if exists zzzz_preserve_legacy_action_publication_kind on public.actions;
create trigger zzzz_preserve_legacy_action_publication_kind
after insert or update on public.actions
for each row execute function public.preserve_legacy_action_publication_kind();

-- The canonical capture trigger intentionally skips rows with no publication
-- timestamp. Correcting an already approved legacy row still needs a new
-- statistical version, while preserving the unknown historical publication.
create or replace function public.capture_corrected_legacy_action_statistical_version()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_version_number bigint;
begin
  if new.status <> 'approved'
    or new.published_at is not null
    or coalesce(new.action_phase, 'post_action_complete') <> 'post_action_complete'
    or coalesce(new.access_mode, 'public') <> 'public'
    or coalesce(new.moderation_visibility, 'visible') <> 'visible'
    or coalesce(new.review_state, 'not_required') not in ('not_required', 'approved')
    or coalesce(new.data_provenance, 'unknown') = 'test'
    or (old.waste_kg is not distinct from new.waste_kg
      and old.cigarette_butts is not distinct from new.cigarette_butts
      and old.volunteers_count is not distinct from new.volunteers_count)
  then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('cleanmymap.action-statistical-version:' || new.id::text, 0));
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
    actor_name, organizer_type, action_context, waste_kg, cigarette_butts,
    volunteers_count, children_count, adult_count, retired_count,
    duration_minutes, notes, preparation_data, region_country_code,
    region_code, region_name, is_current
  ) values (
    new.id, v_version_number, new.updated_at, new.review_decided_at, null,
    'legacy_approved_unpublished', new.status,
    coalesce(new.action_phase, 'post_action_complete'),
    coalesce(new.review_state, 'not_required'), coalesce(new.access_mode, 'public'),
    coalesce(new.moderation_visibility, 'visible'), coalesce(new.data_provenance, 'unknown'),
    new.action_date, new.location_label, new.actor_name, new.organizer_type,
    new.action_context, new.waste_kg, new.cigarette_butts, new.volunteers_count,
    new.children_count, new.adult_count, new.retired_count, new.duration_minutes,
    new.notes, coalesce(new.preparation_data, '{}'::jsonb),
    new.region_country_code, new.region_code, new.region_name, true
  );
  return new;
end;
$$;

revoke all on function public.capture_corrected_legacy_action_statistical_version()
  from public, anon, authenticated, service_role;

drop trigger if exists zzzzz_capture_corrected_legacy_action_statistical_version on public.actions;
create trigger zzzzz_capture_corrected_legacy_action_statistical_version
after update on public.actions
for each row execute function public.capture_corrected_legacy_action_statistical_version();

create or replace function public.invalidate_pollution_reference_snapshot_on_action_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op in ('INSERT', 'DELETE') then
    update public.public_surface_snapshots
    set generated_at = now(), version = '__public_surface_snapshot_invalidated__'
    where snapshot_key = 'map-pollution-score-references'
      and version <> '__public_surface_snapshot_invalidated__';
  elsif old.status is distinct from new.status
    or old.access_mode is distinct from new.access_mode
    or old.moderation_visibility is distinct from new.moderation_visibility
    or old.review_state is distinct from new.review_state
    or old.action_phase is distinct from new.action_phase
    or old.action_date is distinct from new.action_date
    or old.published_at is distinct from new.published_at
    or old.data_provenance is distinct from new.data_provenance
    or old.region_country_code is distinct from new.region_country_code
    or old.region_code is distinct from new.region_code
    or old.region_name is distinct from new.region_name
    or old.waste_kg is distinct from new.waste_kg
    or old.cigarette_butts is distinct from new.cigarette_butts
    or old.volunteers_count is distinct from new.volunteers_count
  then
    update public.public_surface_snapshots
    set generated_at = now(), version = '__public_surface_snapshot_invalidated__'
    where snapshot_key = 'map-pollution-score-references'
      and version <> '__public_surface_snapshot_invalidated__';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.invalidate_pollution_reference_snapshot_on_action_change()
  from public, anon, authenticated, service_role;

drop trigger if exists zzzzz_invalidate_pollution_reference_snapshot on public.actions;
create trigger zzzzz_invalidate_pollution_reference_snapshot
after insert or update or delete on public.actions
for each row execute function public.invalidate_pollution_reference_snapshot_on_action_change();

comment on function public.admin_action_pollution_reference_records_v1(uuid, integer) is
  'Bounded admin-only audit projection of the current eligible reference records and their global/regional maxima flags.';
