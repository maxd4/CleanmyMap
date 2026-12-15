-- PURPOSE: replace deterministic business conflicts incorrectly marked as transactional retries.
-- WEB_COMPATIBILITY_REQUIRED: pt409-v1
-- CREATE OR REPLACE preserves function identity, ownership and existing grants.
begin;
set local search_path = pg_catalog, public;

CREATE OR REPLACE FUNCTION public.append_personal_ai_scientific_revision_for_owner(p_owner_clerk_id text, p_declaration_id uuid, p_idempotency_key uuid, p_expected_snapshot jsonb, p_methodology_version text, p_factor_version text, p_revised_snapshot jsonb)
 RETURNS SETOF personal_ai_scientific_revisions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_declaration public.personal_ai_declarations; v_saved public.personal_ai_scientific_revisions;
begin
  if p_owner_clerk_id is null or length(p_owner_clerk_id) not between 1 and 255 or p_declaration_id is null
    or p_idempotency_key is null or p_expected_snapshot is null or p_methodology_version is null
    or p_factor_version is null or p_revised_snapshot is null then
    raise exception 'invalid personal AI revision' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner_clerk_id, 0));
  select * into v_declaration from public.personal_ai_declarations
    where id = p_declaration_id and owner_clerk_id = p_owner_clerk_id for update;
  if not found or v_declaration.source_identity_hash is not null then
    raise exception 'personal AI declaration unavailable for revision' using errcode = '42501';
  end if;
  select * into v_saved from public.personal_ai_scientific_revisions
    where owner_clerk_id = p_owner_clerk_id and declaration_id = p_declaration_id and idempotency_key = p_idempotency_key;
  if found then
    if v_saved.previous_snapshot is distinct from p_expected_snapshot
      or v_saved.revised_snapshot - 'generatedAt' is distinct from p_revised_snapshot - 'generatedAt'
      or v_saved.methodology_version is distinct from p_methodology_version
      or v_saved.factor_version is distinct from p_factor_version then
      raise exception 'personal AI revision idempotency conflict' using errcode = 'PT409';
    end if;
    return next v_saved; return;
  end if;
  if v_declaration.snapshot is distinct from p_expected_snapshot then
    raise exception 'personal AI declaration changed before revision' using errcode = 'PT409';
  end if;
  select * into v_saved from public.personal_ai_scientific_revisions
    where owner_clerk_id = p_owner_clerk_id and declaration_id = p_declaration_id
      and methodology_version = p_methodology_version and factor_version = p_factor_version;
  if found then
    if v_saved.revised_snapshot - 'generatedAt' is distinct from p_revised_snapshot - 'generatedAt' then
      raise exception 'personal AI method/factor revision conflict' using errcode = 'PT409';
    end if;
    return next v_saved; return;
  end if;
  insert into public.personal_ai_scientific_revisions(
    owner_clerk_id, declaration_id, idempotency_key, previous_methodology_version,
    previous_factor_version, methodology_version, factor_version, previous_snapshot, revised_snapshot
  ) values (
    p_owner_clerk_id, p_declaration_id, p_idempotency_key, v_declaration.methodology_version,
    v_declaration.factor_version, p_methodology_version, p_factor_version, v_declaration.snapshot, p_revised_snapshot
  ) returning * into v_saved;
  return next v_saved;
end;
$function$;

CREATE OR REPLACE FUNCTION public.assign_action_attendance_structure_with_count_sync(p_action_id uuid, p_actor_clerk_id text, p_request_id uuid, p_entry_id uuid, p_expected_revision integer, p_structure_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_action public.actions%rowtype;
  v_entry public.action_attendance_entries%rowtype;
  v_before jsonb;
  v_result jsonb;
  v_actor text;
  v_operation text;
  v_relations jsonb;
  v_source uuid;
  v_target uuid:=coalesce(p_structure_key,'00000000-0000-4000-8000-000000000002'::uuid);
  v_total integer;
  v_target_count integer;
  v_target_ordinal integer;
  v_forecast public.action_attendance_entries%rowtype;
  v_forecast_before jsonb;
begin
  if nullif(btrim(p_actor_clerk_id),'') is null or p_request_id is null or p_expected_revision is null then raise exception 'input_invalid' using errcode='22023'; end if;
  select * into v_action from public.actions where id=p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode='P0002'; end if;
  select after_value,actor_id,operation into v_result,v_actor,v_operation from public.action_attendance_entry_audit where action_id=p_action_id and request_id=p_request_id;
  if found then
    if v_actor<>p_actor_clerk_id or v_operation<>'structure_assign' then raise exception 'idempotency_key_reused' using errcode='22023'; end if;
    return v_result;
  end if;
  select * into v_entry from public.action_attendance_entries where action_id=p_action_id and id=p_entry_id for update;
  if not found or v_entry.deleted_at is not null then raise exception 'entry_not_found' using errcode='P0002'; end if;
  if v_entry.revision<>p_expected_revision then raise exception 'revision_conflict' using errcode = 'PT409'; end if;
  -- Legacy entries without a structure are counted with the primary organizer's forecast.
  v_source:=coalesce(v_entry.planning_structure_key,case when v_action.organizer_type='spontaneous' then '00000000-0000-4000-8000-000000000002'::uuid else '00000000-0000-4000-8000-000000000001'::uuid end);
  if v_target not in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000002'::uuid)
    and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(v_action.preparation_data #> '{organizationalRelations,coorganizers}')='array' then v_action.preparation_data #> '{organizationalRelations,coorganizers}' else '[]'::jsonb end) s where s->>'structureKey'=v_target::text and nullif(btrim(s->>'name'),'') is not null) then
    raise exception 'structure_not_declared' using errcode='22023';
  end if;
  v_before:=to_jsonb(v_entry);
  if v_source is distinct from v_target then
    v_relations:=public.ensure_action_primary_expected_participants(coalesce(v_action.preparation_data->'organizationalRelations','{}'::jsonb),v_action.volunteers_count);
    v_relations:=public.adjust_action_expected_participant_count(v_relations,v_source,-1);
    v_relations:=public.adjust_action_expected_participant_count(v_relations,v_target,1);
    v_target_count:=case when v_target='00000000-0000-4000-8000-000000000001'::uuid then (v_relations->>'primaryExpectedParticipants')::integer
      when v_target='00000000-0000-4000-8000-000000000002'::uuid then coalesce((v_relations->>'independentExpectedParticipants')::integer,0)
      else (select (s->>'expectedParticipants')::integer from jsonb_array_elements(v_relations->'coorganizers') s where s->>'structureKey'=v_target::text) end;
    v_total:=public.action_organizational_participant_total(v_relations);
    v_target_ordinal:=v_target_count;
    select * into v_forecast from public.action_attendance_entries
      where action_id=p_action_id and planning_structure_key=v_target and planning_slot_ordinal=v_target_count
      for update;
    if found then
      if v_forecast.is_planned_slot then
        -- Keep the retired placeholder and its audit history, but free its unique ordinal for the moved identity.
        v_forecast_before:=to_jsonb(v_forecast);
        update public.action_attendance_entries set planning_slot_ordinal=null,
          deleted_at=coalesce(deleted_at,now()),deleted_by=coalesce(deleted_by,'system:structure-assignment'),
          revision=revision+1,updated_at=now(),updated_by='system:structure-assignment'
          where id=v_forecast.id returning * into v_forecast;
        insert into public.action_attendance_entry_audit(action_id,entry_id,actor_id,request_id,operation,before_value,after_value)
          values(p_action_id,v_forecast.id,'system:structure-assignment',gen_random_uuid(),'planned_slots_sync',v_forecast_before,to_jsonb(v_forecast));
      else
        -- Another identified row already owns that ordinal; preserve it and keep the moved row unnumbered.
        v_target_ordinal:=null;
      end if;
    end if;
    update public.action_attendance_entries set planning_structure_key=v_target,planning_slot_ordinal=v_target_ordinal,
      is_planned_slot=false,revision=revision+1,updated_at=now(),updated_by=p_actor_clerk_id
      where id=p_entry_id returning * into v_entry;
    -- Assign the ordinal before this trigger runs so synchronization cannot create or revive a duplicate slot.
    update public.actions set preparation_data=jsonb_set(coalesce(preparation_data,'{}'::jsonb),'{organizationalRelations}',v_relations,true),volunteers_count=v_total where id=p_action_id;
  end if;
  v_result:=to_jsonb(v_entry);
  insert into public.action_attendance_entry_audit(action_id,entry_id,actor_id,request_id,operation,before_value,after_value)
    values(p_action_id,p_entry_id,p_actor_clerk_id,p_request_id,'structure_assign',v_before,v_result);
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.assign_action_attendance_structure(p_action_id uuid, p_actor_clerk_id text, p_request_id uuid, p_entry_id uuid, p_expected_revision integer, p_structure_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_action public.actions%rowtype;
  v_entry public.action_attendance_entries%rowtype;
  v_before jsonb;
  v_result jsonb;
  v_existing_actor text;
  v_existing_operation text;
  v_is_valid boolean;
begin
  if p_actor_clerk_id is null or btrim(p_actor_clerk_id)='' or p_request_id is null or p_expected_revision is null then
    raise exception 'input_invalid' using errcode='22023';
  end if;
  select * into v_action from public.actions where id=p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode='P0002'; end if;
  select after_value,actor_id,operation into v_result,v_existing_actor,v_existing_operation
  from public.action_attendance_entry_audit where action_id=p_action_id and request_id=p_request_id;
  if found then
    if v_existing_actor<>p_actor_clerk_id or v_existing_operation<>'structure_assign' then raise exception 'idempotency_key_reused' using errcode='22023'; end if;
    return v_result;
  end if;
  select * into v_entry from public.action_attendance_entries where action_id=p_action_id and id=p_entry_id for update;
  if not found or v_entry.deleted_at is not null then raise exception 'entry_not_found' using errcode='P0002'; end if;
  if v_entry.revision<>p_expected_revision then raise exception 'revision_conflict' using errcode = 'PT409'; end if;
  if p_structure_key is not null then
    v_is_valid:=p_structure_key in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000002'::uuid)
      or exists(select 1 from jsonb_array_elements(case
        when jsonb_typeof(v_action.preparation_data #> '{organizationalRelations,coorganizers}')='array'
          then v_action.preparation_data #> '{organizationalRelations,coorganizers}'
        else '[]'::jsonb end) s
        where s->>'structureKey'=p_structure_key::text and nullif(btrim(s->>'name'),'') is not null);
    if not coalesce(v_is_valid,false) then raise exception 'structure_not_declared' using errcode='22023'; end if;
  end if;
  v_before:=to_jsonb(v_entry);
  update public.action_attendance_entries set planning_structure_key=p_structure_key,
    planning_slot_ordinal=null,is_planned_slot=false,revision=revision+1,updated_at=now(),updated_by=p_actor_clerk_id
  where id=p_entry_id returning * into v_entry;
  v_result:=to_jsonb(v_entry);
  insert into public.action_attendance_entry_audit(action_id,entry_id,actor_id,request_id,operation,before_value,after_value)
    values(p_action_id,p_entry_id,p_actor_clerk_id,p_request_id,'structure_assign',v_before,v_result);
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.consolidate_spogomi_event_to_action(p_event_id uuid, p_consolidation_key text, p_source_hash text, p_projection_version text, p_mappings jsonb, p_projection jsonb, p_published_by_clerk_id text)
 RETURNS spogomi_action_consolidations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_action public.actions%rowtype;
  v_existing public.spogomi_action_consolidations%rowtype;
  v_revision integer;
  v_expected_participants integer;
  v_preparation jsonb;
  v_route jsonb;
  v_organizer jsonb;
begin
  -- PURPOSE: atomically publish one complete environmental projection.
  -- AUTHORIZATION_BOUNDARY: service_role-only RPC, called after organizer AuthZ.
  -- IDEMPOTENCY: the current source hash is a no-op; historical hashes create a new revision.
  -- ATOMICITY: source locks, action replacement and history share one transaction.
  -- FAILURE_BEHAVIOR: stale snapshots and unresolved mandatory data abort before mutation.
  if coalesce(auth.role(), '') <> 'service_role'
     or p_event_id is null or p_consolidation_key is null
     or p_source_hash is null or p_source_hash !~ '^[0-9a-f]{64}$'
     or p_projection_version is null or p_published_by_clerk_id is null
     or coalesce(p_projection ->> 'readyForPublication', 'false') <> 'true' then
    raise exception using errcode = '22023', message = 'Invalid or incomplete SPOGOMI consolidation';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_event_id::text, 0));
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI event not found'; end if;
  if v_event.state in ('draft', 'registration_open', 'cancelled', 'archived') then
    raise exception using errcode = '23514', message = 'The SPOGOMI event is not eligible for environmental consolidation';
  end if;
  if v_event.environmental_mapping_version <> p_projection_version then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI environmental mapping version changed';
  end if;

  select * into v_action from public.actions where id = v_event.action_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'Target CleanMyMap action not found'; end if;
  perform 1 from public.spogomi_category_rules where event_id = p_event_id for update;
  perform 1 from public.spogomi_environment_category_mappings where event_id = p_event_id and mapping_version = v_event.environmental_mapping_version for update;
  perform 1 from public.spogomi_teams where event_id = p_event_id for update;
  perform 1 from public.spogomi_result_submissions where event_id = p_event_id for update;
  perform 1 from public.spogomi_result_items where event_id = p_event_id for update;
  perform 1 from public.spogomi_participants where event_id = p_event_id for update;
  perform 1 from public.spogomi_event_routes where event_id = p_event_id for update;
  perform 1 from public.spogomi_team_closure_decisions where event_id = p_event_id and is_current for update;

  if jsonb_typeof(coalesce(p_projection -> 'sourceSubmissionIds', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_projection -> 'sourceSubmissionIds', '[]'::jsonb)) <> (
       select count(*) from public.spogomi_teams t
       left join public.spogomi_team_closure_decisions d on d.team_id = t.id and d.event_id = t.event_id and d.division_id = t.division_id and d.is_current
       where t.event_id = p_event_id and coalesce(d.environmental_eligibility, case when t.certified_submission_id is not null then 'eligible' else 'unknown' end) = 'eligible'
     ) then
    raise exception using errcode = 'PT409', message = 'The current SPOGOMI environmental source set changed';
  end if;
  if exists (
    select 1 from public.spogomi_teams t
    left join public.spogomi_team_closure_decisions d on d.team_id = t.id and d.event_id = t.event_id and d.division_id = t.division_id and d.is_current
    left join public.spogomi_result_submissions rs on rs.id = t.certified_submission_id and rs.event_id = t.event_id and rs.division_id = t.division_id
    where t.event_id = p_event_id
      and coalesce(d.environmental_eligibility, case when t.certified_submission_id is not null then 'eligible' else 'unknown' end) = 'eligible'
      and (t.certified_submission_id is null or rs.status <> 'certified')
  ) then raise exception using errcode = '23514', message = 'Every environmentally eligible SPOGOMI team must have a current certified submission'; end if;
  if exists (
    select 1 from public.spogomi_teams t
    left join public.spogomi_team_closure_decisions d on d.team_id = t.id and d.event_id = t.event_id and d.division_id = t.division_id and d.is_current
    where t.event_id = p_event_id and coalesce(d.environmental_eligibility, case when t.certified_submission_id is not null then 'eligible' else 'unknown' end) = 'unknown'
  ) then raise exception using errcode = '23514', message = 'Every team without a certified result needs an explicit absence or contest decision'; end if;
  if not public.spogomi_closure_decisions_match(p_event_id, p_projection) then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI closure decision set changed since the preview';
  end if;
  v_expected_participants := coalesce((p_projection ->> 'participantsPresent')::integer, -1);
  if v_expected_participants <> (select count(*)::integer from public.spogomi_participants where event_id = p_event_id and registration_status = 'registered' and attendance_status = 'present') then
    raise exception using errcode = 'PT409', message = 'The current SPOGOMI attendance set changed';
  end if;
  if not public.spogomi_consolidation_sources_match(p_event_id, p_projection) then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI source snapshot changed since the preview';
  end if;

  select * into v_existing from public.spogomi_action_consolidations where event_id = p_event_id and is_current for update;
  if found and v_existing.source_hash = p_source_hash then
    if (v_existing.projection - 'sourceSnapshot') = (p_projection - 'sourceSnapshot') and v_action.spogomi_projection_source_hash = p_source_hash and v_action.spogomi_projection_version = p_projection_version then return v_existing; end if;
    raise exception using errcode = 'PT409', message = 'The active SPOGOMI projection does not match the requested source hash';
  end if;

  insert into public.spogomi_environment_category_mappings (event_id, category_rule_id, mapping_version, category_code, environmental_category_slug, source_field, source_unit, target_unit, unit_factor_to_target, counts_toward_total, is_megots, mapping_status, exclusion_reason)
  select p_event_id, m.category_rule_id, p_projection_version, m.category_code, m.environmental_category_slug, m.source_field, m.source_unit, m.target_unit, m.unit_factor_to_target, m.counts_toward_total, m.is_megots, m.mapping_status, m.exclusion_reason
  from jsonb_to_recordset(coalesce(p_mappings, '[]'::jsonb)) as m(category_rule_id uuid, category_code text, environmental_category_slug text, source_field text, source_unit text, target_unit text, unit_factor_to_target numeric, counts_toward_total boolean, is_megots boolean, mapping_status text, exclusion_reason text)
  on conflict (event_id, mapping_version, category_rule_id) do update set category_code = excluded.category_code, environmental_category_slug = excluded.environmental_category_slug, source_field = excluded.source_field, source_unit = excluded.source_unit, target_unit = excluded.target_unit, unit_factor_to_target = excluded.unit_factor_to_target, counts_toward_total = excluded.counts_toward_total, is_megots = excluded.is_megots, mapping_status = excluded.mapping_status, exclusion_reason = excluded.exclusion_reason, updated_at = now();

  select coalesce(max(projection_revision), 0) + 1 into v_revision from public.spogomi_action_consolidations where event_id = p_event_id;
  update public.spogomi_action_consolidations set is_current = false, status = 'superseded', updated_at = now() where event_id = p_event_id and is_current;
  v_preparation := coalesce(v_action.preparation_data, '{}'::jsonb) || jsonb_build_object('spogomiConsolidation', coalesce(p_projection -> 'consolidation', '{}'::jsonb) || jsonb_build_object('projectionRevision', v_revision));
  v_route := p_projection -> 'officialRoute';
  if v_route is not null and jsonb_typeof(v_route) = 'object' then v_preparation := v_preparation || jsonb_build_object('spogomiOfficialReference', v_route); else v_preparation := v_preparation - 'spogomiOfficialReference'; end if;
  v_organizer := p_projection -> 'organizer';
  update public.actions set waste_kg = nullif(p_projection #>> '{action,wasteKg}', '')::numeric, cigarette_butts = nullif(p_projection #>> '{action,cigaretteButts}', '')::integer, volunteers_count = nullif(p_projection #>> '{action,volunteersCount}', '')::integer, spogomi_total_mass_grams = nullif(p_projection #>> '{totalWasteMassGrams}', '')::numeric, spogomi_megots_mass_grams = nullif(p_projection #>> '{cigaretteButtsMassGrams}', '')::numeric, spogomi_megots_count = nullif(p_projection #>> '{cigaretteButtsCount}', '')::bigint, spogomi_projection_source_hash = p_source_hash, spogomi_projection_version = p_projection_version, action_date = (v_event.starts_at at time zone coalesce(nullif(btrim(v_event.official_timezone), ''), 'Europe/Paris'))::date, location_label = v_event.location_label, event_start_time = v_event.starts_at, event_end_time = v_event.ends_at, organizer_type = case when v_organizer is null or jsonb_typeof(v_organizer) <> 'object' then v_action.organizer_type else 'association' end, organizer_id = case when v_organizer is null or jsonb_typeof(v_organizer) <> 'object' then v_action.organizer_id else v_organizer ->> 'id' end, organizer_name = case when v_organizer is null or jsonb_typeof(v_organizer) <> 'object' then v_action.organizer_name else v_organizer ->> 'name' end, derived_geometry_kind = case when v_route is not null and jsonb_typeof(v_route) = 'object' then 'polyline' else null end, derived_geometry_geojson = case when v_route is not null and jsonb_typeof(v_route) = 'object' then (v_route -> 'geometryGeojson')::text else null end, geometry_source = case when v_route is not null and jsonb_typeof(v_route) = 'object' then 'reference' else null end, preparation_data = v_preparation where id = v_event.action_id;
  insert into public.spogomi_action_consolidations (event_id, action_id, consolidation_key, projection_version, projection_revision, source_hash, mapping_version, status, is_current, teams_included, participants_present, source_submission_ids, projection, published_by_clerk_id) values (p_event_id, v_event.action_id, p_consolidation_key, p_projection_version, v_revision, p_source_hash, p_projection_version, 'published', true, (p_projection ->> 'teamsIncluded')::integer, (p_projection ->> 'participantsPresent')::integer, coalesce(p_projection -> 'sourceSubmissionIds', '[]'::jsonb), p_projection, p_published_by_clerk_id) returning * into v_existing;
  update public.spogomi_events set state = 'certified', updated_at = now() where id = p_event_id;
  return v_existing;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_action_with_relations_legacy(p_action jsonb, p_organizers jsonb, p_registrations jsonb, p_creator_id text, p_client_request_id text DEFAULT NULL::text, p_client_request_fingerprint text DEFAULT NULL::text, p_organizer_required boolean DEFAULT true)
 RETURNS TABLE(action_id uuid, replayed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
#variable_conflict use_column
declare
  v_action_id uuid;
  v_replayed boolean := false;
  v_existing_fingerprint text;
begin
  if nullif(trim(p_creator_id), '') is null then
    raise exception 'action_creation_creator_required' using errcode = '22023';
  end if;
  if p_action->>'created_by_clerk_id' is distinct from p_creator_id then
    raise exception 'action_creation_creator_mismatch' using errcode = '42501';
  end if;
  if p_action->>'client_request_id' is distinct from p_client_request_id then
    raise exception 'action_creation_request_key_mismatch' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p_organizers), 'null') <> 'array'
     or coalesce(jsonb_typeof(p_registrations), 'null') <> 'array' then
    raise exception 'action_creation_relations_must_be_arrays' using errcode = '22023';
  end if;
  if p_organizer_required and jsonb_array_length(p_organizers) = 0 then
    raise exception 'action_creation_organizer_required' using errcode = '23514';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_organizers) as item
    where nullif(trim(item->>'organizer_clerk_id'), '') is null
       or nullif(trim(item->>'organizer_label'), '') is null
  ) then
    raise exception 'action_creation_organizer_invalid' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_registrations) as item
    where nullif(trim(item->>'user_id'), '') is null
  ) then
    raise exception 'action_creation_registration_invalid' using errcode = '22023';
  end if;
  if coalesce(p_action->>'access_mode', 'public') = 'invite_link'
     and (coalesce(p_action->>'action_phase', 'post_action_complete') <> 'pre_action'
       or coalesce(p_action->>'record_type', 'action') <> 'action') then
    raise exception 'action_creation_private_mode_requires_pre_action' using errcode = '22023';
  end if;

  if (p_action->>'action_context' is null)
     is distinct from (p_action->>'action_context_source' is null) then
    raise exception 'action_creation_context_pair_invalid' using errcode = '22023';
  end if;
  if p_action->>'action_context' is not null
     and p_action->>'action_context' not in ('citizen', 'company', 'school') then
    raise exception 'action_creation_context_invalid' using errcode = '22023';
  end if;
  if p_action->>'action_context_source' is not null
     and p_action->>'action_context_source' not in ('explicit', 'automatic_children_ratio') then
    raise exception 'action_creation_context_source_invalid' using errcode = '22023';
  end if;
  if p_action->>'action_context_source' = 'automatic_children_ratio'
     and p_action->>'action_context' not in ('citizen', 'school') then
    raise exception 'action_creation_automatic_context_invalid' using errcode = '22023';
  end if;
  if p_action->>'school_context_confirmed' is not null
     and lower(p_action->>'school_context_confirmed') <> 'true' then
    raise exception 'action_creation_school_confirmation_invalid' using errcode = '22023';
  end if;
  if p_action->>'action_context' = 'school'
     and p_action->>'action_context_source' = 'explicit'
     and lower(coalesce(p_action->>'school_context_confirmed', 'false')) <> 'true' then
    raise exception 'action_creation_school_confirmation_required' using errcode = '42501';
  end if;
  if p_action->>'school_context_confirmed' = 'true'
     and (
       p_action->>'action_context' <> 'school'
       or p_action->>'action_context_source' <> 'explicit'
       or nullif(trim(p_action->>'school_context_confirmed_by_clerk_id'), '') is distinct from trim(p_creator_id)
       or nullif(trim(p_action->>'school_context_confirmed_at'), '') is null
     ) then
    raise exception 'action_creation_school_confirmation_provenance_invalid' using errcode = '42501';
  end if;
  if p_action->>'school_context_confirmed_by_clerk_id' is not null
     and nullif(trim(p_action->>'school_context_confirmed_by_clerk_id'), '') is distinct from trim(p_creator_id) then
    raise exception 'action_creation_school_confirmation_actor_mismatch' using errcode = '42501';
  end if;
  if p_action->>'school_context_confirmed_at' is not null
     and lower(coalesce(p_action->>'school_context_confirmed', 'false')) <> 'true' then
    raise exception 'action_creation_school_confirmation_trace_invalid' using errcode = '22023';
  end if;

  if p_action->>'volunteers_count' is not null and (
    p_action->>'volunteers_count' !~ '^[0-9]+$'
    or (p_action->>'volunteers_count')::integer not between 0 and 500
  ) then
    raise exception 'action_creation_volunteer_total_invalid' using errcode = '22023';
  end if;
  if (
    p_action->>'children_count' is not null
    or p_action->>'adult_count' is not null
    or p_action->>'retired_count' is not null
    or coalesce(p_action->>'action_phase', 'post_action_complete') <> 'pre_action'
  ) and (
    p_action->>'volunteers_count' is null
    or (p_action->>'volunteers_count')::integer < 1
  ) then
    raise exception 'action_creation_volunteer_total_invalid' using errcode = '22023';
  end if;
  if (p_action->>'children_count' is not null and p_action->>'children_count' !~ '^[0-9]+$')
     or (p_action->>'adult_count' is not null and p_action->>'adult_count' !~ '^[0-9]+$')
     or (p_action->>'retired_count' is not null and p_action->>'retired_count' !~ '^[0-9]+$') then
    raise exception 'action_creation_volunteer_composition_invalid' using errcode = '22023';
  end if;
  if coalesce((p_action->>'children_count')::integer, 0)
     + coalesce((p_action->>'adult_count')::integer, 0)
     + coalesce((p_action->>'retired_count')::integer, 0)
     > (p_action->>'volunteers_count')::integer then
    raise exception 'action_creation_volunteer_composition_invalid' using errcode = '22023';
  end if;
  if (p_action->>'children_count' is not null and (p_action->>'children_count')::integer not between 0 and 500)
     or (p_action->>'adult_count' is not null and (p_action->>'adult_count')::integer not between 0 and 500)
     or (p_action->>'retired_count' is not null and (p_action->>'retired_count')::integer not between 0 and 500) then
    raise exception 'action_creation_volunteer_composition_invalid' using errcode = '22023';
  end if;

  insert into public.actions (
    created_by_clerk_id, actor_name, organizer_type, organizer_id, organizer_name,
    action_context, action_context_source, school_context_confirmed,
    school_context_confirmed_at, school_context_confirmed_by_clerk_id,
    action_date, location_label, department_code, department_name, latitude, longitude,
    derived_geometry_kind, derived_geometry_geojson, geometry_confidence, geometry_source,
    waste_kg, cigarette_butts, volunteers_count, children_count, adult_count, retired_count,
    duration_minutes, event_start_time, event_end_time, published_at, preparation_data, notes,
    status, action_phase, access_mode, client_request_id, client_request_fingerprint
  ) values (
    p_action->>'created_by_clerk_id', p_action->>'actor_name', p_action->>'organizer_type',
    p_action->>'organizer_id', p_action->>'organizer_name',
    p_action->>'action_context', p_action->>'action_context_source',
    nullif(p_action->>'school_context_confirmed', '')::boolean,
    nullif(p_action->>'school_context_confirmed_at', '')::timestamptz,
    nullif(p_action->>'school_context_confirmed_by_clerk_id', ''),
    (p_action->>'action_date')::date, p_action->>'location_label',
    p_action->>'department_code', p_action->>'department_name',
    nullif(p_action->>'latitude', '')::double precision, nullif(p_action->>'longitude', '')::double precision,
    p_action->>'derived_geometry_kind', p_action->>'derived_geometry_geojson',
    nullif(p_action->>'geometry_confidence', '')::double precision, p_action->>'geometry_source',
    nullif(p_action->>'waste_kg', '')::numeric, nullif(p_action->>'cigarette_butts', '')::integer,
    nullif(p_action->>'volunteers_count', '')::integer,
    nullif(p_action->>'children_count', '')::integer,
    nullif(p_action->>'adult_count', '')::integer,
    nullif(p_action->>'retired_count', '')::integer,
    nullif(p_action->>'duration_minutes', '')::integer,
    nullif(p_action->>'event_start_time', '')::time, nullif(p_action->>'event_end_time', '')::time,
    nullif(p_action->>'published_at', '')::timestamptz, coalesce(p_action->'preparation_data', '{}'::jsonb),
    p_action->>'notes', coalesce(p_action->>'status', 'pending'),
    coalesce(p_action->>'action_phase', 'post_action_complete'),
    coalesce(p_action->>'access_mode', 'public'), p_client_request_id, p_client_request_fingerprint
  )
  on conflict (created_by_clerk_id, client_request_id)
    where client_request_id is not null
    do nothing
  returning id into v_action_id;

  if v_action_id is null then
    select a.id, a.client_request_fingerprint
      into v_action_id, v_existing_fingerprint
      from public.actions a
     where a.created_by_clerk_id = p_creator_id
       and a.client_request_id = p_client_request_id
     for update;
    if v_action_id is null then
      raise exception 'action_creation_retry_target_missing' using errcode = 'PT409';
    end if;
    if v_existing_fingerprint is not null
       and v_existing_fingerprint is distinct from p_client_request_fingerprint then
      raise exception 'action_creation_idempotency_conflict' using errcode = '23505';
    end if;
    if v_existing_fingerprint is null then
      update public.actions
         set client_request_fingerprint = p_client_request_fingerprint
       where id = v_action_id;
    end if;
    v_replayed := true;
  end if;

  insert into public.action_organizers (
    action_id, organizer_clerk_id, organizer_label, organizer_handle, is_primary
  )
  select v_action_id, item->>'organizer_clerk_id', item->>'organizer_label',
    item->>'organizer_handle', coalesce((item->>'is_primary')::boolean, false)
  from jsonb_array_elements(p_organizers) as item
  on conflict (action_id, organizer_clerk_id) do nothing;

  insert into public.action_registrations (
    action_id, user_id, registered_at, registration_status, registration_source
  )
  select v_action_id, item->>'user_id',
    coalesce(nullif(item->>'registered_at', '')::timestamptz, timezone('utc', now())),
    coalesce(item->>'registration_status', 'pending'),
    coalesce(item->>'registration_source', 'group_form')
  from jsonb_array_elements(p_registrations) as item
  on conflict (action_id, user_id) do nothing;

  if p_organizer_required and (
    select count(*) from public.action_organizers o where o.action_id = v_action_id
  ) < jsonb_array_length(p_organizers) then
    raise exception 'action_creation_organizers_incomplete' using errcode = 'PT409';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_registrations) as item
    where not exists (
      select 1 from public.action_registrations r
       where r.action_id = v_action_id and r.user_id = item->>'user_id'
    )
  ) then
    raise exception 'action_creation_registrations_incomplete' using errcode = 'PT409';
  end if;

  return query select v_action_id, v_replayed;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_spogomi_admission_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if old.status in ('approved', 'rejected', 'cancelled') then
    if new.status is distinct from old.status then
      raise exception using errcode = 'PT409', message = 'spogomi_admission_transition_not_allowed';
    end if;
    if (to_jsonb(old) - 'updated_at') is distinct from (to_jsonb(new) - 'updated_at') then
      raise exception using errcode = 'PT409', message = 'spogomi_admission_terminal_immutable';
    end if;
    return old;
  end if;

  if not public.spogomi_admission_transition_allowed(old.status, new.status) then
    raise exception using errcode = 'PT409', message = 'spogomi_admission_transition_not_allowed';
  end if;
  if new.status = 'approved' and new.request_kind in ('registration', 'team_join')
     and not exists (
       select 1 from public.spogomi_participants participant
        where participant.id = new.matched_participant_id
          and participant.event_id = new.event_id
          and participant.clerk_id = new.requester_clerk_id
          and participant.account_link_status = 'verified'
          and participant.registration_status = 'registered'
     ) then
    raise exception using errcode = '42501', message = 'spogomi_admission_approval_requires_verified_participant';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.link_action_attendance_entry_and_reconcile_coorganizer(p_action_id uuid, p_actor_clerk_id text, p_active_role text, p_request_id uuid, p_entry_id uuid, p_clerk_user_id text, p_expected_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_action public.actions;
  v_entry public.action_attendance_entries;
  v_entry_result jsonb;
  v_prior public.action_attendance_entry_audit;
  v_organizer_request_id uuid;
  v_organizer_result jsonb;
  v_has_forecast_coorganizer boolean;
begin
  if p_action_id is null or nullif(btrim(p_actor_clerk_id), '') is null or p_request_id is null
     or p_entry_id is null or nullif(btrim(p_clerk_user_id), '') is null or p_expected_revision is null then
    raise exception 'input_invalid' using errcode = '22023';
  end if;
  select * into v_action from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;
  if coalesce(p_active_role, '') not in ('admin', 'max')
     and v_action.created_by_clerk_id is distinct from btrim(p_actor_clerk_id)
     and not exists (select 1 from public.action_organizers
       where action_id = p_action_id and organizer_clerk_id = btrim(p_actor_clerk_id)) then
    raise exception 'action_organizer_mutation_forbidden' using errcode = '42501';
  end if;

  select * into v_entry from public.action_attendance_entries
   where action_id = p_action_id and id = p_entry_id and deleted_at is null for update;
  if not found then raise exception 'action_attendance_entry_not_found' using errcode = 'P0002'; end if;
  select * into v_prior from public.action_attendance_entry_audit
   where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_prior.actor_id <> btrim(p_actor_clerk_id) or v_prior.entry_id <> p_entry_id
       or v_prior.operation <> 'link' or v_prior.after_value->>'clerk_user_id' <> btrim(p_clerk_user_id)
       or v_prior.before_value->>'revision' <> p_expected_revision::text then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    v_organizer_request_id := md5(p_request_id::text || ':attendance-link-coorganizer:' || p_entry_id::text)::uuid;
    select jsonb_build_object('actionId', p_action_id, 'organizerId', target_clerk_id,
      'isOrganizer', coalesce(after_value->'organizer', '{}'::jsonb) <> '{}'::jsonb, 'alreadyProcessed', true)
      into v_organizer_result from public.action_organizer_mutation_audit
     where action_id = p_action_id and request_id = v_organizer_request_id;
    return jsonb_build_object('entry', v_prior.after_value,
      'organizerMutation', v_organizer_result, 'alreadyProcessed', true);
  end if;
  if v_entry.clerk_user_id is not null then raise exception 'entry_already_linked' using errcode = '23505'; end if;
  if v_entry.revision <> p_expected_revision then
    raise exception 'action_attendance_entry_revision_conflict' using errcode = 'PT409';
  end if;

  select exists (select 1 from public.action_field_role_assignments
    where action_id = p_action_id and attendance_entry_id = p_entry_id
      and role_code = 'coorganizer' and assignment_status = 'active')
    into v_has_forecast_coorganizer;
  v_entry_result := public.mutate_action_attendance_entry(
    p_action_id, btrim(p_actor_clerk_id), p_request_id, 'link', p_entry_id,
    p_expected_revision, jsonb_build_object('clerk_user_id', btrim(p_clerk_user_id)));
  v_entry := jsonb_populate_record(null::public.action_attendance_entries, v_entry_result);

  if v_has_forecast_coorganizer then
    v_organizer_request_id := md5(p_request_id::text || ':attendance-link-coorganizer:' || p_entry_id::text)::uuid;
    v_organizer_result := public.mutate_action_organizer(
      p_action_id, btrim(p_actor_clerk_id), p_active_role, btrim(p_clerk_user_id),
      coalesce(nullif(btrim(v_entry.display_label), ''), btrim(p_clerk_user_id)),
      v_organizer_request_id, 'grant');
  end if;
  return jsonb_build_object('entry', to_jsonb(v_entry),
    'organizerMutation', v_organizer_result, 'alreadyProcessed', false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.mutate_action_attendance_demographic_batch(p_action_id uuid, p_actor_clerk_id text, p_request_id uuid, p_assignments jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_assignment jsonb;
  v_entry public.action_attendance_entries%rowtype;
  v_before jsonb := '[]'::jsonb;
  v_after jsonb := '[]'::jsonb;
  v_request jsonb;
  v_existing jsonb;
  v_existing_actor text;
  v_existing_operation text;
  v_seen uuid[] := '{}';
  v_entry_id uuid;
  v_category text;
  v_expected_revision integer;
begin
  if p_actor_clerk_id is null or btrim(p_actor_clerk_id) = '' or p_request_id is null
    or p_assignments is null or jsonb_typeof(p_assignments) <> 'array' or jsonb_array_length(p_assignments) not between 1 and 500 then
    raise exception 'input_invalid' using errcode = '22023';
  end if;
  perform 1 from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;
  select after_value, before_value, actor_id, operation into v_existing, v_request, v_existing_actor, v_existing_operation
    from public.action_attendance_entry_audit where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_existing_actor <> p_actor_clerk_id or v_existing_operation <> 'category_set_many' or v_request->'assignments' <> p_assignments then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_existing;
  end if;

  for v_assignment in select value from jsonb_array_elements(p_assignments) order by value->>'entryId' loop
    if coalesce(v_assignment->>'entryId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or coalesce(v_assignment->>'expectedRevision', '') !~ '^[1-9][0-9]*$'
      or coalesce(v_assignment->>'category', '') not in ('child', 'adult', 'retired') then
      raise exception 'input_invalid' using errcode = '22023';
    end if;
    v_entry_id := (v_assignment->>'entryId')::uuid;
    if v_entry_id = any(v_seen) then raise exception 'input_invalid' using errcode = '22023'; end if;
    v_seen := array_append(v_seen, v_entry_id);
    v_expected_revision := (v_assignment->>'expectedRevision')::integer;
    select * into v_entry from public.action_attendance_entries where id = v_entry_id and action_id = p_action_id for update;
    if not found or v_entry.deleted_at is not null then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
    if v_entry.revision <> v_expected_revision then raise exception 'revision_conflict' using errcode = 'PT409'; end if;
    v_before := v_before || jsonb_build_array(to_jsonb(v_entry));
  end loop;

  for v_assignment in select value from jsonb_array_elements(p_assignments) order by value->>'entryId' loop
    v_entry_id := (v_assignment->>'entryId')::uuid;
    v_category := v_assignment->>'category';
    update public.action_attendance_entries set demographic_category = v_category, demographic_category_source = 'organizer',
      revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
     where id = v_entry_id returning * into v_entry;
    v_after := v_after || jsonb_build_array(to_jsonb(v_entry));
  end loop;

  insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
  values (p_action_id, null, p_actor_clerk_id, p_request_id, 'category_set_many',
    jsonb_build_object('assignments', p_assignments, 'entries', v_before), jsonb_build_object('entries', v_after));
  return jsonb_build_object('entries', v_after);
end;
$function$;

CREATE OR REPLACE FUNCTION public.mutate_action_attendance_entry_coorganizer(p_action_id uuid, p_actor_clerk_id text, p_active_role text, p_request_id uuid, p_entry_id uuid, p_is_coorganizer boolean, p_expected_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_action public.actions;
  v_entry public.action_attendance_entries;
  v_prior public.action_attendance_entry_audit;
  v_result jsonb;
  v_before jsonb;
  v_operation text;
begin
  if p_action_id is null or nullif(btrim(p_actor_clerk_id), '') is null or p_request_id is null
     or p_entry_id is null or p_is_coorganizer is null or p_expected_revision is null then
    raise exception 'input_invalid' using errcode = '22023';
  end if;
  select * into v_action from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;
  if coalesce(p_active_role, '') not in ('admin', 'max')
     and v_action.created_by_clerk_id is distinct from btrim(p_actor_clerk_id)
     and not exists (select 1 from public.action_organizers
       where action_id = p_action_id and organizer_clerk_id = btrim(p_actor_clerk_id)) then
    raise exception 'action_organizer_mutation_forbidden' using errcode = '42501';
  end if;
  select * into v_entry from public.action_attendance_entries
   where action_id = p_action_id and id = p_entry_id and deleted_at is null for update;
  if not found then raise exception 'action_attendance_entry_not_found' using errcode = 'P0002'; end if;
  select * into v_prior from public.action_attendance_entry_audit
   where action_id = p_action_id and request_id = p_request_id;
  if found then
    if jsonb_typeof(v_prior.before_value) is distinct from 'object'
       or jsonb_typeof(v_prior.after_value) is distinct from 'object'
       or nullif(v_prior.before_value->>'expectedRevision', '') is null
       or jsonb_typeof(v_prior.after_value #> '{request,isCoorganizer}') is distinct from 'boolean'
       or nullif(v_prior.after_value->>'revision', '') is null
       or v_prior.after_value->>'entryId' is null then
      raise exception 'idempotency_audit_incomplete' using errcode = '22023';
    end if;
    if v_prior.actor_id is distinct from btrim(p_actor_clerk_id)
       or v_prior.entry_id is distinct from p_entry_id
       or v_prior.operation is null
       or v_prior.operation not in ('organizer_set', 'forecast_coorganizer_set')
       or v_prior.before_value->>'expectedRevision' is distinct from p_expected_revision::text
       or v_prior.after_value #> '{request,isCoorganizer}' is distinct from to_jsonb(p_is_coorganizer) then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_prior.after_value || jsonb_build_object('alreadyProcessed', true);
  end if;

  if v_entry.revision <> p_expected_revision then
    raise exception 'action_attendance_entry_revision_conflict' using errcode = 'PT409';
  end if;
  if v_entry.clerk_user_id is null then
    if v_action.action_phase <> 'pre_action' or v_action.status not in ('pending', 'approved') then
      raise exception 'action_field_role_lifecycle_closed' using errcode = 'P0001';
    end if;
    v_result := public.set_action_attendance_entry_forecast_coorganizer(
      p_action_id, btrim(p_actor_clerk_id), p_active_role, p_request_id, p_entry_id,
      p_is_coorganizer, p_expected_revision);
    update public.action_attendance_entry_audit
       set after_value = after_value || jsonb_build_object('request', jsonb_build_object('isCoorganizer', p_is_coorganizer))
     where action_id = p_action_id and request_id = p_request_id and operation = 'forecast_coorganizer_set';
    update public.action_attendance_entry_audit
       set before_value = before_value || jsonb_build_object('expectedRevision', p_expected_revision)
     where action_id = p_action_id and request_id = p_request_id and operation = 'forecast_coorganizer_set';
    return v_result || jsonb_build_object('alreadyProcessed', false);
  end if;

  v_before := to_jsonb(v_entry);
  v_operation := case when p_is_coorganizer then 'grant' else 'revoke' end;
  v_result := public.mutate_action_organizer(
    p_action_id, btrim(p_actor_clerk_id), p_active_role, v_entry.clerk_user_id,
    coalesce(nullif(btrim(v_entry.display_label), ''), v_entry.clerk_user_id), p_request_id, v_operation);
  update public.action_attendance_entries set revision = revision + 1,
    updated_at = timezone('utc', now()), updated_by = btrim(p_actor_clerk_id)
   where action_id = p_action_id and id = p_entry_id returning * into v_entry;
  update public.action_organizer_mutation_audit set attendance_entry_id = p_entry_id,
    expected_revision = p_expected_revision, requested_is_organizer = p_is_coorganizer
   where action_id = p_action_id and request_id = p_request_id;
  insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
  values (p_action_id, p_entry_id, btrim(p_actor_clerk_id), p_request_id, 'organizer_set',
    jsonb_build_object('entry', v_before, 'expectedRevision', p_expected_revision),
    v_result || jsonb_build_object('entryId', p_entry_id, 'revision', v_entry.revision,
      'request', jsonb_build_object('isCoorganizer', p_is_coorganizer)));
  return v_result || jsonb_build_object('entryId', p_entry_id, 'revision', v_entry.revision, 'alreadyProcessed', false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.mutate_action_attendance_entry(p_action_id uuid, p_actor_clerk_id text, p_request_id uuid, p_operation text, p_entry_id uuid, p_expected_revision integer, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_entry public.action_attendance_entries%rowtype;
  v_before jsonb;
  v_result jsonb;
  v_start_at timestamptz;
  v_label text;
  v_clerk text;
  v_existing_actor text;
  v_existing_operation text;
  v_category text;
  v_category_source text;
  v_organizer_type text;
begin
  if p_actor_clerk_id is null or btrim(p_actor_clerk_id) = '' or p_request_id is null then
    raise exception 'input_invalid' using errcode = '22023';
  end if;
  select a.event_start_at, a.organizer_type into v_start_at, v_organizer_type from public.actions a where a.id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;

  select after_value, actor_id, operation into v_result, v_existing_actor, v_existing_operation
    from public.action_attendance_entry_audit where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_existing_actor <> p_actor_clerk_id or v_existing_operation <> p_operation then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_result;
  end if;

  if p_operation = 'add' then
    v_label := btrim(regexp_replace(normalize(coalesce(p_payload->>'display_label', ''), NFC), '[[:space:]]+', ' ', 'g'));
    v_clerk := nullif(btrim(p_payload->>'clerk_user_id'), '');
    if coalesce(p_payload->>'attendance_status', 'unknown') not in ('unknown', 'present') then
      raise exception 'input_invalid' using errcode = '22023';
    end if;
    if p_payload->>'attendance_status' = 'present' and (v_start_at is null or now() < v_start_at) then
      raise exception 'attendance_before_start' using errcode = 'P0001';
    end if;
    if length(v_label) not between 1 and 160 then raise exception 'input_invalid' using errcode = '22023'; end if;
    v_category := nullif(p_payload->>'demographic_category', '');
    if v_category is not null and v_category not in ('child','adult','retired') then raise exception 'input_invalid' using errcode = '22023'; end if;
    v_category_source := case when v_category is null then 'forecast_default' else 'organizer' end;
    if v_category is null and v_clerk is not null and exists (
      select 1 from public.action_attendance_demographic_share_consents c
      where c.action_id=p_action_id and c.user_id=v_clerk and c.consented_at is not null and c.revoked_at is null
    ) then
      select p.demographic_category into v_category from public.private_profile_demographic_preferences p where p.user_id=v_clerk;
      if v_category is not null then v_category_source := 'account_preference'; end if;
    end if;
    v_category := coalesce(v_category, case when v_organizer_type='school' then 'child' else 'adult' end);
    if v_clerk is not null then
      select * into v_entry from public.action_attendance_entries
       where action_id = p_action_id and clerk_user_id = v_clerk for update;
      if found then
        if v_entry.deleted_at is null then raise exception 'entry_already_linked' using errcode = '23505'; end if;
        v_before := to_jsonb(v_entry);
        update public.action_attendance_entries set display_label = v_label, provenance = 'organizer_link',
          attendance_status = 'unknown', observed_at = null, deleted_at = null, deleted_by = null,
          demographic_category = case when v_entry.demographic_category_source = 'organizer' and v_entry.demographic_category is not null then v_entry.demographic_category else v_category end,
          demographic_category_source = case when v_entry.demographic_category_source = 'organizer' and v_entry.demographic_category is not null then 'organizer' else v_category_source end,
          revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
         where id = v_entry.id returning * into v_entry;
      else
        insert into public.action_attendance_entries(action_id, display_label, clerk_user_id, provenance, attendance_status, observed_at, created_by, updated_by, demographic_category, demographic_category_source)
        values (p_action_id, v_label, v_clerk, 'organizer_link', coalesce(p_payload->>'attendance_status', 'unknown'),
          case when p_payload->>'attendance_status' = 'present' then now() else null end, p_actor_clerk_id, p_actor_clerk_id, v_category, v_category_source)
        returning * into v_entry;
      end if;
    else
      insert into public.action_attendance_entries(action_id, display_label, provenance, attendance_status, observed_at, created_by, updated_by, demographic_category, demographic_category_source)
      values (p_action_id, v_label, 'organizer_entry', coalesce(p_payload->>'attendance_status', 'unknown'),
        case when p_payload->>'attendance_status' = 'present' then now() else null end, p_actor_clerk_id, p_actor_clerk_id, v_category, v_category_source)
      returning * into v_entry;
    end if;
  else
    select * into v_entry from public.action_attendance_entries
     where id = p_entry_id and action_id = p_action_id for update;
    if not found or v_entry.deleted_at is not null then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
    v_before := to_jsonb(v_entry);
    if v_entry.revision <> p_expected_revision then raise exception 'revision_conflict' using errcode = 'PT409'; end if;
    if p_operation = 'rename' then
      v_label := btrim(regexp_replace(normalize(coalesce(p_payload->>'display_label', ''), NFC), '[[:space:]]+', ' ', 'g'));
      if length(v_label) not between 1 and 160 then raise exception 'input_invalid' using errcode = '22023'; end if;
      update public.action_attendance_entries set display_label = v_label, revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id returning * into v_entry;
    elsif p_operation = 'link' then
      v_clerk := nullif(btrim(p_payload->>'clerk_user_id'), '');
      if v_clerk is null then raise exception 'input_invalid' using errcode = '22023'; end if;
      v_category := case when v_organizer_type='school' then 'child' else 'adult' end;
      v_category_source := 'forecast_default';
      if exists (select 1 from public.action_attendance_demographic_share_consents c where c.action_id=p_action_id and c.user_id=v_clerk and c.consented_at is not null and c.revoked_at is null) then
        select p.demographic_category into v_category from public.private_profile_demographic_preferences p where p.user_id=v_clerk;
        if v_category is not null then v_category_source := 'account_preference'; end if;
      end if;
      update public.action_attendance_entries set clerk_user_id = v_clerk, provenance = 'organizer_link',
        demographic_category = case when demographic_category_source='organizer' and demographic_category is not null then demographic_category else v_category end,
        demographic_category_source = case when demographic_category_source='organizer' and demographic_category is not null then 'organizer' else v_category_source end,
        revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id and clerk_user_id is null returning * into v_entry;
      if not found then raise exception 'entry_already_linked' using errcode = '23505'; end if;
    elsif p_operation = 'delete' then
      update public.action_attendance_entries set deleted_at = coalesce(deleted_at, now()), deleted_by = coalesce(deleted_by, p_actor_clerk_id), revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id returning * into v_entry;
    elsif p_operation = 'mark' then
      if p_payload->>'attendance_status' not in ('present', 'absent', 'unknown') then raise exception 'input_invalid' using errcode = '22023'; end if;
      if p_payload->>'attendance_status' <> 'unknown' and (v_start_at is null or now() < v_start_at) then
        raise exception 'attendance_before_start' using errcode = 'P0001';
      end if;
      update public.action_attendance_entries set attendance_status = p_payload->>'attendance_status',
        observed_at = case when p_payload->>'attendance_status' = 'unknown' then null else now() end,
        revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id returning * into v_entry;
    elsif p_operation = 'category_set' then
      v_category := p_payload->>'demographic_category';
      if coalesce(v_category, '') not in ('child', 'adult', 'retired') then raise exception 'input_invalid' using errcode = '22023'; end if;
      update public.action_attendance_entries set demographic_category = v_category, demographic_category_source = 'organizer',
        revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id returning * into v_entry;
    else
      raise exception 'operation_invalid' using errcode = '22023';
    end if;
  end if;

  v_result := to_jsonb(v_entry);
  insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
  values (p_action_id, v_entry.id, p_actor_clerk_id, p_request_id, p_operation, v_before, v_result);
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.mutate_action_attendance_team_batch(p_action_id uuid, p_actor_clerk_id text, p_request_id uuid, p_assignments jsonb, p_expected_revisions jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_actor text;
  v_operation text;
  v_existing_request jsonb;
  v_request jsonb;
  v_assignments jsonb;
  v_revisions jsonb;
  v_result jsonb;
  v_before jsonb;
  v_after jsonb;
  v_team_ids uuid[] := '{}'::uuid[];
  v_changed_team_ids uuid[] := '{}'::uuid[];
  v_entry public.action_attendance_entries%rowtype;
  v_source_team_id uuid;
  v_target_team_id uuid;
  v_item record;
  v_team record;
  v_expected_revisions jsonb := coalesce(p_expected_revisions, '[]'::jsonb);
begin
  if p_action_id is null or p_actor_clerk_id is null or btrim(p_actor_clerk_id) = ''
    or p_request_id is null or p_assignments is null
    or jsonb_typeof(p_assignments) <> 'array' or jsonb_array_length(p_assignments) not between 1 and 500
    or jsonb_typeof(v_expected_revisions) <> 'array' or jsonb_array_length(v_expected_revisions) > 1000 then
    raise exception 'input_invalid' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_assignments) as assignment(value)
    group by value->>'entryId' having count(*) > 1
  ) then
    raise exception 'input_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_assignments) as assignment(value)
    where coalesce(value->>'entryId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or (value ? 'targetTeamId' and value->>'targetTeamId' is not null
        and value->>'targetTeamId' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')) then
    raise exception 'input_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(v_expected_revisions) as expected(value)
    where coalesce(value->>'teamId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or coalesce(value->>'revision', '') !~ '^[0-9]+$') then
    raise exception 'input_invalid' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('entryId', value->>'entryId',
      'targetTeamId', nullif(value->>'targetTeamId', '')) order by value->>'entryId'), '[]'::jsonb)
    into v_assignments from jsonb_array_elements(p_assignments) as assignment(value);
  select coalesce(jsonb_agg(jsonb_build_object('teamId', value->>'teamId',
      'revision', (value->>'revision')::integer) order by value->>'teamId'), '[]'::jsonb)
    into v_revisions from jsonb_array_elements(v_expected_revisions) as expected(value);
  v_request := jsonb_build_object('assignments', v_assignments, 'expectedRevisions', v_revisions);

  perform 1 from public.actions a where a.id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;
  select after_value, actor_id, operation, after_value->'request'
    into v_result, v_actor, v_operation, v_existing_request
    from public.action_attendance_team_audit where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_actor <> p_actor_clerk_id or v_operation <> 'member_assign_many'
       or v_existing_request is distinct from v_request then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_result;
  end if;

  for v_item in select value from jsonb_array_elements(p_assignments) order by value->>'entryId' loop
    select * into v_entry from public.action_attendance_entries e
     where e.action_id = p_action_id and e.id = (v_item.value->>'entryId')::uuid for update;
    if not found or v_entry.deleted_at is not null then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
    v_target_team_id := nullif(v_item.value->>'targetTeamId', '')::uuid;
    if v_target_team_id is not null and not exists (
      select 1 from public.action_attendance_teams t where t.action_id = p_action_id and t.id = v_target_team_id
    ) then raise exception 'team_not_found' using errcode = 'P0002'; end if;
    select m.team_id into v_source_team_id from public.action_attendance_team_members m
     where m.action_id = p_action_id and m.entry_id = v_entry.id for update;
    if v_source_team_id is distinct from v_target_team_id then
      v_changed_team_ids := array(select distinct x from unnest(v_changed_team_ids || array_remove(array[v_source_team_id, v_target_team_id], null)) as x order by x);
    end if;
  end loop;

  v_team_ids := array(select distinct x from unnest(v_changed_team_ids) as x order by x);
  for v_team in select t.id, t.revision from public.action_attendance_teams t
    where t.action_id = p_action_id and t.id = any(v_team_ids) order by t.id for update
  loop
    if not exists (select 1 from jsonb_array_elements(v_expected_revisions) r
      where r->>'teamId' = v_team.id::text and (r->>'revision')::integer = v_team.revision) then
      raise exception 'revision_conflict' using errcode = 'PT409';
    end if;
  end loop;

  v_before := public.action_attendance_team_snapshot(p_action_id, v_team_ids);
  for v_item in select value from jsonb_array_elements(p_assignments) order by value->>'entryId' loop
    v_target_team_id := nullif(v_item.value->>'targetTeamId', '')::uuid;
    select m.team_id into v_source_team_id from public.action_attendance_team_members m
     where m.action_id = p_action_id and m.entry_id = (v_item.value->>'entryId')::uuid;
    if v_source_team_id is distinct from v_target_team_id then
      if v_source_team_id is not null then
        delete from public.action_attendance_team_members
         where action_id = p_action_id and entry_id = (v_item.value->>'entryId')::uuid;
      end if;
      if v_target_team_id is not null then
        insert into public.action_attendance_team_members(action_id, entry_id, team_id, created_by, updated_by)
          values (p_action_id, (v_item.value->>'entryId')::uuid, v_target_team_id, p_actor_clerk_id, p_actor_clerk_id);
      end if;
    end if;
  end loop;

  update public.action_attendance_teams set revision = revision + 1,
    updated_by = p_actor_clerk_id, updated_at = now()
   where action_id = p_action_id and id = any(v_team_ids);
  v_after := public.action_attendance_team_snapshot(p_action_id, v_team_ids);
  v_result := jsonb_build_object('actionId', p_action_id, 'teams', v_after,
    'alreadyProcessed', false, 'request', v_request);
  insert into public.action_attendance_team_audit(action_id, team_id, actor_id, request_id, operation, before_value, after_value)
    values (p_action_id, null, p_actor_clerk_id, p_request_id, 'member_assign_many', v_before, v_result);
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.mutate_action_attendance_team_composition(p_action_id uuid, p_actor_clerk_id text, p_request_id uuid, p_operation text, p_team_id uuid, p_expected_revisions jsonb, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_action public.actions%rowtype;
  v_relations jsonb;
  v_expected_revisions jsonb:=coalesce(p_expected_revisions,'[]'::jsonb);
  v_existing_actor text;
  v_existing_operation text;
  v_result jsonb;
  v_before jsonb;
  v_after jsonb;
  v_structure_key uuid;
  v_count integer;
  v_team_count integer;
  v_entry_count integer;
  v_index integer;
  v_team_ordinal integer;
  v_team_id uuid;
  v_team_ids uuid[]:='{}'::uuid[];
  v_touched_team_ids uuid[]:='{}'::uuid[];
  v_changed_team_ids uuid[]:='{}'::uuid[];
  v_entry public.action_attendance_entries%rowtype;
  v_before_entry jsonb;
  v_name text;
  v_base_name text;
  v_total integer;
  v_assigned integer:=0;
  v_remainder integer;
  v_first_group integer;
  v_target_team uuid;
  v_current_team uuid;
  v_item record;
  v_team record;
  v_slot public.action_attendance_entries%rowtype;
  v_category text;
  v_category_source text;
begin
  if nullif(btrim(p_actor_clerk_id),'') is null or p_request_id is null
    or p_operation not in ('member_add','auto_distribute')
    or jsonb_typeof(coalesce(p_payload,'{}'::jsonb))<>'object'
    or jsonb_typeof(v_expected_revisions)<>'array' or jsonb_array_length(v_expected_revisions)>1000 then
    raise exception 'input_invalid' using errcode='22023';
  end if;
  select * into v_action from public.actions where id=p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode='P0002'; end if;
  select after_value,actor_id,operation into v_result,v_existing_actor,v_existing_operation from public.action_attendance_team_audit where action_id=p_action_id and request_id=p_request_id;
  if found then
    if v_existing_actor<>p_actor_clerk_id or v_existing_operation<>p_operation then raise exception 'idempotency_key_reused' using errcode='22023'; end if;
    return v_result;
  end if;
  v_relations:=public.ensure_action_primary_expected_participants(coalesce(v_action.preparation_data->'organizationalRelations','{}'::jsonb),v_action.volunteers_count);
  v_structure_key:=nullif(p_payload->>'structureKey','')::uuid;

  if p_operation='member_add' then
    v_name:=btrim(regexp_replace(normalize(coalesce(p_payload->>'displayLabel',''),NFC),'[[:space:]]+',' ','g'));
    if length(v_name) not between 1 and 160 or v_structure_key is null then raise exception 'input_invalid' using errcode='22023'; end if;
    if p_team_id is not null then
      perform 1 from public.action_attendance_teams t where t.action_id=p_action_id and t.id=p_team_id for update;
      if not found then raise exception 'team_not_found' using errcode='P0002'; end if;
    end if;
    if v_structure_key not in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000002'::uuid)
      and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(v_relations->'coorganizers')='array' then v_relations->'coorganizers' else '[]'::jsonb end) c where c->>'structureKey'=v_structure_key::text and nullif(btrim(c->>'name'),'') is not null) then
      raise exception 'structure_not_declared' using errcode='22023';
    end if;
    v_count:=case when v_structure_key='00000000-0000-4000-8000-000000000001'::uuid then (v_relations->>'primaryExpectedParticipants')::integer
      when v_structure_key='00000000-0000-4000-8000-000000000002'::uuid then coalesce((v_relations->>'independentExpectedParticipants')::integer,0)
      else (select (c->>'expectedParticipants')::integer from jsonb_array_elements(v_relations->'coorganizers') c where c->>'structureKey'=v_structure_key::text) end;
    if v_count>=10000 then raise exception 'participant_count_invalid' using errcode='22023'; end if;
    v_relations:=public.adjust_action_expected_participant_count(v_relations,v_structure_key,1);
    v_total:=public.action_organizational_participant_total(v_relations);
    update public.actions set preparation_data=jsonb_set(coalesce(preparation_data,'{}'::jsonb),'{organizationalRelations}',v_relations,true),volunteers_count=v_total where id=p_action_id;
    select * into v_slot from public.action_attendance_entries where action_id=p_action_id and planning_structure_key=v_structure_key and planning_slot_ordinal=v_count+1 and is_planned_slot and deleted_at is null for update;
    if not found then raise exception 'planned_slot_missing' using errcode='P0001'; end if;
    v_category:=nullif(p_payload->>'demographicCategory','');
    if v_category is not null and v_category not in ('child','adult','retired') then raise exception 'input_invalid' using errcode='22023'; end if;
    v_category_source:=case when v_category is null then 'forecast_default' else 'organizer' end;
    if v_category is null and nullif(p_payload->>'clerkUserId','') is not null and exists(
      select 1 from public.action_attendance_demographic_share_consents c
      where c.action_id=p_action_id and c.user_id=p_payload->>'clerkUserId' and c.consented_at is not null and c.revoked_at is null
    ) then
      select p.demographic_category into v_category from public.private_profile_demographic_preferences p where p.user_id=p_payload->>'clerkUserId';
      if v_category is not null then v_category_source:='account_preference'; end if;
    end if;
    v_category:=coalesce(v_category,v_slot.demographic_category,case when v_action.organizer_type='school' then 'child' else 'adult' end);
    v_before_entry:=to_jsonb(v_slot);
    update public.action_attendance_entries set display_label=v_name,clerk_user_id=nullif(p_payload->>'clerkUserId',''),provenance=case when nullif(p_payload->>'clerkUserId','') is null then 'organizer_entry' else 'organizer_link' end,demographic_category=v_category,demographic_category_source=v_category_source,revision=revision+1,updated_at=now(),updated_by=p_actor_clerk_id where id=v_slot.id returning * into v_slot;
    insert into public.action_attendance_entry_audit(action_id,entry_id,actor_id,request_id,operation,before_value,after_value)
      values(p_action_id,v_slot.id,p_actor_clerk_id,p_request_id,'add',v_before_entry,to_jsonb(v_slot));
    if p_team_id is not null then
      insert into public.action_attendance_team_members(action_id,entry_id,team_id,created_by,updated_by)
        values(p_action_id,v_slot.id,p_team_id,p_actor_clerk_id,p_actor_clerk_id);
      update public.action_attendance_teams set revision=revision+1,updated_by=p_actor_clerk_id,updated_at=now() where action_id=p_action_id and id=p_team_id;
    end if;
    v_result:=jsonb_build_object('actionId',p_action_id,'entry',to_jsonb(v_slot),'teams',public.action_attendance_team_snapshot(p_action_id,case when p_team_id is null then '{}'::uuid[] else array[p_team_id] end),'alreadyProcessed',false);
    insert into public.action_attendance_team_audit(action_id,team_id,actor_id,request_id,operation,before_value,after_value)
      values(p_action_id,p_team_id,p_actor_clerk_id,p_request_id,'member_add','[]'::jsonb,v_result);
    return v_result;
  end if;

  if coalesce(p_payload->>'teamCount','') !~ '^[0-9]{1,5}$' then raise exception 'team_count_invalid' using errcode='22023'; end if;
  v_team_count:=(p_payload->>'teamCount')::integer;
  v_relations:=public.set_action_expected_team_count(v_relations,v_team_count);
  v_total:=public.action_organizational_participant_total(v_relations);
  update public.actions set preparation_data=jsonb_set(coalesce(preparation_data,'{}'::jsonb),'{organizationalRelations}',v_relations,true),volunteers_count=v_total where id=p_action_id;

  select count(*)::integer into v_entry_count from public.action_attendance_entries where action_id=p_action_id and deleted_at is null;
  if (v_entry_count=0 and v_team_count<>0) or (v_entry_count>0 and v_team_count>v_entry_count) then
    raise exception 'team_count_out_of_range' using errcode='22023';
  end if;
  select coalesce(array_agg(t.id order by t.id),'{}'::uuid[]) into v_touched_team_ids from public.action_attendance_teams t where t.action_id=p_action_id;
  for v_team in select id,revision from public.action_attendance_teams where action_id=p_action_id and id=any(v_touched_team_ids) order by id for update loop
    if not exists(select 1 from jsonb_array_elements(v_expected_revisions) r where r->>'teamId'=v_team.id::text and r->>'revision' ~ '^[0-9]+$' and (r->>'revision')::integer=v_team.revision) then
      raise exception 'revision_conflict' using errcode = 'PT409';
    end if;
  end loop;
  v_before:=public.action_attendance_team_snapshot(p_action_id,v_touched_team_ids);
  if v_team_count=0 then
    delete from public.action_attendance_teams where action_id=p_action_id;
    v_result:=jsonb_build_object('actionId',p_action_id,'teams','[]'::jsonb,'alreadyProcessed',false);
    insert into public.action_attendance_team_audit(action_id,team_id,actor_id,request_id,operation,before_value,after_value)
      values(p_action_id,null,p_actor_clerk_id,p_request_id,'auto_distribute',v_before,v_result);
    return v_result;
  end if;
  -- The confirmed global plan absorbs teams created by the former per-origin model.
  update public.action_attendance_teams
    set planning_structure_key=null,planning_team_ordinal=null,revision=revision+1,updated_by=p_actor_clerk_id,updated_at=now()
    where action_id=p_action_id and (planning_structure_key is not null or planning_team_ordinal is not null);
  v_team_ids:='{}'::uuid[];
  v_base_name:='Équipe';
  for v_team_ordinal in 1..v_team_count loop
    select id into v_team_id from public.action_attendance_teams where action_id=p_action_id and planning_structure_key is null and planning_team_ordinal=v_team_ordinal for update;
    if not found then
      select id into v_team_id from public.action_attendance_teams where action_id=p_action_id and planning_structure_key is null and planning_team_ordinal is null and not (id=any(v_team_ids)) order by created_at,id limit 1 for update;
      if found then
        update public.action_attendance_teams set planning_team_ordinal=v_team_ordinal where action_id=p_action_id and id=v_team_id;
      else
        v_name:=v_base_name||' '||v_team_ordinal;
        if exists(select 1 from public.action_attendance_teams where action_id=p_action_id and normalized_name=lower(btrim(regexp_replace(normalize(v_name,NFC),'[[:space:]]+',' ','g')))) then
          v_name:=left(v_base_name,45)||' '||v_team_ordinal||' ('||substr(md5(p_action_id::text||v_team_ordinal::text),1,6)||')';
        end if;
        insert into public.action_attendance_teams(action_id,name,planning_structure_key,planning_team_ordinal,created_by,updated_by)
          values(p_action_id,v_name,null,v_team_ordinal,p_actor_clerk_id,p_actor_clerk_id) returning id into v_team_id;
      end if;
    end if;
    v_team_ids:=array_append(v_team_ids,v_team_id);
  end loop;
  v_touched_team_ids:=array(select distinct x from unnest(v_touched_team_ids||v_team_ids) x order by x);

  v_remainder:=v_entry_count%v_team_count;
  v_first_group:=(v_entry_count/v_team_count+1)*v_remainder;
  v_index:=0;
  for v_entry in
    with ordered_entries as (
      select id,
        row_number() over (partition by coalesce(planning_structure_key,'00000000-0000-4000-8000-000000000002'::uuid) order by planning_slot_ordinal nulls last,created_at,id) as origin_ordinal,
        coalesce(planning_structure_key,'00000000-0000-4000-8000-000000000002'::uuid) as origin_key
      from public.action_attendance_entries where action_id=p_action_id and deleted_at is null
    )
    select e.* from public.action_attendance_entries e join ordered_entries o on o.id=e.id
      where e.action_id=p_action_id and e.deleted_at is null order by o.origin_ordinal,o.origin_key,e.created_at,e.id for update of e
  loop
    v_index:=v_index+1;
    if v_index<=v_first_group then v_team_ordinal:=ceil(v_index::numeric/(v_entry_count/v_team_count+1))::integer;
    else v_team_ordinal:=v_remainder+ceil((v_index-v_first_group)::numeric/(v_entry_count/v_team_count))::integer;
    end if;
    v_target_team:=v_team_ids[v_team_ordinal];
    select team_id into v_current_team from public.action_attendance_team_members where action_id=p_action_id and entry_id=v_entry.id for update;
    if v_current_team is distinct from v_target_team then
      if v_current_team is not null then
        delete from public.action_attendance_team_members where action_id=p_action_id and entry_id=v_entry.id;
        v_changed_team_ids:=array_append(v_changed_team_ids,v_current_team);
        update public.action_attendance_teams set leader_entry_id=case when leader_entry_id=v_entry.id then null else leader_entry_id end where action_id=p_action_id and id=v_current_team;
      end if;
      insert into public.action_attendance_team_members(action_id,entry_id,team_id,created_by,updated_by)
        values(p_action_id,v_entry.id,v_target_team,p_actor_clerk_id,p_actor_clerk_id);
      v_changed_team_ids:=array_append(v_changed_team_ids,v_target_team);
    end if;
  end loop;
  v_changed_team_ids:=array(select distinct x from unnest(v_changed_team_ids) x order by x);
  update public.action_attendance_teams set revision=revision+1,updated_by=p_actor_clerk_id,updated_at=now()
    where action_id=p_action_id and id=any(v_changed_team_ids);
  for v_team in select id from public.action_attendance_teams where action_id=p_action_id and planning_structure_key is null and (planning_team_ordinal>v_team_count or planning_team_ordinal is null) for update loop
    if not exists(select 1 from public.action_attendance_team_members where action_id=p_action_id and team_id=v_team.id) then
      delete from public.action_attendance_teams where action_id=p_action_id and id=v_team.id;
    end if;
  end loop;
  select coalesce(array_agg(t.id order by t.id),'{}'::uuid[]) into v_touched_team_ids
     from public.action_attendance_teams t where t.action_id=p_action_id and (t.id=any(v_touched_team_ids) or (t.planning_structure_key is null and t.planning_team_ordinal is not null));
  v_after:=public.action_attendance_team_snapshot(p_action_id,v_touched_team_ids);
  v_result:=jsonb_build_object('actionId',p_action_id,'teams',v_after,'alreadyProcessed',false);
  insert into public.action_attendance_team_audit(action_id,team_id,actor_id,request_id,operation,before_value,after_value)
    values(p_action_id,null,p_actor_clerk_id,p_request_id,'auto_distribute',v_before,v_result);
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.mutate_action_attendance_team(p_action_id uuid, p_actor_clerk_id text, p_request_id uuid, p_operation text, p_team_id uuid DEFAULT NULL::uuid, p_entry_id uuid DEFAULT NULL::uuid, p_target_team_id uuid DEFAULT NULL::uuid, p_expected_revisions jsonb DEFAULT '[]'::jsonb, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_action_id uuid;
  v_existing_actor text;
  v_existing_operation text;
  v_result jsonb;
  v_before jsonb;
  v_after jsonb;
  v_entry_action_id uuid;
  v_entry_deleted_at timestamptz;
  v_source_team_id uuid;
  v_target_team_id uuid;
  v_team_ids uuid[] := '{}'::uuid[];
  v_team_name text;
  v_leader_entry_id uuid;
  v_team record;
begin
  if p_actor_clerk_id is null or btrim(p_actor_clerk_id) = '' or p_request_id is null
     or p_operation is null or p_operation not in ('team_create', 'team_rename', 'team_delete', 'member_assign', 'leader_set')
     or jsonb_typeof(coalesce(p_expected_revisions, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_payload, '{}'::jsonb)) <> 'object' then
    raise exception 'input_invalid' using errcode = '22023';
  end if;

  select a.id into v_action_id from public.actions a where a.id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;

  select after_value, actor_id, operation into v_result, v_existing_actor, v_existing_operation
  from public.action_attendance_team_audit where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_existing_actor <> p_actor_clerk_id or v_existing_operation <> p_operation then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_result;
  end if;

  if p_operation = 'team_create' then
    v_team_name := btrim(regexp_replace(normalize(coalesce(p_payload->>'name', ''), NFC), '[[:space:]]+', ' ', 'g'));
    if length(v_team_name) not between 1 and 80 then raise exception 'team_name_invalid' using errcode = '22023'; end if;
    insert into public.action_attendance_teams(action_id, name, created_by, updated_by)
    values (p_action_id, v_team_name, p_actor_clerk_id, p_actor_clerk_id)
    returning id into p_team_id;
    v_team_ids := array[p_team_id];
  else
    if p_operation in ('team_rename', 'team_delete', 'leader_set') then
      if p_team_id is null then raise exception 'team_not_found' using errcode = 'P0002'; end if;
      v_team_ids := array[p_team_id];
    elsif p_operation = 'member_assign' then
      if p_entry_id is null then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
      select e.action_id, e.deleted_at into v_entry_action_id, v_entry_deleted_at
      from public.action_attendance_entries e where e.action_id = p_action_id and e.id = p_entry_id for update;
      if not found or v_entry_deleted_at is not null then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
      select m.team_id into v_source_team_id from public.action_attendance_team_members m
      where m.action_id = p_action_id and m.entry_id = p_entry_id for update;
      v_target_team_id := p_target_team_id;
      if v_target_team_id is not null and not exists (
        select 1 from public.action_attendance_teams t where t.action_id = p_action_id and t.id = v_target_team_id
      ) then raise exception 'team_not_found' using errcode = 'P0002'; end if;
      v_team_ids := array_remove(array[v_source_team_id, v_target_team_id], null);
    end if;

    for v_team in
      select t.id, t.revision from public.action_attendance_teams t
      where t.action_id = p_action_id and t.id = any(v_team_ids)
      order by t.id for update
    loop
      if not exists (
        select 1 from jsonb_array_elements(p_expected_revisions) as revision_item(value)
        where revision_item.value->>'teamId' = v_team.id::text
          and revision_item.value->>'revision' ~ '^[0-9]+$'
          and (revision_item.value->>'revision')::integer = v_team.revision
      ) then raise exception 'revision_conflict' using errcode = 'PT409'; end if;
    end loop;

    if p_operation in ('team_rename', 'team_delete', 'leader_set')
       and not exists (select 1 from public.action_attendance_teams t where t.action_id = p_action_id and t.id = p_team_id) then
      raise exception 'team_not_found' using errcode = 'P0002';
    end if;
  end if;

  v_before := case when p_operation = 'team_create' then '[]'::jsonb
    else public.action_attendance_team_snapshot(p_action_id, v_team_ids) end;

  if p_operation = 'team_create' then
    null;
  elsif p_operation = 'team_rename' then
    v_team_name := btrim(regexp_replace(normalize(coalesce(p_payload->>'name', ''), NFC), '[[:space:]]+', ' ', 'g'));
    if length(v_team_name) not between 1 and 80 then raise exception 'team_name_invalid' using errcode = '22023'; end if;
    update public.action_attendance_teams set name = v_team_name, revision = revision + 1, updated_by = p_actor_clerk_id, updated_at = now()
    where action_id = p_action_id and id = p_team_id;
  elsif p_operation = 'team_delete' then
    delete from public.action_attendance_teams where action_id = p_action_id and id = p_team_id;
  elsif p_operation = 'leader_set' then
    v_leader_entry_id := nullif(p_payload->>'leaderEntryId', '')::uuid;
    if v_leader_entry_id is not null and not exists (
      select 1 from public.action_attendance_team_members m
      join public.action_attendance_entries e on e.action_id = m.action_id and e.id = m.entry_id
      where m.action_id = p_action_id and m.team_id = p_team_id and m.entry_id = v_leader_entry_id and e.deleted_at is null
    ) then raise exception 'leader_not_member' using errcode = '22023'; end if;
    update public.action_attendance_teams set leader_entry_id = v_leader_entry_id, revision = revision + 1, updated_by = p_actor_clerk_id, updated_at = now()
    where action_id = p_action_id and id = p_team_id and leader_entry_id is distinct from v_leader_entry_id;
  elsif p_operation = 'member_assign' then
    if v_source_team_id is distinct from v_target_team_id then
      if v_source_team_id is not null then
        update public.action_attendance_teams set
          leader_entry_id = case when leader_entry_id = p_entry_id then null else leader_entry_id end,
          revision = revision + 1, updated_by = p_actor_clerk_id, updated_at = now()
        where action_id = p_action_id and id = v_source_team_id;
        delete from public.action_attendance_team_members where action_id = p_action_id and entry_id = p_entry_id;
      end if;
      if v_target_team_id is not null then
        insert into public.action_attendance_team_members(action_id, entry_id, team_id, created_by, updated_by)
        values (p_action_id, p_entry_id, v_target_team_id, p_actor_clerk_id, p_actor_clerk_id);
        update public.action_attendance_teams set revision = revision + 1, updated_by = p_actor_clerk_id, updated_at = now()
        where action_id = p_action_id and id = v_target_team_id;
      end if;
    end if;
  end if;

  v_after := public.action_attendance_team_snapshot(p_action_id, v_team_ids);
  v_result := jsonb_build_object('actionId', p_action_id, 'teams', v_after, 'alreadyProcessed', false);
  insert into public.action_attendance_team_audit(action_id, team_id, actor_id, request_id, operation, before_value, after_value)
  values (p_action_id, p_team_id, p_actor_clerk_id, p_request_id, p_operation, v_before, v_result);
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.prevent_spogomi_regulation_change_after_submission()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_context text := current_setting('spogomi.composition_write_context', true);
  v_composition_only boolean := old.mode is not distinct from new.mode
    and old.team_size_config is distinct from new.team_size_config
    and old.regulation_version is not distinct from new.regulation_version
    and old.regulation_status is not distinct from new.regulation_status
    and old.regulation_source_reference is not distinct from new.regulation_source_reference
    and old.regulation_config is not distinct from new.regulation_config;
begin
  if old.mode is distinct from new.mode then
    raise exception using
      errcode = 'check_violation',
      message = 'The SPOGOMI mode of an existing event is immutable';
  end if;

  if v_composition_only then
    if coalesce(v_context, '') <> 'event_metadata_update' then
      raise exception using
        errcode = '42501',
        message = 'SPOGOMI composition changes require the controlled metadata procedure';
    end if;
    if old.state not in ('draft', 'registration_open')
       or exists (
         select 1
           from public.spogomi_teams team
          where team.event_id = old.id
            and public.spogomi_team_requires_composition_correction(old.id, team.id)
       ) then
      raise exception using
        errcode = 'check_violation',
        message = 'SPOGOMI composition is immutable after lock';
    end if;
    if exists (
      select 1
        from public.spogomi_result_submissions result_submission
       where result_submission.event_id = old.id
         and result_submission.status in ('submitted', 'provisional', 'certified')
    ) then
      raise exception using
        errcode = 'PT409',
        message = 'The SPOGOMI composition is locked by a current result';
    end if;
    return new;
  end if;

  if old.team_size_config is distinct from new.team_size_config
     or old.regulation_version is distinct from new.regulation_version
     or old.regulation_status is distinct from new.regulation_status
     or old.regulation_source_reference is distinct from new.regulation_source_reference
     or old.regulation_config is distinct from new.regulation_config then
    if old.regulation_version is not distinct from new.regulation_version then
      raise exception using
        errcode = 'check_violation',
        message = 'A SPOGOMI regulation change requires a new version';
    end if;
    if exists (
      select 1
        from public.spogomi_result_submissions result_submission
       where result_submission.event_id = old.id
         and result_submission.status in ('submitted', 'provisional', 'certified')
    ) then
      raise exception using
        errcode = 'PT409',
        message = 'The SPOGOMI regulation is locked by a current result';
    end if;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.prevent_spogomi_rule_or_measure_change_after_submission()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event_id uuid;
  v_submission_id uuid;
  v_submission_status text;
begin
  if tg_table_name = 'spogomi_result_items' then
    if tg_op = 'UPDATE'
       and (old.event_id is distinct from new.event_id
         or old.submission_id is distinct from new.submission_id) then
      raise exception using
        errcode = 'check_violation',
        message = 'A SPOGOMI result item cannot move between events or submissions';
    end if;

    if tg_op = 'DELETE' then
      v_event_id := old.event_id;
      v_submission_id := old.submission_id;
    else
      v_event_id := new.event_id;
      v_submission_id := new.submission_id;
    end if;

    select rs.status
      into v_submission_status
      from public.spogomi_result_submissions rs
     where rs.id = v_submission_id
       and rs.event_id = v_event_id
     for update;

    if not found then
      raise exception using
        errcode = 'foreign_key_violation',
        message = 'The SPOGOMI result item owner submission is invalid';
    end if;

    if v_submission_status <> 'draft' then
      raise exception using
        errcode = 'PT409',
        message = 'Only draft SPOGOMI result submissions can change measurements';
    end if;

    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  -- Regulation category rules remain protected at event scope: a submitted,
  -- provisional or certified result freezes the regulation for that event.
  if tg_op = 'DELETE' then
    v_event_id := old.event_id;
  else
    v_event_id := new.event_id;
  end if;

  if exists (
    select 1
      from public.spogomi_result_submissions rs
     where rs.event_id = v_event_id
       and rs.status in ('submitted', 'provisional', 'certified')
  ) then
    raise exception using
      errcode = 'PT409',
      message = 'Current SPOGOMI results lock regulation changes';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.publish_spogomi_official_rankings_checked(p_event_id uuid, p_decision_version text, p_source_reference text, p_rankings jsonb, p_actor_clerk_id text, p_source_snapshot jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_ranking jsonb;
  v_current public.spogomi_official_rankings%rowtype;
  v_existing public.spogomi_official_rankings%rowtype;
  v_count integer := 0;
  v_action text;
begin
  -- PURPOSE: publish one complete official ranking decision atomically.
  -- IDEMPOTENCY: an identical current decision is a no-op; historical decisions can be reinstated.
  -- ATOMICITY: source verification, revocation and certification share this transaction.
  -- CONCURRENCY: the event and source-row locks serialize publication with source mutations in a deterministic order.
  -- SOURCE_INTEGRITY: every event, rule, team, submission, item and participant business field is checked before mutation.
  if coalesce(auth.role(), '') <> 'service_role'
     or p_event_id is null
     or length(btrim(coalesce(p_decision_version, ''))) = 0
     or length(btrim(coalesce(p_source_reference, ''))) = 0
     or jsonb_typeof(p_rankings) <> 'array'
     or jsonb_typeof(p_source_snapshot) <> 'object'
     or length(btrim(coalesce(p_actor_clerk_id, ''))) = 0
     or jsonb_typeof(p_source_snapshot -> 'event') <> 'object'
     or jsonb_typeof(p_source_snapshot -> 'categories') <> 'array'
     or jsonb_typeof(p_source_snapshot -> 'teams') <> 'array'
     or jsonb_typeof(p_source_snapshot -> 'submissions') <> 'array'
     or jsonb_typeof(p_source_snapshot -> 'items') <> 'array'
     or jsonb_typeof(p_source_snapshot -> 'participants') <> 'array' then
    raise exception using errcode = '42501', message = 'SPOGOMI checked ranking publication is forbidden';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(p_rankings) as candidate(value)
     group by candidate.value ->> 'kind', candidate.value ->> 'teamId'
    having count(*) > 1
  ) then
    raise exception using errcode = '22023', message = 'A SPOGOMI official ranking contains a duplicate team and kind';
  end if;

  select * into v_event
    from public.spogomi_events
   where id = p_event_id
   for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'SPOGOMI event not found';
  end if;
  if v_event.state <> 'certified' or v_event.regulation_status <> 'complete' then
    raise exception using errcode = '23514', message = 'Only a certified event with complete rules can publish official rankings';
  end if;

  -- Lock every source relation before comparing it. The order is shared with the
  -- consolidation mutation path: event, rules, teams, submissions, items, presence.
  perform 1 from public.spogomi_category_rules where event_id = p_event_id order by id for update;
  perform 1 from public.spogomi_teams where event_id = p_event_id order by id for update;
  perform 1 from public.spogomi_result_submissions where event_id = p_event_id order by id for update;
  perform 1 from public.spogomi_result_items where event_id = p_event_id order by id for update;
  perform 1 from public.spogomi_participants where event_id = p_event_id order by id for update;

  if (p_source_snapshot #>> '{event,id}') is distinct from v_event.id::text
     or (p_source_snapshot #>> '{event,regulationVersion}') is distinct from v_event.regulation_version
     or (p_source_snapshot #>> '{event,regulationStatus}') is distinct from v_event.regulation_status
     or (p_source_snapshot #>> '{event,regulationSourceReference}') is distinct from v_event.regulation_source_reference
      or (p_source_snapshot -> 'event' -> 'regulationConfig') is distinct from v_event.regulation_config
      or (p_source_snapshot -> 'event' -> 'teamSizeConfig') is distinct from v_event.team_size_config then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI ranking source snapshot changed since calculation';
  end if;

  if jsonb_array_length(p_source_snapshot -> 'categories') <> (select count(*) from public.spogomi_category_rules where event_id = p_event_id)
     or exists (
       select 1 from public.spogomi_category_rules row_data
        where row_data.event_id = p_event_id
          and not exists (
            select 1 from jsonb_array_elements(p_source_snapshot -> 'categories') captured(value)
             where captured.value ->> 'id' = row_data.id::text
                and captured.value ->> 'regulationVersion' = row_data.regulation_version
                and captured.value ->> 'code' = row_data.code
                and captured.value ->> 'measurementKind' = row_data.measurement_kind
                and captured.value ->> 'unit' = row_data.unit
                and captured.value ->> 'coefficient' is not distinct from row_data.coefficient::text
                and captured.value ->> 'coefficientStatus' = row_data.coefficient_status
                and captured.value ->> 'environmentalCategorySlug' is not distinct from row_data.environmental_category_slug
                and (captured.value ->> 'isComplete')::boolean is not distinct from row_data.is_complete
          )
     ) then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI category source snapshot changed since calculation';
  end if;
  if jsonb_array_length(p_source_snapshot -> 'teams') <> (select count(*) from public.spogomi_teams where event_id = p_event_id)
     or exists (
       select 1 from public.spogomi_teams row_data
        where row_data.event_id = p_event_id
          and not exists (
            select 1 from jsonb_array_elements(p_source_snapshot -> 'teams') captured(value)
             where captured.value ->> 'id' = row_data.id::text
                and (captured.value ->> 'teamNumber')::integer = row_data.team_number
                and captured.value ->> 'compositionState' = row_data.composition_state
                and captured.value ->> 'certifiedSubmissionId' is not distinct from row_data.certified_submission_id::text
          )
     ) then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI team source snapshot changed since calculation';
  end if;
  if jsonb_array_length(p_source_snapshot -> 'submissions') <> (select count(*) from public.spogomi_result_submissions where event_id = p_event_id)
     or exists (
       select 1 from public.spogomi_result_submissions row_data
        where row_data.event_id = p_event_id
          and not exists (
            select 1 from jsonb_array_elements(p_source_snapshot -> 'submissions') captured(value)
             where captured.value ->> 'id' = row_data.id::text
                and captured.value ->> 'teamId' = row_data.team_id::text
                and (captured.value ->> 'version')::integer = row_data.version
                and captured.value ->> 'status' = row_data.status
                and nullif(captured.value ->> 'submittedAt', '')::timestamptz is not distinct from row_data.submitted_at
                and captured.value ->> 'regulationVersion' = row_data.regulation_version
          )
     ) then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI submission source snapshot changed since calculation';
  end if;
  if jsonb_array_length(p_source_snapshot -> 'items') <> (select count(*) from public.spogomi_result_items where event_id = p_event_id)
     or exists (
       select 1 from public.spogomi_result_items row_data
        where row_data.event_id = p_event_id
          and not exists (
            select 1 from jsonb_array_elements(p_source_snapshot -> 'items') captured(value)
             where captured.value ->> 'id' = row_data.id::text
                and captured.value ->> 'submissionId' = row_data.submission_id::text
                and captured.value ->> 'categoryRuleId' = row_data.category_rule_id::text
                and captured.value ->> 'measurementKind' = row_data.measurement_kind
                and captured.value ->> 'unit' = row_data.unit
                and nullif(captured.value ->> 'quantity', '')::numeric is not distinct from row_data.quantity
                and nullif(captured.value ->> 'massGrams', '')::numeric is not distinct from row_data.mass_grams
                and nullif(captured.value ->> 'objectCount', '')::numeric is not distinct from row_data.object_count
                and captured.value ->> 'measurementMethod' is not distinct from row_data.measurement_method
                and captured.value ->> 'provenance' = row_data.provenance
                and captured.value ->> 'sourceReference' is not distinct from row_data.source_reference
          )
     ) then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI measurement source snapshot changed since calculation';
  end if;
  if jsonb_array_length(p_source_snapshot -> 'participants') <> (select count(*) from public.spogomi_participants where event_id = p_event_id)
     or exists (
       select 1 from public.spogomi_participants row_data
        where row_data.event_id = p_event_id
          and not exists (
            select 1 from jsonb_array_elements(p_source_snapshot -> 'participants') captured(value)
             where captured.value ->> 'id' = row_data.id::text
                and captured.value ->> 'teamId' is not distinct from row_data.team_id::text
                and captured.value ->> 'registrationStatus' = row_data.registration_status
                and captured.value ->> 'attendanceStatus' = row_data.attendance_status
          )
     ) then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI presence source snapshot changed since calculation';
  end if;

  if exists (
    select 1
      from public.spogomi_official_rankings current_row
     where current_row.event_id = p_event_id
       and current_row.status = 'certified'
       and current_row.source_snapshot = p_source_snapshot
       and current_row.decision_version <> btrim(p_decision_version)
  ) then
    raise exception using errcode = 'PT409', message = 'A different SPOGOMI ranking decision already exists for this source snapshot';
  end if;

  for v_ranking in select value from jsonb_array_elements(p_rankings) loop
    if (v_ranking ->> 'kind') not in ('points', 'butts')
       or (v_ranking ->> 'teamId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
       or (v_ranking ->> 'rank') !~ '^[1-9][0-9]*$'
       or jsonb_typeof(v_ranking -> 'teamEligible') <> 'boolean'
       or not exists (select 1 from public.spogomi_teams where id = (v_ranking ->> 'teamId')::uuid and event_id = p_event_id) then
      raise exception using errcode = '22023', message = 'Invalid SPOGOMI official ranking';
    end if;
  end loop;

  for v_current in
    select * from public.spogomi_official_rankings
     where event_id = p_event_id and status = 'certified'
     for update
  loop
    if not exists (
      select 1 from jsonb_array_elements(p_rankings) desired(value)
       where (desired.value ->> 'kind') = v_current.kind
         and (desired.value ->> 'teamId')::uuid = v_current.team_id
         and (desired.value ->> 'rank')::integer = v_current.rank
         and (desired.value ->> 'teamEligible')::boolean = v_current.team_eligible
    ) or v_current.decision_version <> btrim(p_decision_version) then
      update public.spogomi_official_rankings
         set status = 'revoked', updated_at = now()
       where id = v_current.id;
      insert into public.spogomi_official_ranking_history (
        ranking_id, event_id, team_id, kind, rank, status, action, team_eligible,
        decision_version, source_reference, source_snapshot, actor_clerk_id
      ) values (
        v_current.id, v_current.event_id, v_current.team_id, v_current.kind, v_current.rank,
        'revoked', 'revoked', v_current.team_eligible, v_current.decision_version,
        v_current.source_reference, v_current.source_snapshot, btrim(p_actor_clerk_id)
      );
    end if;
  end loop;

  for v_ranking in select value from jsonb_array_elements(p_rankings) loop
    select * into v_existing
      from public.spogomi_official_rankings
     where event_id = p_event_id
       and kind = v_ranking ->> 'kind'
       and team_id = (v_ranking ->> 'teamId')::uuid
       and decision_version = btrim(p_decision_version)
     for update;

    if found then
      if v_existing.rank <> (v_ranking ->> 'rank')::integer
         or v_existing.team_eligible <> (v_ranking ->> 'teamEligible')::boolean
         or v_existing.source_snapshot is distinct from p_source_snapshot then
        raise exception using errcode = 'PT409', message = 'The SPOGOMI decision version is already bound to another ranking';
      end if;
      if v_existing.status = 'revoked' then
        update public.spogomi_official_rankings
           set status = 'certified', updated_at = now()
         where id = v_existing.id;
        v_action := 'reinstated';
        insert into public.spogomi_official_ranking_history (
          ranking_id, event_id, team_id, kind, rank, status, action, team_eligible,
          decision_version, source_reference, source_snapshot, actor_clerk_id
        ) values (
          v_existing.id, v_existing.event_id, v_existing.team_id, v_existing.kind, v_existing.rank,
          'certified', v_action, v_existing.team_eligible, v_existing.decision_version,
          v_existing.source_reference, v_existing.source_snapshot, btrim(p_actor_clerk_id)
        );
      end if;
    else
      insert into public.spogomi_official_rankings (
        event_id, team_id, kind, rank, status, team_eligible, decision_version,
        source_reference, source_snapshot, decided_by_clerk_id
      ) values (
        p_event_id, (v_ranking ->> 'teamId')::uuid, v_ranking ->> 'kind',
        (v_ranking ->> 'rank')::integer, 'certified',
        (v_ranking ->> 'teamEligible')::boolean, btrim(p_decision_version),
        btrim(p_source_reference), p_source_snapshot, btrim(p_actor_clerk_id)
      ) returning * into v_existing;
      insert into public.spogomi_official_ranking_history (
        ranking_id, event_id, team_id, kind, rank, status, action, team_eligible,
        decision_version, source_reference, source_snapshot, actor_clerk_id
      ) values (
        v_existing.id, v_existing.event_id, v_existing.team_id, v_existing.kind, v_existing.rank,
        'certified', 'certified', v_existing.team_eligible, v_existing.decision_version,
        v_existing.source_reference, v_existing.source_snapshot, btrim(p_actor_clerk_id)
      );
    end if;
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$function$;

CREATE OR REPLACE FUNCTION public.publish_spogomi_official_rankings_for_division_checked_closure(p_event_id uuid, p_division_id uuid, p_decision_version text, p_source_reference text, p_rankings jsonb, p_actor_clerk_id text, p_source_snapshot jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_event_id is null
     or p_division_id is null then
    raise exception using errcode = '42501', message = 'SPOGOMI ranking publication is forbidden';
  end if;

  -- The event row is the canonical critical section shared with closure
  -- corrections. The snapshot comparison must happen while this lock is held.
  perform 1 from public.spogomi_events where id = p_event_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'SPOGOMI event not found';
  end if;
  if not public.spogomi_division_closure_decisions_match(p_event_id, p_division_id, p_source_snapshot) then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI closure decision set changed since ranking calculation';
  end if;

  -- Keep the existing division-scoped RPC as the publication owner and its
  -- complete source-snapshot checks as the final mutation boundary.
  return public.publish_spogomi_official_rankings_for_division(
    p_event_id,
    p_division_id,
    p_decision_version,
    p_source_reference,
    p_rankings,
    p_actor_clerk_id,
    p_source_snapshot
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.publish_spogomi_official_rankings_for_division(p_event_id uuid, p_division_id uuid, p_decision_version text, p_source_reference text, p_rankings jsonb, p_actor_clerk_id text, p_source_snapshot jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_division public.spogomi_divisions%rowtype;
  v_ranking jsonb;
  v_current public.spogomi_official_rankings%rowtype;
  v_existing public.spogomi_official_rankings%rowtype;
  v_count integer := 0;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_event_id is null or p_division_id is null
     or length(btrim(coalesce(p_decision_version, ''))) = 0
     or length(btrim(coalesce(p_source_reference, ''))) = 0
     or length(btrim(coalesce(p_actor_clerk_id, ''))) = 0
     or jsonb_typeof(p_rankings) <> 'array' or jsonb_typeof(p_source_snapshot) <> 'object'
     or jsonb_typeof(p_source_snapshot -> 'event') <> 'object'
     or jsonb_typeof(p_source_snapshot -> 'divisions') <> 'array'
     or jsonb_typeof(p_source_snapshot -> 'categories') <> 'array'
     or jsonb_typeof(p_source_snapshot -> 'teams') <> 'array'
     or jsonb_typeof(p_source_snapshot -> 'submissions') <> 'array'
     or jsonb_typeof(p_source_snapshot -> 'items') <> 'array'
     or jsonb_typeof(p_source_snapshot -> 'participants') <> 'array' then
    raise exception using errcode = '42501', message = 'SPOGOMI division ranking publication is forbidden';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI event not found'; end if;
  select * into v_division from public.spogomi_divisions where id = p_division_id and event_id = p_event_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI division not found'; end if;
  if v_event.state <> 'certified' or not public.spogomi_division_regulation_is_complete(p_event_id, p_division_id, v_division.regulation_version) then
    raise exception using errcode = '23514', message = 'The selected SPOGOMI division is not ready for official rankings';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(p_source_snapshot -> 'divisions') captured(value)
     where captured.value ->> 'id' = p_division_id::text
       and captured.value ->> 'type' = v_division.division_type
       and captured.value ->> 'regulationVersion' = v_division.regulation_version
       and captured.value ->> 'regulationStatus' = v_division.regulation_status
       and captured.value ->> 'regulationSourceReference' is not distinct from v_division.regulation_source_reference
       and (captured.value -> 'regulationConfig') is not distinct from v_division.regulation_config
       and (captured.value -> 'teamSizeConfig') is not distinct from v_division.team_size_config
  ) then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI division regulation snapshot changed since calculation';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rankings) candidate group by candidate ->> 'kind', candidate ->> 'teamId' having count(*) > 1) then
    raise exception using errcode = '22023', message = 'A division ranking contains a duplicate team and kind';
  end if;

  perform 1 from public.spogomi_category_rules where event_id = p_event_id and division_id = p_division_id order by id for update;
  perform 1 from public.spogomi_teams where event_id = p_event_id and division_id = p_division_id order by id for update;
  perform 1 from public.spogomi_result_submissions where event_id = p_event_id and division_id = p_division_id order by id for update;
  perform 1 from public.spogomi_result_items where event_id = p_event_id and division_id = p_division_id order by id for update;
  perform 1 from public.spogomi_participants where event_id = p_event_id and division_id = p_division_id order by id for update;

  if (p_source_snapshot #>> '{event,id}') is distinct from v_event.id::text
     or jsonb_array_length(p_source_snapshot -> 'categories') <> (select count(*) from public.spogomi_category_rules where event_id = p_event_id and division_id = p_division_id)
     or jsonb_array_length(p_source_snapshot -> 'teams') <> (select count(*) from public.spogomi_teams where event_id = p_event_id and division_id = p_division_id)
     or jsonb_array_length(p_source_snapshot -> 'submissions') <> (select count(*) from public.spogomi_result_submissions where event_id = p_event_id and division_id = p_division_id)
     or jsonb_array_length(p_source_snapshot -> 'items') <> (select count(*) from public.spogomi_result_items where event_id = p_event_id and division_id = p_division_id)
     or jsonb_array_length(p_source_snapshot -> 'participants') <> (select count(*) from public.spogomi_participants where event_id = p_event_id and division_id = p_division_id) then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI division ranking source snapshot cardinality changed';
  end if;
  if exists (select 1 from public.spogomi_category_rules row_data where row_data.event_id = p_event_id and row_data.division_id = p_division_id and not exists (select 1 from jsonb_array_elements(p_source_snapshot -> 'categories') captured(value) where captured.value ->> 'id' = row_data.id::text and captured.value ->> 'divisionId' = p_division_id::text and captured.value ->> 'regulationVersion' = row_data.regulation_version and captured.value ->> 'code' = row_data.code and captured.value ->> 'measurementKind' = row_data.measurement_kind and captured.value ->> 'unit' = row_data.unit and captured.value ->> 'coefficient' is not distinct from row_data.coefficient::text and captured.value ->> 'coefficientStatus' = row_data.coefficient_status and captured.value ->> 'environmentalCategorySlug' is not distinct from row_data.environmental_category_slug and (captured.value ->> 'isComplete')::boolean is not distinct from row_data.is_complete)) then raise exception using errcode = 'PT409', message = 'The SPOGOMI division category source snapshot changed'; end if;
  if exists (select 1 from public.spogomi_teams row_data where row_data.event_id = p_event_id and row_data.division_id = p_division_id and not exists (select 1 from jsonb_array_elements(p_source_snapshot -> 'teams') captured(value) where captured.value ->> 'id' = row_data.id::text and captured.value ->> 'divisionId' = p_division_id::text and (captured.value ->> 'teamNumber')::integer = row_data.team_number and captured.value ->> 'compositionState' = row_data.composition_state and captured.value ->> 'certifiedSubmissionId' is not distinct from row_data.certified_submission_id::text)) then raise exception using errcode = 'PT409', message = 'The SPOGOMI division team source snapshot changed'; end if;
  if exists (select 1 from public.spogomi_result_submissions row_data where row_data.event_id = p_event_id and row_data.division_id = p_division_id and not exists (select 1 from jsonb_array_elements(p_source_snapshot -> 'submissions') captured(value) where captured.value ->> 'id' = row_data.id::text and captured.value ->> 'divisionId' = p_division_id::text and captured.value ->> 'teamId' = row_data.team_id::text and (captured.value ->> 'version')::integer = row_data.version and captured.value ->> 'status' = row_data.status and nullif(captured.value ->> 'submittedAt', '')::timestamptz is not distinct from row_data.submitted_at and captured.value ->> 'regulationVersion' = row_data.regulation_version)) then raise exception using errcode = 'PT409', message = 'The SPOGOMI division submission source snapshot changed'; end if;
  if exists (select 1 from public.spogomi_result_items row_data where row_data.event_id = p_event_id and row_data.division_id = p_division_id and not exists (select 1 from jsonb_array_elements(p_source_snapshot -> 'items') captured(value) where captured.value ->> 'id' = row_data.id::text and captured.value ->> 'divisionId' = p_division_id::text and captured.value ->> 'submissionId' = row_data.submission_id::text and captured.value ->> 'categoryRuleId' = row_data.category_rule_id::text and captured.value ->> 'measurementKind' = row_data.measurement_kind and captured.value ->> 'unit' = row_data.unit and nullif(captured.value ->> 'quantity', '')::numeric is not distinct from row_data.quantity and nullif(captured.value ->> 'massGrams', '')::numeric is not distinct from row_data.mass_grams and nullif(captured.value ->> 'objectCount', '')::numeric is not distinct from row_data.object_count and captured.value ->> 'measurementMethod' is not distinct from row_data.measurement_method and captured.value ->> 'provenance' = row_data.provenance and captured.value ->> 'sourceReference' is not distinct from row_data.source_reference)) then raise exception using errcode = 'PT409', message = 'The SPOGOMI division measurement source snapshot changed'; end if;
  if exists (select 1 from public.spogomi_participants row_data where row_data.event_id = p_event_id and row_data.division_id = p_division_id and not exists (select 1 from jsonb_array_elements(p_source_snapshot -> 'participants') captured(value) where captured.value ->> 'id' = row_data.id::text and captured.value ->> 'divisionId' = p_division_id::text and captured.value ->> 'teamId' is not distinct from row_data.team_id::text and captured.value ->> 'registrationStatus' = row_data.registration_status and captured.value ->> 'attendanceStatus' = row_data.attendance_status)) then raise exception using errcode = 'PT409', message = 'The SPOGOMI division participant source snapshot changed'; end if;
  if exists (select 1 from public.spogomi_official_rankings current_row where current_row.event_id = p_event_id and current_row.division_id = p_division_id and current_row.status = 'certified' and current_row.source_snapshot = p_source_snapshot and current_row.decision_version <> btrim(p_decision_version)) then raise exception using errcode = 'PT409', message = 'A different SPOGOMI division ranking decision already exists for this source snapshot'; end if;

  for v_ranking in select value from jsonb_array_elements(p_rankings) loop
    if (v_ranking ->> 'divisionId')::uuid is distinct from p_division_id or (v_ranking ->> 'kind') not in ('points', 'butts') or (v_ranking ->> 'teamId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' or (v_ranking ->> 'rank') !~ '^[1-9][0-9]*$' or jsonb_typeof(v_ranking -> 'teamEligible') <> 'boolean' or not exists (select 1 from public.spogomi_teams where id = (v_ranking ->> 'teamId')::uuid and event_id = p_event_id and division_id = p_division_id) then raise exception using errcode = '22023', message = 'Invalid SPOGOMI division official ranking'; end if;
  end loop;
  for v_current in select * from public.spogomi_official_rankings where event_id = p_event_id and division_id = p_division_id and status = 'certified' for update loop
    if not exists (select 1 from jsonb_array_elements(p_rankings) desired where desired ->> 'kind' = v_current.kind and (desired ->> 'teamId')::uuid = v_current.team_id and (desired ->> 'rank')::integer = v_current.rank and (desired ->> 'teamEligible')::boolean = v_current.team_eligible) or v_current.decision_version <> btrim(p_decision_version) then
      update public.spogomi_official_rankings set status = 'revoked', updated_at = now() where id = v_current.id;
      insert into public.spogomi_official_ranking_history (ranking_id, event_id, division_id, team_id, kind, rank, status, action, team_eligible, decision_version, source_reference, source_snapshot, actor_clerk_id)
      values (v_current.id, v_current.event_id, v_current.division_id, v_current.team_id, v_current.kind, v_current.rank, 'revoked', 'revoked', v_current.team_eligible, v_current.decision_version, v_current.source_reference, v_current.source_snapshot, p_actor_clerk_id);
    end if;
  end loop;
  for v_ranking in select value from jsonb_array_elements(p_rankings) loop
    select * into v_existing from public.spogomi_official_rankings where event_id = p_event_id and division_id = p_division_id and kind = v_ranking ->> 'kind' and team_id = (v_ranking ->> 'teamId')::uuid and decision_version = btrim(p_decision_version) for update;
    if not found then
      insert into public.spogomi_official_rankings (event_id, division_id, team_id, kind, rank, status, team_eligible, decision_version, source_reference, source_snapshot, decided_by_clerk_id)
      values (p_event_id, p_division_id, (v_ranking ->> 'teamId')::uuid, v_ranking ->> 'kind', (v_ranking ->> 'rank')::integer, 'certified', (v_ranking ->> 'teamEligible')::boolean, btrim(p_decision_version), btrim(p_source_reference), p_source_snapshot, p_actor_clerk_id) returning * into v_existing;
      insert into public.spogomi_official_ranking_history (ranking_id, event_id, division_id, team_id, kind, rank, status, action, team_eligible, decision_version, source_reference, source_snapshot, actor_clerk_id)
      values (v_existing.id, v_existing.event_id, v_existing.division_id, v_existing.team_id, v_existing.kind, v_existing.rank, 'certified', 'certified', v_existing.team_eligible, v_existing.decision_version, v_existing.source_reference, v_existing.source_snapshot, p_actor_clerk_id);
    elsif v_existing.source_snapshot is distinct from p_source_snapshot or v_existing.rank <> (v_ranking ->> 'rank')::integer or v_existing.team_eligible <> (v_ranking ->> 'teamEligible')::boolean then
      raise exception using errcode = 'PT409', message = 'The SPOGOMI division ranking decision version is already bound to another source';
    elsif v_existing.status = 'revoked' then
      update public.spogomi_official_rankings set status = 'certified', updated_at = now() where id = v_existing.id;
      insert into public.spogomi_official_ranking_history (ranking_id, event_id, division_id, team_id, kind, rank, status, action, team_eligible, decision_version, source_reference, source_snapshot, actor_clerk_id)
      values (v_existing.id, v_existing.event_id, v_existing.division_id, v_existing.team_id, v_existing.kind, v_existing.rank, 'certified', 'reinstated', v_existing.team_eligible, v_existing.decision_version, v_existing.source_reference, v_existing.source_snapshot, p_actor_clerk_id);
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reconcile_spogomi_collection_awards_for_divisions(p_event_id uuid, p_awards jsonb, p_actor_clerk_id text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_award jsonb;
  v_existing public.spogomi_collection_awards%rowtype;
  v_event_date date;
  v_event_year integer;
  v_touched integer := 0;
  v_action text;
  v_division_id uuid;
  v_division_count integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_event_id is null or p_awards is null
     or jsonb_typeof(p_awards) <> 'array' or length(btrim(coalesce(p_actor_clerk_id, ''))) = 0 then
    raise exception using errcode = '42501', message = 'SPOGOMI recognition reconciliation is forbidden';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI event not found'; end if;
  v_event_date := (v_event.starts_at at time zone v_event.official_timezone)::date;
  v_event_year := extract(year from (v_event.starts_at at time zone v_event.official_timezone))::integer;
  select count(*)::integer into v_division_count from public.spogomi_divisions where event_id = p_event_id;
  for v_award in select value from jsonb_array_elements(p_awards) loop
    if length(btrim(coalesce(v_award ->> 'userId', ''))) = 0 or length(btrim(coalesce(v_award ->> 'badgeTypeId', ''))) = 0
       or length(btrim(coalesce(v_award ->> 'proofReference', ''))) = 0 or length(btrim(coalesce(v_award ->> 'certificationReference', ''))) = 0 then
      raise exception using errcode = '22023', message = 'Invalid SPOGOMI award proof';
    end if;
    v_division_id := nullif(v_award ->> 'divisionId', '')::uuid;
    if v_division_id is null and v_division_count = 1 then select min(id) into v_division_id from public.spogomi_divisions where event_id = p_event_id; end if;
    if v_division_count <> 1 and v_division_id is null then raise exception using errcode = '22023', message = 'A mixed SPOGOMI award requires an explicit divisionId'; end if;
    if not exists (select 1 from public.spogomi_divisions where id = v_division_id and event_id = p_event_id) then raise exception using errcode = '22023', message = 'The SPOGOMI award division is invalid'; end if;
    select * into v_existing from public.spogomi_collection_awards where user_id = v_award ->> 'userId' and event_id = p_event_id and badge_type_id = v_award ->> 'badgeTypeId' for update;
    if found then
      if v_existing.division_id is distinct from v_division_id then raise exception using errcode = 'PT409', message = 'A SPOGOMI award cannot change division without a new proof'; end if;
      if v_existing.status <> 'active' or v_existing.proof_reference is distinct from v_award ->> 'proofReference' or v_existing.certification_reference is distinct from v_award ->> 'certificationReference' or v_existing.ranking_version is distinct from nullif(v_award ->> 'rankingVersion', '') then
        v_action := case when v_existing.status <> 'active' then 'reinstated' else 'corrected' end;
        update public.spogomi_collection_awards set event_year = v_event_year, event_local_date = v_event_date, event_timezone = v_event.official_timezone, proof_reference = v_award ->> 'proofReference', certification_reference = v_award ->> 'certificationReference', ranking_version = nullif(v_award ->> 'rankingVersion', ''), status = 'active', updated_at = now() where id = v_existing.id;
        insert into public.spogomi_collection_award_history (award_id, user_id, event_id, division_id, badge_type_id, action, status, proof_reference, actor_clerk_id) values (v_existing.id, v_award ->> 'userId', p_event_id, v_division_id, v_award ->> 'badgeTypeId', v_action, 'active', v_award ->> 'proofReference', p_actor_clerk_id);
        v_touched := v_touched + 1;
      end if;
    else
      insert into public.spogomi_collection_awards (user_id, event_id, division_id, badge_type_id, event_year, event_local_date, event_timezone, proof_reference, certification_reference, ranking_version, status) values (v_award ->> 'userId', p_event_id, v_division_id, v_award ->> 'badgeTypeId', v_event_year, v_event_date, v_event.official_timezone, v_award ->> 'proofReference', v_award ->> 'certificationReference', nullif(v_award ->> 'rankingVersion', ''), 'active') returning * into v_existing;
      insert into public.spogomi_collection_award_history (award_id, user_id, event_id, division_id, badge_type_id, action, status, proof_reference, actor_clerk_id) values (v_existing.id, v_existing.user_id, v_existing.event_id, v_existing.division_id, v_existing.badge_type_id, 'awarded', 'active', v_existing.proof_reference, p_actor_clerk_id);
      v_touched := v_touched + 1;
    end if;
  end loop;
  for v_existing in select * from public.spogomi_collection_awards where event_id = p_event_id and status = 'active' for update loop
    if not exists (select 1 from jsonb_array_elements(p_awards) a where a ->> 'userId' = v_existing.user_id and a ->> 'badgeTypeId' = v_existing.badge_type_id) then
      update public.spogomi_collection_awards set status = 'replaced', updated_at = now() where id = v_existing.id;
      insert into public.spogomi_collection_award_history (award_id, user_id, event_id, division_id, badge_type_id, action, status, proof_reference, actor_clerk_id, reason) values (v_existing.id, v_existing.user_id, p_event_id, v_existing.division_id, v_existing.badge_type_id, 'replaced', 'replaced', v_existing.proof_reference, p_actor_clerk_id, 'Projection SPOGOMI corrigée ou preuve révoquée.');
      v_touched := v_touched + 1;
    end if;
  end loop;
  return v_touched;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_action_attendance_entry_field_roles(p_action_id uuid, p_entry_id uuid, p_expected_revision integer, p_role_codes text[], p_actor_clerk_id text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_action public.actions;
  v_entry public.action_attendance_entries;
  v_codes text[];
  v_prior public.action_attendance_entry_audit;
  v_before jsonb;
  v_after jsonb;
  v_requested jsonb;
  v_requested_count integer;
begin
  if p_action_id is null or p_entry_id is null or p_expected_revision is null
     or nullif(btrim(p_actor_clerk_id), '') is null or p_request_id is null then
    raise exception 'action_field_role_actor_required' using errcode = '22023';
  end if;

  select coalesce(array_agg(code order by code), '{}'::text[]), count(distinct code)::integer
    into v_codes, v_requested_count
    from unnest(coalesce(p_role_codes, '{}'::text[])) requested(code);
  if cardinality(coalesce(p_role_codes, '{}'::text[])) <> v_requested_count then
    raise exception 'action_field_role_code_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_codes) requested(code)
    where requested.code not in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead')
       or not exists (select 1 from public.action_field_role_catalog c where c.code = requested.code)) then
    raise exception 'action_field_role_code_invalid' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(code order by code), '[]'::jsonb) into v_requested
    from unnest(v_codes) requested(code);

  select * into v_action from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_field_role_lifecycle_closed' using errcode = 'P0001'; end if;

  select * into v_prior from public.action_attendance_entry_audit
   where action_id = p_action_id and request_id = p_request_id;
  if found then
    if jsonb_typeof(v_prior.before_value) is distinct from 'object'
       or jsonb_typeof(v_prior.after_value) is distinct from 'object'
       or jsonb_typeof(v_prior.after_value->'requestedRoles') is distinct from 'array'
       or nullif(v_prior.before_value->>'revision', '') is null then
      raise exception 'idempotency_audit_incomplete' using errcode = '22023';
    end if;
    if v_prior.actor_id is distinct from btrim(p_actor_clerk_id)
       or v_prior.operation is distinct from 'field_roles_set'
       or v_prior.entry_id is distinct from p_entry_id
       or v_prior.before_value->>'revision' is distinct from p_expected_revision::text
       or v_prior.after_value->'requestedRoles' is distinct from v_requested then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_prior.after_value;
  end if;

  if v_action.action_phase <> 'pre_action' or v_action.status not in ('pending', 'approved') then
    raise exception 'action_field_role_lifecycle_closed' using errcode = 'P0001';
  end if;
  select * into v_entry from public.action_attendance_entries
   where id = p_entry_id and action_id = p_action_id and deleted_at is null for update;
  if not found then raise exception 'action_attendance_entry_not_found' using errcode = 'P0002'; end if;
  if v_entry.revision <> p_expected_revision then
    raise exception 'action_attendance_entry_revision_conflict' using errcode = 'PT409';
  end if;

  select coalesce(jsonb_agg(role_code order by role_code), '[]'::jsonb) into v_before
    from public.action_field_role_assignments
   where action_id = p_action_id and attendance_entry_id = p_entry_id
     and assignment_status = 'active'
     and role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead');

  update public.action_field_role_assignments
     set assignment_status = 'revoked', assigned_by_clerk_id = btrim(p_actor_clerk_id), updated_at = timezone('utc', now())
   where action_id = p_action_id and attendance_entry_id = p_entry_id
     and assignment_status = 'active'
     and role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead')
     and not (role_code = any(v_codes));

  -- Retire only a duplicate active account row. Historical revoked account
  -- assignments stay revoked and retain their original attribution.
  update public.action_field_role_assignments legacy
     set assignment_status = 'revoked', updated_at = timezone('utc', now())
   where legacy.action_id = p_action_id and legacy.user_id = v_entry.clerk_user_id
     and legacy.attendance_entry_id is null and legacy.role_code = any(v_codes)
     and legacy.assignment_status = 'active'
     and exists (select 1 from public.action_field_role_assignments canonical
       where canonical.action_id = p_action_id and canonical.attendance_entry_id = p_entry_id
         and canonical.role_code = legacy.role_code and canonical.assignment_status = 'active');

  -- Preserve an active account-level assignment as the same row when no entry
  -- row exists; never promote revoked rows. The account-link trigger moves all
  -- account history on the canonical link operation.
  update public.action_field_role_assignments legacy
     set attendance_entry_id = p_entry_id, updated_at = timezone('utc', now())
   where legacy.action_id = p_action_id and legacy.user_id = v_entry.clerk_user_id
     and legacy.attendance_entry_id is null and legacy.role_code = any(v_codes)
     and legacy.assignment_status = 'active'
     and not exists (select 1 from public.action_field_role_assignments canonical
       where canonical.action_id = p_action_id and canonical.attendance_entry_id = p_entry_id
         and canonical.role_code = legacy.role_code and canonical.assignment_status = 'active');

  -- Re-adding a revoked role creates a new active row. Existing revoked rows
  -- remain immutable history, while already-active rows retain attribution.
  insert into public.action_field_role_assignments(action_id, user_id, attendance_entry_id, role_code, assignment_status, assigned_by_clerk_id)
  select p_action_id, v_entry.clerk_user_id, p_entry_id, requested.code, 'active', btrim(p_actor_clerk_id)
    from unnest(v_codes) requested(code)
   where not exists (select 1 from public.action_field_role_assignments existing
     where existing.action_id = p_action_id and existing.attendance_entry_id = p_entry_id
       and existing.role_code = requested.code and existing.assignment_status = 'active');

  update public.action_attendance_entries
     set revision = revision + 1, updated_at = timezone('utc', now()), updated_by = btrim(p_actor_clerk_id)
   where id = p_entry_id returning * into v_entry;
  select coalesce(jsonb_agg(role_code order by role_code), '[]'::jsonb) into v_after
    from public.action_field_role_assignments
   where action_id = p_action_id and attendance_entry_id = p_entry_id and assignment_status = 'active'
     and role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead');

  insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
  values (p_action_id, p_entry_id, btrim(p_actor_clerk_id), p_request_id, 'field_roles_set',
    jsonb_build_object('roles', v_before, 'revision', p_expected_revision),
    jsonb_build_object('roles', v_after, 'revision', v_entry.revision, 'requestedRoles', v_requested));
  return jsonb_build_object('entryId', p_entry_id, 'revision', v_entry.revision, 'roleCodes', v_after);
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_action_attendance_entry_forecast_coorganizer(p_action_id uuid, p_actor_clerk_id text, p_active_role text, p_request_id uuid, p_entry_id uuid, p_is_coorganizer boolean, p_expected_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_action public.actions;
  v_entry public.action_attendance_entries;
  v_prior public.action_attendance_entry_audit;
  v_before jsonb;
  v_after jsonb;
begin
  if nullif(btrim(p_actor_clerk_id), '') is null or p_request_id is null
     or p_action_id is null or p_entry_id is null or p_is_coorganizer is null
     or p_expected_revision is null then
    raise exception 'input_invalid' using errcode = '22023';
  end if;
  select * into v_action from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;
  if coalesce(p_active_role, '') not in ('admin', 'max')
     and v_action.created_by_clerk_id is distinct from btrim(p_actor_clerk_id)
     and not exists (select 1 from public.action_organizers
       where action_id = p_action_id and organizer_clerk_id = btrim(p_actor_clerk_id)) then
    raise exception 'action_organizer_mutation_forbidden' using errcode = '42501';
  end if;
  select * into v_prior from public.action_attendance_entry_audit
   where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_prior.actor_id <> p_actor_clerk_id or v_prior.operation <> 'forecast_coorganizer_set'
       or v_prior.entry_id <> p_entry_id then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_prior.after_value;
  end if;
  if v_action.action_phase <> 'pre_action' or v_action.status not in ('pending', 'approved') then
    raise exception 'action_field_role_lifecycle_closed' using errcode = 'P0001';
  end if;
  select * into v_entry from public.action_attendance_entries
   where action_id = p_action_id and id = p_entry_id and deleted_at is null for update;
  if not found then raise exception 'action_attendance_entry_not_found' using errcode = 'P0002'; end if;
  if v_entry.revision <> p_expected_revision then
    raise exception 'action_attendance_entry_revision_conflict' using errcode = 'PT409';
  end if;
  if v_entry.clerk_user_id is not null then
    raise exception 'coorganizer_forecast_requires_anonymous_entry' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(role_code order by role_code), '[]'::jsonb) into v_before
    from public.action_field_role_assignments
   where action_id = p_action_id and attendance_entry_id = p_entry_id
     and role_code = 'coorganizer' and assignment_status = 'active';
  if p_is_coorganizer then
    insert into public.action_field_role_assignments(
      action_id, user_id, attendance_entry_id, role_code, assignment_status, assigned_by_clerk_id
    ) values (p_action_id, null, p_entry_id, 'coorganizer', 'active', btrim(p_actor_clerk_id))
    on conflict (action_id, attendance_entry_id, role_code)
      where attendance_entry_id is not null and assignment_status = 'active' do nothing;
  else
    update public.action_field_role_assignments
       set assignment_status = 'revoked', assigned_by_clerk_id = btrim(p_actor_clerk_id),
           updated_at = timezone('utc', now())
     where action_id = p_action_id and attendance_entry_id = p_entry_id
       and role_code = 'coorganizer' and assignment_status = 'active';
  end if;
  update public.action_attendance_entries set revision = revision + 1,
    updated_at = timezone('utc', now()), updated_by = btrim(p_actor_clerk_id)
   where action_id = p_action_id and id = p_entry_id returning * into v_entry;
  select coalesce(jsonb_agg(role_code order by role_code), '[]'::jsonb) into v_after
    from public.action_field_role_assignments
   where action_id = p_action_id and attendance_entry_id = p_entry_id
     and role_code = 'coorganizer' and assignment_status = 'active';
  insert into public.action_attendance_entry_audit(
    action_id, entry_id, actor_id, request_id, operation, before_value, after_value
  ) values (
    p_action_id, p_entry_id, btrim(p_actor_clerk_id), p_request_id, 'forecast_coorganizer_set',
    jsonb_build_object('forecastCoorganizer', v_before, 'revision', p_expected_revision),
    jsonb_build_object('forecastCoorganizer', v_after, 'revision', v_entry.revision)
  );
  return jsonb_build_object('entryId', p_entry_id, 'revision', v_entry.revision,
    'roleCodes', v_after, 'forecastOnly', true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_action_attendance_team_member_leader(p_action_id uuid, p_actor_clerk_id text, p_request_id uuid, p_team_id uuid, p_entry_id uuid, p_is_leader boolean, p_expected_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_revision integer;
  v_existing_actor text;
  v_existing_operation text;
  v_existing_team_id uuid;
  v_existing_request jsonb;
  v_request jsonb;
  v_result jsonb;
  v_before jsonb;
  v_after jsonb;
  v_changed_rows integer;
begin
  if p_action_id is null or nullif(btrim(p_actor_clerk_id), '') is null
     or p_request_id is null or p_team_id is null or p_entry_id is null
     or p_is_leader is null or p_expected_revision is null then
    raise exception 'input_invalid' using errcode = '22023';
  end if;
  v_request := jsonb_build_object('teamId', p_team_id, 'entryId', p_entry_id,
    'isLeader', p_is_leader, 'expectedRevision', p_expected_revision);

  perform 1 from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;

  select after_value, actor_id, operation, team_id, after_value->'request'
    into v_result, v_existing_actor, v_existing_operation, v_existing_team_id, v_existing_request
    from public.action_attendance_team_audit
   where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_existing_actor <> p_actor_clerk_id or v_existing_operation <> 'leader_set'
       or v_existing_team_id is distinct from p_team_id
       or v_existing_request is distinct from v_request then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_result;
  end if;

  select t.revision into v_revision from public.action_attendance_teams t
   where t.action_id = p_action_id and t.id = p_team_id for update;
  if not found then raise exception 'team_not_found' using errcode = 'P0002'; end if;
  if v_revision <> p_expected_revision then
    raise exception 'revision_conflict' using errcode = 'PT409';
  end if;
  if not exists (
    select 1 from public.action_attendance_team_members m
    join public.action_attendance_entries e on e.action_id = m.action_id and e.id = m.entry_id
    where m.action_id = p_action_id and m.team_id = p_team_id and m.entry_id = p_entry_id
      and e.deleted_at is null
  ) then raise exception 'leader_not_member' using errcode = '22023'; end if;

  v_before := public.action_attendance_team_snapshot(p_action_id, array[p_team_id]);
  update public.action_attendance_team_members
     set is_leader = p_is_leader, revision = revision + 1,
         updated_by = p_actor_clerk_id, updated_at = now()
   where action_id = p_action_id and team_id = p_team_id and entry_id = p_entry_id
     and is_leader is distinct from p_is_leader;
  get diagnostics v_changed_rows = row_count;
  if v_changed_rows > 0 then
    update public.action_attendance_teams
       set revision = revision + 1, updated_by = p_actor_clerk_id, updated_at = now()
     where action_id = p_action_id and id = p_team_id;
  end if;

  v_after := jsonb_build_object('actionId', p_action_id, 'teams',
    public.action_attendance_team_snapshot(p_action_id, array[p_team_id]),
    'alreadyProcessed', false, 'request', v_request);
  insert into public.action_attendance_team_audit(
    action_id, team_id, actor_id, request_id, operation, before_value, after_value
  ) values (p_action_id, p_team_id, p_actor_clerk_id, p_request_id, 'leader_set', v_before, v_after);
  return v_after;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_action_equipment_received(p_action_id uuid, p_need_id uuid, p_expected_revision integer, p_received_quantity integer, p_actor_clerk_id text)
 RETURNS action_equipment_needs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
declare
  v_need public.action_equipment_needs;
  v_action public.actions%rowtype;
begin
  if p_received_quantity not between 0 and 10000 then
    raise exception 'action_equipment_received_quantity_invalid' using errcode = '22023';
  end if;
  if nullif(btrim(p_actor_clerk_id), '') is null then
    raise exception 'action_equipment_management_access_denied' using errcode = '42501';
  end if;

  select * into v_action from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;
  if v_action.status in ('cancelled', 'rejected') or v_action.cancelled_at is not null then
    raise exception 'action_equipment_receipt_closed' using errcode = 'P0001';
  end if;
  if not private.can_manage_action_equipment(p_action_id, btrim(p_actor_clerk_id)) then
    raise exception 'action_equipment_management_access_denied' using errcode = '42501';
  end if;

  select * into v_need from public.action_equipment_needs
  where action_id = p_action_id and id = p_need_id for update;
  if not found or not v_need.active then raise exception 'action_equipment_need_not_found' using errcode = 'P0002'; end if;
  if v_need.revision <> p_expected_revision then
    raise exception 'action_equipment_need_stale' using errcode = 'PT409';
  end if;
  if v_need.received_quantity is distinct from p_received_quantity then
    update public.action_equipment_needs set received_quantity = p_received_quantity,
      revision = revision + 1, updated_at = now()
    where action_id = p_action_id and id = p_need_id returning * into v_need;
  end if;
  return v_need;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_action_equipment_received(p_action_id uuid, p_need_id uuid, p_expected_revision integer, p_received_quantity integer)
 RETURNS action_equipment_needs
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare v_need public.action_equipment_needs; v_status public.actions.status%type;
begin
  if p_received_quantity not between 0 and 10000 then raise exception 'action_equipment_received_quantity_invalid' using errcode='22023'; end if;
  select status into v_status from public.actions where id=p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode='P0002'; end if;
  if v_status in ('cancelled','rejected') then raise exception 'action_equipment_receipt_closed' using errcode='P0001'; end if;
  select * into v_need from public.action_equipment_needs where action_id=p_action_id and id=p_need_id for update;
  if not found or not v_need.active then raise exception 'action_equipment_need_not_found' using errcode='P0002'; end if;
  if v_need.revision<>p_expected_revision then raise exception 'action_equipment_need_stale' using errcode = 'PT409'; end if;
  if v_need.received_quantity is distinct from p_received_quantity then
    update public.action_equipment_needs set received_quantity=p_received_quantity, revision=revision+1,
      updated_at=now() where action_id=p_action_id and id=p_need_id returning * into v_need;
  end if;
  return v_need;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_configure_field_operation(p_event_id uuid, p_division_id uuid, p_timezone_name text, p_regulation_version text, p_official_start_at timestamp with time zone, p_collection_limit_at timestamp with time zone, p_sorting_limit_at timestamp with time zone, p_weighing_start_at timestamp with time zone, p_weighing_end_at timestamp with time zone, p_actor_clerk_id text, p_reason text, p_provenance text, p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_operation public.spogomi_field_operations%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI field operations are server-only';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(format('%s:%s', p_event_id, p_division_id), 0));

  if not exists (
    select 1 from public.spogomi_divisions
     where id = p_division_id and event_id = p_event_id
  ) then
    raise exception using errcode = 'no_data_found', message = 'SPOGOMI division not found';
  end if;

  if not exists (
    select 1 from pg_timezone_names where name = btrim(coalesce(p_timezone_name, ''))
  ) then
    raise exception using errcode = 'check_violation', message = 'SPOGOMI timezone must be a valid IANA zone';
  end if;

  if length(btrim(coalesce(p_regulation_version, ''))) = 0
     or length(btrim(coalesce(p_actor_clerk_id, ''))) = 0
     or length(btrim(coalesce(p_reason, ''))) = 0
     or length(btrim(coalesce(p_provenance, ''))) = 0 then
    raise exception using errcode = 'check_violation', message = 'SPOGOMI operation configuration provenance is required';
  end if;

  select * into v_operation
    from public.spogomi_field_operations
   where event_id = p_event_id and division_id = p_division_id
   for update;

  if found then
    if p_expected_updated_at is null
       or v_operation.updated_at is distinct from p_expected_updated_at then
      raise exception using errcode = 'PT409', message = 'SPOGOMI field operation conflict: stale schedule snapshot';
    end if;

    update public.spogomi_field_operations
       set timezone_name = btrim(p_timezone_name),
           regulation_version = btrim(p_regulation_version),
           official_start_at = p_official_start_at,
           collection_limit_at = p_collection_limit_at,
           sorting_limit_at = p_sorting_limit_at,
           weighing_start_at = p_weighing_start_at,
           weighing_end_at = p_weighing_end_at,
           updated_by_clerk_id = btrim(p_actor_clerk_id),
           updated_at = now()
     where id = v_operation.id
       and updated_at = p_expected_updated_at
    returning * into v_operation;

    if not found then
      raise exception using errcode = 'PT409', message = 'SPOGOMI field operation conflict: stale schedule snapshot';
    end if;
  else
    if p_expected_updated_at is not null then
      raise exception using errcode = 'PT409', message = 'SPOGOMI field operation conflict: schedule was created meanwhile';
    end if;

    insert into public.spogomi_field_operations (
      event_id, division_id, timezone_name, regulation_version,
      official_start_at, collection_limit_at, sorting_limit_at,
      weighing_start_at, weighing_end_at, updated_by_clerk_id
    ) values (
      p_event_id, p_division_id, btrim(p_timezone_name), btrim(p_regulation_version),
      p_official_start_at, p_collection_limit_at, p_sorting_limit_at,
      p_weighing_start_at, p_weighing_end_at, btrim(p_actor_clerk_id)
    )
    on conflict (event_id, division_id) do nothing
    returning * into v_operation;

    if not found then
      raise exception using errcode = 'PT409', message = 'SPOGOMI field operation conflict: schedule was created meanwhile';
    end if;
  end if;

  insert into public.spogomi_field_operation_history (
    event_id, division_id, operation_id, action, phase, actor_clerk_id,
    reason, provenance, snapshot
  ) values (
    p_event_id, p_division_id, v_operation.id, 'configured', v_operation.phase,
    btrim(p_actor_clerk_id), btrim(p_reason), btrim(p_provenance), to_jsonb(v_operation)
  );

  return to_jsonb(v_operation);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_confirm_measurement_import(p_event_id uuid, p_division_id uuid, p_import_id uuid, p_selected_row_numbers integer[], p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_import public.spogomi_measurement_imports%rowtype;
  v_row record;
  v_confirmed_rows integer[];
  v_requested_rows integer[];
  v_row_count integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'SPOGOMI measurement import confirmation is server-only';
  end if;
  if length(btrim(coalesce(p_actor_clerk_id, ''))) = 0 then
    raise exception using errcode = '22023', message = 'SPOGOMI measurement import actor is required';
  end if;
  if p_selected_row_numbers is not null and cardinality(p_selected_row_numbers) = 0 then
    raise exception using errcode = '22023', message = 'SPOGOMI measurement import selection cannot be empty';
  end if;
  if p_selected_row_numbers is not null
     and cardinality(p_selected_row_numbers) <> (
       select count(distinct row_number)::integer
       from unnest(p_selected_row_numbers) as requested(row_number)
     ) then
    raise exception using errcode = '22023', message = 'SPOGOMI measurement import selection contains duplicate rows';
  end if;

  -- This row lock is the serialization boundary for two confirmations of the
  -- same reservation. The second caller observes the committed status.
  select * into v_import
    from public.spogomi_measurement_imports
   where id = p_import_id
     and event_id = p_event_id
     and division_id = p_division_id
   for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Import Excel introuvable.';
  end if;

  if v_import.status = 'confirmed' then
    if p_selected_row_numbers is not null then
      select array_agg(row_number order by row_number)
        into v_requested_rows
        from unnest(p_selected_row_numbers) as requested(row_number);
      if v_import.confirmed_row_numbers is null
         or v_requested_rows <> v_import.confirmed_row_numbers then
        raise exception using errcode = 'PT409', message = 'SPOGOMI confirmed import selection is immutable';
      end if;
    end if;
    return jsonb_build_object('imported', 0, 'alreadyConfirmed', true);
  end if;
  if v_import.status <> 'previewed' then
    raise exception using errcode = '40901', message = 'SPOGOMI measurement import is not confirmable';
  end if;

  select count(*)::integer
    into v_row_count
    from public.spogomi_measurement_import_rows r
   where r.import_id = p_import_id
     and r.event_id = p_event_id
     and r.division_id = p_division_id
     and r.selected
     and (p_selected_row_numbers is null or r.row_number = any(p_selected_row_numbers));
  if v_row_count = 0 then
    raise exception using errcode = '22023', message = 'Aucune ligne admissible sélectionnée.';
  end if;
  if p_selected_row_numbers is not null
     and v_row_count <> cardinality(p_selected_row_numbers) then
    raise exception using errcode = '22023', message = 'La sélection contient une ligne absente ou non admissible';
  end if;

  if exists (
    select 1
      from public.spogomi_measurement_import_rows r
      left join public.spogomi_teams t
        on t.id = r.team_id and t.event_id = r.event_id and t.division_id = r.division_id
      left join public.spogomi_category_rules c
        on c.id = r.category_rule_id and c.event_id = r.event_id and c.division_id = r.division_id
     where r.import_id = p_import_id
       and r.event_id = p_event_id
       and r.division_id = p_division_id
       and r.selected
       and (p_selected_row_numbers is null or r.row_number = any(p_selected_row_numbers))
       and (
         r.team_id is null
         or r.category_rule_id is null
         or r.measurement_kind is null
         or length(btrim(coalesce(r.unit, ''))) = 0
         or length(btrim(coalesce(r.measurement_method, ''))) = 0
         or length(btrim(coalesce(r.provenance, ''))) = 0
         or jsonb_typeof(r.diagnostics) <> 'array'
         or jsonb_array_length(r.diagnostics) <> 0
         or num_nonnulls(r.quantity, r.mass_grams, r.object_count) <> 1
         or (r.measurement_kind = 'mass' and (r.mass_grams is null or r.quantity is not null or r.object_count is not null))
         or (r.measurement_kind = 'count' and (r.object_count is null or r.quantity is not null or r.mass_grams is not null))
         or (r.measurement_kind = 'volume' and (r.quantity is null or r.mass_grams is not null or r.object_count is not null))
         or coalesce(r.quantity, r.mass_grams, r.object_count) < 0
         or (r.measurement_kind = 'count' and r.object_count <> trunc(r.object_count))
         or t.id is null
         or c.id is null
         or c.measurement_kind <> r.measurement_kind
         or c.unit <> r.unit
       )
  ) then
    raise exception using errcode = '23514', message = 'SPOGOMI measurement import contains an invalid selected row';
  end if;

  if exists (
    select 1
      from public.spogomi_measurement_import_rows r
     where r.import_id = p_import_id
       and r.event_id = p_event_id
       and r.division_id = p_division_id
       and r.selected
       and (p_selected_row_numbers is null or r.row_number = any(p_selected_row_numbers))
     group by r.team_id, r.category_rule_id
    having count(*) > 1
  ) then
    raise exception using errcode = '23514', message = 'SPOGOMI measurement import contains conflicting duplicate rows';
  end if;

  select array_agg(r.row_number order by r.row_number)
    into v_confirmed_rows
    from public.spogomi_measurement_import_rows r
   where r.import_id = p_import_id
     and r.event_id = p_event_id
     and r.division_id = p_division_id
     and r.selected
     and (p_selected_row_numbers is null or r.row_number = any(p_selected_row_numbers));

  -- Every call below is part of this function's transaction. A failure in any
  -- row rolls back all revisions, history entries and the confirmation marker.
  for v_row in
    select r.*
      from public.spogomi_measurement_import_rows r
     where r.import_id = p_import_id
       and r.event_id = p_event_id
       and r.division_id = p_division_id
       and r.selected
       and (p_selected_row_numbers is null or r.row_number = any(p_selected_row_numbers))
     order by r.row_number
  loop
    perform public.spogomi_upsert_operational_measurement(
      p_event_id,
      p_division_id,
      v_row.team_id,
      v_row.category_rule_id,
      v_row.measurement_kind,
      v_row.unit,
      v_row.quantity,
      v_row.mass_grams,
      v_row.object_count,
      v_row.measurement_method,
      v_row.provenance,
      'import_excel',
      format('import:%s:row:%s', p_import_id, v_row.row_number),
      p_actor_clerk_id,
      'Import Excel confirmé après aperçu'
    );
  end loop;

  update public.spogomi_measurement_imports
     set status = 'confirmed',
         confirmed_at = now(),
         confirmed_row_numbers = v_confirmed_rows
   where id = p_import_id
     and status = 'previewed';
  if not found then
    raise exception using errcode = 'PT409', message = 'SPOGOMI measurement import confirmation lost its reservation';
  end if;
  return jsonb_build_object('imported', v_row_count, 'alreadyConfirmed', false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_confirm_team_composition_v2(p_event_id uuid, p_expected_revision bigint, p_assignments jsonb, p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_explicit_division_id uuid := nullif(current_setting('spogomi.explicit_division_id', true), '')::uuid;
  v_default_division_id uuid;
  v_division_count integer;
  v_assignment_count integer;
  v_registered_count integer;
  v_changed_count integer;
  v_revision bigint;
begin
  -- PURPOSE: atomically confirm explicit team proposals inside typed divisions.
  -- CALLER: server-only composition confirmation after organizer authorization.
  -- AUTHORIZATION_BOUNDARY: service_role only; HTTP AuthN/AuthZ remains outside SQL.
  -- IDEMPOTENCY: replayed participant/division assignments return already_processed.
  -- ATOMICITY: parent/division locks, team writes, participant moves and history share one transaction.
  -- FAILURE_BEHAVIOR: missing division context, stale revision, cross-division references and invalid sizes abort.
  -- SEARCH_PATH: fixed to pg_catalog, public.
  -- GRANTS: service_role only.
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI composition confirmation requires the server role';
  end if;
  if p_actor_clerk_id is null or length(btrim(p_actor_clerk_id)) = 0 or jsonb_typeof(p_assignments) <> 'array' then
    raise exception using errcode = 'invalid_parameter_value', message = 'A valid composition actor and JSON array are required';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found'; end if;
  if v_event.composition_revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'SPOGOMI composition changed since preview';
  end if;
  if v_event.state not in ('draft', 'registration_open') then
    raise exception using errcode = 'check_violation', message = 'SPOGOMI composition confirmation is only available during preparation';
  end if;
  perform 1 from public.spogomi_divisions where event_id = p_event_id for update;
  select count(*)::integer, (array_agg(id order by id))[1]
    into v_division_count, v_default_division_id
    from public.spogomi_divisions where event_id = p_event_id;
  if v_division_count <> (case when v_event.mode = 'mixed' then 2 else 1 end) then
    raise exception using errcode = 'check_violation', message = 'The SPOGOMI edition has an invalid division set';
  end if;
  if v_explicit_division_id is not null then
    if not exists (select 1 from public.spogomi_divisions where id = v_explicit_division_id and event_id = p_event_id) then
      raise exception using errcode = 'P0002', message = 'SPOGOMI division not found';
    end if;
    if exists (select 1 from jsonb_array_elements(p_assignments) item where (item ->> 'divisionId')::uuid is distinct from v_explicit_division_id) then
      raise exception using errcode = 'check_violation', message = 'Every composition assignment must match the explicit division';
    end if;
    v_default_division_id := v_explicit_division_id;
  end if;
  if v_event.mode = 'mixed' and exists (select 1 from jsonb_array_elements(p_assignments) item where nullif(item ->> 'divisionId', '') is null) then
    raise exception using errcode = 'check_violation', message = 'A mixed SPOGOMI proposal requires an explicit divisionId for every participant';
  end if;
  select count(*) into v_assignment_count from jsonb_array_elements(p_assignments);
  select count(*) into v_registered_count
    from public.spogomi_participants
   where event_id = p_event_id
     and registration_status = 'registered'
     and (v_explicit_division_id is null or division_id = v_explicit_division_id);
  if v_assignment_count <> v_registered_count then
    raise exception using errcode = 'check_violation', message = 'Every registered ticket must appear exactly once in the proposal';
  end if;
  if exists (
    select 1 from (select nullif(item ->> 'participantId', '')::uuid as participant_id from jsonb_array_elements(p_assignments) item) assignments
    group by participant_id having count(*) <> 1 or participant_id is null
  ) then raise exception using errcode = 'check_violation', message = 'A team proposal contains duplicate or invalid participants'; end if;
  if exists (
    select 1 from public.spogomi_participants participant
     where participant.event_id = p_event_id
       and participant.registration_status = 'registered'
       and (v_explicit_division_id is null or participant.division_id = v_explicit_division_id)
       and not exists (select 1 from jsonb_array_elements(p_assignments) item where (item ->> 'participantId')::uuid = participant.id)
  ) then raise exception using errcode = 'check_violation', message = 'A registered ticket is missing from the proposal'; end if;
  if exists (
    select 1
      from jsonb_array_elements(p_assignments) item
      left join public.spogomi_participants participant on participant.id = (item ->> 'participantId')::uuid and participant.event_id = p_event_id
      left join public.spogomi_divisions division on division.id = coalesce(nullif(item ->> 'divisionId', '')::uuid, v_default_division_id) and division.event_id = p_event_id
     where participant.id is null or division.id is null or participant.division_id <> division.id
  ) then raise exception using errcode = 'check_violation', message = 'Every participant must be assigned to its explicit SPOGOMI division'; end if;
  if exists (select 1 from jsonb_array_elements(p_assignments) item where item ->> 'teamNumber' is not null and ((item ->> 'teamNumber')::integer < 1)) then
    raise exception using errcode = 'check_violation', message = 'A proposed team number is invalid';
  end if;
  if exists (
    select 1 from (
      select coalesce(nullif(item ->> 'divisionId', '')::uuid, v_default_division_id) division_id, (item ->> 'teamNumber')::integer team_number, count(*) member_count
        from jsonb_array_elements(p_assignments) item where item ->> 'teamNumber' is not null
       group by coalesce(nullif(item ->> 'divisionId', '')::uuid, v_default_division_id), (item ->> 'teamNumber')::integer
    ) sizes join public.spogomi_divisions division on division.id = sizes.division_id
    where division.division_type = 'world_cup' and sizes.member_count <> 3
  ) then raise exception using errcode = 'check_violation', message = 'World Cup teams require exactly three members'; end if;
  if exists (
    select 1 from (
      select coalesce(nullif(item ->> 'divisionId', '')::uuid, v_default_division_id) division_id, (item ->> 'teamNumber')::integer team_number, count(*) member_count
        from jsonb_array_elements(p_assignments) item where item ->> 'teamNumber' is not null
       group by coalesce(nullif(item ->> 'divisionId', '')::uuid, v_default_division_id), (item ->> 'teamNumber')::integer
    ) sizes join public.spogomi_divisions division on division.id = sizes.division_id
    where division.division_type = 'casual'
      and ((v_event.team_size_config -> 'casual' ->> 'minMembers') is not null and sizes.member_count < (v_event.team_size_config -> 'casual' ->> 'minMembers')::integer
        or (v_event.team_size_config -> 'casual' ->> 'maxMembers') is not null and sizes.member_count > (v_event.team_size_config -> 'casual' ->> 'maxMembers')::integer)
  ) then raise exception using errcode = 'check_violation', message = 'A Casual team is outside the event bounds'; end if;
  if exists (
    select 1 from public.spogomi_teams team
     where team.event_id = p_event_id
       and (v_explicit_division_id is null or team.division_id = v_explicit_division_id)
       and public.spogomi_team_requires_composition_correction(p_event_id, team.id)
  ) then raise exception using errcode = 'PT409', message = 'A SPOGOMI team requires an explicit audited correction procedure'; end if;

  perform set_config('spogomi.composition_write_context', 'composition_confirm', true);
  insert into public.spogomi_teams(event_id, division_id, team_number, public_name, composition_state)
  select p_event_id, proposal.division_id, proposal.team_number, 'Équipe ' || proposal.team_number::text, 'draft'
    from (select distinct coalesce(nullif(item ->> 'divisionId', '')::uuid, v_default_division_id) division_id, (item ->> 'teamNumber')::integer team_number
            from jsonb_array_elements(p_assignments) item where item ->> 'teamNumber' is not null) proposal
  on conflict (event_id, division_id, team_number) do nothing;
  with assignments as (
    select nullif(item ->> 'participantId', '')::uuid participant_id, coalesce(nullif(item ->> 'divisionId', '')::uuid, v_default_division_id) division_id, nullif(item ->> 'teamNumber', '')::integer team_number
      from jsonb_array_elements(p_assignments) item
  )
  update public.spogomi_participants participant set team_id = team.id, division_id = assignments.division_id, updated_at = now()
    from assignments left join public.spogomi_teams team on team.event_id = p_event_id and team.division_id = assignments.division_id and team.team_number = assignments.team_number
   where participant.id = assignments.participant_id and participant.event_id = p_event_id and participant.team_id is distinct from team.id;
  get diagnostics v_changed_count = row_count;
  select composition_revision into v_revision from public.spogomi_events where id = p_event_id;
  if v_changed_count = 0 then return jsonb_build_object('already_processed', true, 'compositionRevision', v_revision); end if;
  insert into public.spogomi_team_composition_history(event_id, division_id, revision, actor_clerk_id, assignments)
  select p_event_id, assignments.division_id, v_revision, p_actor_clerk_id,
         jsonb_agg(jsonb_build_object('participantId', assignments.participant_id, 'divisionId', assignments.division_id, 'teamNumber', assignments.team_number) order by assignments.participant_id)
    from (select nullif(item ->> 'participantId', '')::uuid participant_id, coalesce(nullif(item ->> 'divisionId', '')::uuid, v_default_division_id) division_id, nullif(item ->> 'teamNumber', '')::integer team_number from jsonb_array_elements(p_assignments) item) assignments
   group by assignments.division_id
  on conflict (event_id, division_id, revision) do nothing;
  return jsonb_build_object('already_processed', false, 'compositionRevision', v_revision, 'changedParticipants', v_changed_count);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_create_manual_place_for_division(p_event_id uuid, p_division_id uuid, p_expected_revision bigint, p_private_label text, p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_participant public.spogomi_participants%rowtype;
  v_label text := public.spogomi_normalize_team_public_name(nullif(btrim(coalesce(p_private_label, '')), ''));
  v_revision bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI place creation requires the server role';
  end if;
  if p_actor_clerk_id is null or length(btrim(p_actor_clerk_id)) = 0 then
    raise exception using errcode = 'check_violation', message = 'A composition actor is required';
  end if;
  if v_label is null or length(v_label) = 0 or length(v_label) > 160 or v_label ~ '[[:cntrl:]]' then
    raise exception using errcode = 'check_violation', message = 'The private place label must contain between 1 and 160 characters';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found'; end if;
  if v_event.composition_revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'SPOGOMI composition changed since the page was loaded';
  end if;
  if v_event.state not in ('draft', 'registration_open') then
    raise exception using errcode = 'check_violation', message = 'SPOGOMI places can only be created during preparation';
  end if;
  if not exists (select 1 from public.spogomi_divisions where id = p_division_id and event_id = p_event_id) then
    raise exception using errcode = 'check_violation', message = 'The selected SPOGOMI division is invalid';
  end if;

  insert into public.spogomi_participants(event_id, division_id, source_system, display_name, identity_status, registration_status, attendance_status, account_link_status)
  values (p_event_id, p_division_id, 'manual_roster', v_label, 'unknown', 'registered', 'unknown', 'unlinked')
  returning * into v_participant;
  select composition_revision into v_revision from public.spogomi_events where id = p_event_id;
  insert into public.spogomi_team_composition_mutation_audit(event_id, division_id, revision, action, actor_clerk_id, participant_id, details)
  values (p_event_id, p_division_id, v_revision, 'manual_place_create', p_actor_clerk_id, v_participant.id, jsonb_build_object('source', 'organizer_preparation'));
  return jsonb_build_object('already_processed', false, 'participant', jsonb_build_object('id', v_participant.id, 'divisionId', v_participant.division_id, 'displayName', v_participant.display_name, 'teamId', v_participant.team_id), 'compositionRevision', v_revision);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_create_team_for_division(p_event_id uuid, p_division_id uuid, p_expected_revision bigint, p_public_name text, p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_team public.spogomi_teams%rowtype;
  v_name text;
  v_team_number integer;
  v_revision bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI team creation requires the server role';
  end if;
  if p_actor_clerk_id is null or length(btrim(p_actor_clerk_id)) = 0 then
    raise exception using errcode = 'check_violation', message = 'A composition actor is required';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found'; end if;
  if v_event.composition_revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'SPOGOMI composition changed since the page was loaded';
  end if;
  if v_event.state not in ('draft', 'registration_open') then
    raise exception using errcode = 'check_violation', message = 'SPOGOMI teams can only be created during preparation';
  end if;
  if not exists (select 1 from public.spogomi_divisions where id = p_division_id and event_id = p_event_id) then
    raise exception using errcode = 'check_violation', message = 'The selected SPOGOMI division is invalid';
  end if;

  v_team_number := coalesce((select max(team_number) + 1 from public.spogomi_teams where event_id = p_event_id and division_id = p_division_id), 1);
  v_name := public.spogomi_normalize_team_public_name(nullif(btrim(coalesce(p_public_name, '')), ''));
  if v_name is null or length(v_name) = 0 then v_name := 'Équipe ' || v_team_number::text; end if;
  if length(v_name) > 60 or v_name ~ '[[:cntrl:]]' then
    raise exception using errcode = 'check_violation', message = 'The team public name must contain between 1 and 60 characters';
  end if;
  if exists (select 1 from public.spogomi_teams where event_id = p_event_id and division_id = p_division_id and public.spogomi_team_public_name_key(public_name) = public.spogomi_team_public_name_key(v_name)) then
    raise exception using errcode = 'unique_violation', message = 'This team public name is already used in this division';
  end if;

  insert into public.spogomi_teams(event_id, division_id, team_number, public_name, composition_state)
  values (p_event_id, p_division_id, v_team_number, v_name, 'draft')
  returning * into v_team;
  select composition_revision into v_revision from public.spogomi_events where id = p_event_id;
  insert into public.spogomi_team_composition_mutation_audit(event_id, division_id, revision, action, actor_clerk_id, team_id, details)
  values (p_event_id, p_division_id, v_revision, 'team_create', p_actor_clerk_id, v_team.id, jsonb_build_object('source', 'organizer_preparation', 'publicName', v_name));
  return jsonb_build_object('already_processed', false, 'team', jsonb_build_object('id', v_team.id, 'divisionId', v_team.division_id, 'teamNumber', v_team.team_number, 'publicName', v_team.public_name, 'compositionState', v_team.composition_state), 'compositionRevision', v_revision);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_decide_team_application(p_event_id uuid, p_application_id uuid, p_actor_clerk_id text, p_decision text, p_reason text, p_expected_revision bigint, p_team_challenge_decision text, p_team_challenge_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_app public.spogomi_team_applications%rowtype; v_config public.spogomi_team_selection_config%rowtype; v_selected integer; v_revision bigint;
begin
  if coalesce(auth.role(),'') <> 'service_role' or p_decision is null or p_decision not in ('selected','waitlisted','rejected') or nullif(btrim(p_reason),'') is null or length(p_reason)>1000 or p_expected_revision is null or p_team_challenge_decision is null or p_team_challenge_decision not in ('pending','approved','rejected') or (p_team_challenge_decision='pending' and p_team_challenge_reason is not null) or (p_team_challenge_decision<>'pending' and (nullif(btrim(p_team_challenge_reason),'') is null or length(p_team_challenge_reason)>1000)) or (p_decision='selected' and p_team_challenge_decision<>'approved') then raise exception using errcode='22023',message='spogomi_team_application_decision_invalid'; end if;
  perform 1 from public.spogomi_events where id=p_event_id for update;
  if not found or not public.spogomi_actor_is_event_organizer(p_event_id,p_actor_clerk_id) then raise exception using errcode='42501',message='spogomi_team_application_organizer_required'; end if;
  select * into v_app from public.spogomi_team_applications where id=p_application_id and event_id=p_event_id for update;
  if not found or v_app.status in ('withdrawn','converted') then raise exception using errcode='P0002',message='spogomi_team_application_unavailable'; end if;
  if v_app.decision_revision<>p_expected_revision then raise exception using errcode = 'PT409',message='spogomi_team_application_decision_stale'; end if;
  select * into v_config from public.spogomi_team_selection_config where event_id=p_event_id and enabled for update;
  if not found then raise exception using errcode='42501',message='spogomi_team_selection_disabled'; end if;
  if p_decision='selected' and v_app.status<>'selected' and v_config.maximum_selected_teams is not null then
    select count(*) into v_selected from public.spogomi_team_applications where event_id=p_event_id and status in ('selected','converted');
    if v_selected>=v_config.maximum_selected_teams then raise exception using errcode='23514',message='spogomi_team_selection_capacity_reached'; end if;
  end if;
  v_revision:=v_app.decision_revision+1;
  update public.spogomi_team_applications set status=p_decision,decision_revision=v_revision,updated_at=now() where id=p_application_id;
  insert into public.spogomi_team_application_decisions(application_id,event_id,division_id,decision_revision,decision,team_challenge_decision,team_challenge_reason,reason,actor_clerk_id) values(p_application_id,p_event_id,v_app.division_id,v_revision,p_decision,p_team_challenge_decision,nullif(btrim(p_team_challenge_reason),''),btrim(p_reason),btrim(p_actor_clerk_id));
  insert into public.spogomi_team_application_events(application_id,event_type,actor_clerk_id,details) values(p_application_id,'decision',btrim(p_actor_clerk_id),jsonb_build_object('decision',p_decision,'teamChallengeDecision',p_team_challenge_decision,'teamChallengeReason',p_team_challenge_reason,'revision',v_revision,'reason',btrim(p_reason)));
  return jsonb_build_object('applicationId',p_application_id,'status',p_decision,'revision',v_revision,'actorClerkId',p_actor_clerk_id,'decidedAt',now());
end; $function$;

CREATE OR REPLACE FUNCTION public.spogomi_decide_team_challenge(p_event_id uuid, p_division_id uuid, p_team_id uuid, p_submission_id uuid, p_actor_clerk_id text, p_decision text, p_reason text, p_expected_decision_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_snapshot jsonb; v_submission public.spogomi_team_challenge_submissions%rowtype; v_revision bigint; v_id uuid;
begin
  if coalesce(auth.role(),'')<>'service_role' or p_expected_decision_revision is null or p_decision is null or p_decision not in ('approved','rejected') or nullif(btrim(p_reason),'') is null or length(p_reason)>1000 then raise exception using errcode='22023',message='spogomi_team_challenge_decision_invalid'; end if;
  perform 1 from public.spogomi_events where id=p_event_id for update;
  if not found then raise exception using errcode='P0002',message='spogomi_event_not_found'; end if;
  if not public.spogomi_actor_is_event_organizer(p_event_id,p_actor_clerk_id) then raise exception using errcode='42501',message='spogomi_team_challenge_organizer_required'; end if;
  select * into v_submission from public.spogomi_team_challenge_submissions where id=p_submission_id and event_id=p_event_id and division_id=p_division_id and team_id=p_team_id for update;
  if not found or v_submission.source_application_id is not null then raise exception using errcode='P0002',message='spogomi_team_challenge_submission_not_found'; end if;
  if exists(select 1 from public.spogomi_team_challenge_submissions newer where newer.team_id=p_team_id and newer.submission_revision>v_submission.submission_revision) then raise exception using errcode = 'PT409',message='spogomi_team_challenge_submission_stale'; end if;
  if p_decision='approved' then
    v_snapshot:=public.spogomi_current_world_cup_team_evidence(p_event_id,p_division_id,p_team_id);
    if v_snapshot->>'status'<>'ready' or v_snapshot->>'compositionSignature' is distinct from v_submission.team_composition_signature
      or (v_snapshot->>'registrationContractRevision')::bigint<>v_submission.registration_contract_revision
      or v_snapshot->>'regulationVersion'<>v_submission.regulation_version or v_snapshot->>'quizVersion'<>v_submission.quiz_version
      or to_jsonb(v_submission.quiz_proof_ids) is distinct from (v_snapshot->'quizProofIds') then
      raise exception using errcode = 'PT409',message='spogomi_team_validation_evidence_stale'; end if;
  end if;
  select coalesce(max(decision_revision),0) into v_revision from public.spogomi_team_challenge_decisions where team_id=p_team_id;
  if v_revision<>p_expected_decision_revision then raise exception using errcode = 'PT409',message='spogomi_team_challenge_decision_stale'; end if;
  if p_decision='approved' and not exists(select 1 from storage.objects where bucket_id=v_submission.photo_bucket_id and name=v_submission.photo_storage_path) then raise exception using errcode='23514',message='spogomi_team_challenge_photo_missing'; end if;
  v_revision:=v_revision+1;
  insert into public.spogomi_team_challenge_decisions(event_id,division_id,team_id,submission_id,decision_revision,decision,reason,actor_clerk_id)
  values(p_event_id,p_division_id,p_team_id,p_submission_id,v_revision,p_decision,btrim(p_reason),btrim(p_actor_clerk_id)) returning id into v_id;
  return jsonb_build_object('decisionId',v_id,'revision',v_revision,'decision',p_decision,'decidedAt',now(),'actorClerkId',btrim(p_actor_clerk_id));
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_ensure_parent_divisions(p_event_id uuid, p_mode text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_type text;
  v_types text[];
  v_result jsonb;
  v_is_mixed boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI division creation requires the server role';
  end if;
  if p_mode not in ('casual', 'world_cup', 'mixed') then
    raise exception using errcode = 'invalid_parameter_value', message = 'Invalid SPOGOMI parent mode';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'SPOGOMI parent edition not found';
  end if;
  if v_event.mode <> p_mode then
    raise exception using errcode = 'PT409', message = 'SPOGOMI parent mode cannot change during creation recovery';
  end if;
  v_is_mixed := p_mode = 'mixed';
  v_types := case when v_is_mixed then array['casual', 'world_cup'] else array[p_mode] end;
  foreach v_type in array v_types loop
    insert into public.spogomi_divisions (
      id, event_id, division_type, division_key,
      regulation_version, regulation_status, regulation_source_reference,
      regulation_config, team_size_config
    ) values (
      md5(p_event_id::text || ':' || v_type)::uuid, p_event_id, v_type, v_type,
      case when v_is_mixed then 'pending' else v_event.regulation_version end,
      case when v_is_mixed then 'incomplete' else v_event.regulation_status end,
      case when v_is_mixed then null else v_event.regulation_source_reference end,
      case when v_is_mixed then '{}'::jsonb else v_event.regulation_config end,
      case when v_is_mixed then '{}'::jsonb else v_event.team_size_config end
    ) on conflict (event_id, division_type) do nothing;
  end loop;
  perform public.spogomi_assert_parent_divisions(p_event_id);
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'type', division_type) order by division_type), '[]'::jsonb)
    into v_result from public.spogomi_divisions where event_id = p_event_id;
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_lock_team_composition_for_division(p_event_id uuid, p_division_id uuid, p_expected_revision bigint, p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_division public.spogomi_divisions%rowtype;
  v_team_count integer;
  v_revision bigint;
  v_all_locked boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI composition locking requires the server role';
  end if;
  if p_actor_clerk_id is null or length(btrim(p_actor_clerk_id)) = 0 then
    raise exception using errcode = 'check_violation', message = 'A composition actor is required';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found'; end if;
  if v_event.composition_revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'SPOGOMI composition changed since the page was loaded';
  end if;
  select * into v_division from public.spogomi_divisions where id = p_division_id and event_id = p_event_id for update;
  if not found then raise exception using errcode = 'foreign_key_violation', message = 'SPOGOMI division not found'; end if;
  select count(*)::integer into v_team_count from public.spogomi_teams where event_id = p_event_id and division_id = p_division_id;
  if v_team_count = 0 then raise exception using errcode = 'check_violation', message = 'SPOGOMI composition locking requires prepared teams'; end if;
  if exists (select 1 from public.spogomi_teams where event_id = p_event_id and division_id = p_division_id and composition_state not in ('draft', 'locked')) then
    raise exception using errcode = 'PT409', message = 'SPOGOMI division lock state is inconsistent';
  end if;
  if exists (select 1 from public.spogomi_participants where event_id = p_event_id and division_id = p_division_id and registration_status = 'registered' and team_id is null) then
    raise exception using errcode = 'check_violation', message = 'Every registered SPOGOMI place must be assigned before locking';
  end if;
  if v_division.division_type = 'world_cup' and exists (
    select 1 from public.spogomi_teams team
    left join public.spogomi_participants participant on participant.team_id = team.id and participant.event_id = p_event_id and participant.division_id = p_division_id and participant.registration_status = 'registered'
    where team.event_id = p_event_id and team.division_id = p_division_id
    group by team.id having count(participant.id) <> 3
  ) then raise exception using errcode = 'check_violation', message = 'World Cup teams require exactly three members'; end if;
  if v_division.division_type = 'casual' and exists (
    select 1 from (select team.id, count(participant.id) member_count from public.spogomi_teams team left join public.spogomi_participants participant on participant.team_id = team.id and participant.event_id = p_event_id and participant.division_id = p_division_id and participant.registration_status = 'registered' where team.event_id = p_event_id and team.division_id = p_division_id group by team.id) sizes
    where (v_event.team_size_config -> 'casual' ->> 'minMembers') is not null and sizes.member_count < (v_event.team_size_config -> 'casual' ->> 'minMembers')::integer
       or (v_event.team_size_config -> 'casual' ->> 'maxMembers') is not null and sizes.member_count > (v_event.team_size_config -> 'casual' ->> 'maxMembers')::integer
  ) then raise exception using errcode = 'check_violation', message = 'A Casual team is outside the event bounds'; end if;
  perform set_config('spogomi.composition_write_context', 'composition_lock', true);
  update public.spogomi_teams set composition_state = 'locked', updated_at = now() where event_id = p_event_id and division_id = p_division_id;
  select composition_revision into v_revision from public.spogomi_events where id = p_event_id;
  insert into public.spogomi_team_composition_mutation_audit(event_id, division_id, revision, action, actor_clerk_id, details)
  values (p_event_id, p_division_id, v_revision, 'composition_lock', p_actor_clerk_id, jsonb_build_object('teamCount', v_team_count));
  select not exists (select 1 from public.spogomi_teams where event_id = p_event_id and composition_state <> 'locked') into v_all_locked;
  if v_all_locked then update public.spogomi_events set state = 'composition_locked', updated_at = now() where id = p_event_id; end if;
  return jsonb_build_object('already_processed', false, 'locked', true, 'divisionId', p_division_id, 'allDivisionsLocked', v_all_locked, 'teamCount', v_team_count, 'compositionRevision', v_revision);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_lock_team_composition(p_event_id uuid, p_expected_revision bigint, p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_team_count integer;
  v_revision bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI composition locking requires the server role'; end if;
  if p_actor_clerk_id is null or length(btrim(p_actor_clerk_id)) = 0 then raise exception using errcode = 'check_violation', message = 'A composition actor is required'; end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found'; end if;
  if v_event.composition_revision <> p_expected_revision then raise exception using errcode = 'PT409', message = 'SPOGOMI composition changed since the page was loaded'; end if;
  perform 1 from public.spogomi_divisions where event_id = p_event_id for update;
  select count(*) into v_team_count from public.spogomi_teams where event_id = p_event_id;
  if v_event.state = 'composition_locked' then
    if exists (select 1 from public.spogomi_teams where event_id = p_event_id and composition_state <> 'locked') then raise exception using errcode = 'PT409', message = 'SPOGOMI event and team lock state are inconsistent'; end if;
    return jsonb_build_object('already_processed', true, 'locked', true, 'teamCount', v_team_count, 'compositionRevision', v_event.composition_revision);
  end if;
  if v_event.state not in ('draft', 'registration_open') or v_team_count = 0 then raise exception using errcode = 'check_violation', message = 'SPOGOMI composition locking requires prepared teams'; end if;
  if exists (select 1 from public.spogomi_teams where event_id = p_event_id and composition_state <> 'draft') then raise exception using errcode = 'PT409', message = 'SPOGOMI team lock state is inconsistent'; end if;
  if exists (select 1 from public.spogomi_participants where event_id = p_event_id and registration_status = 'registered' and team_id is null) then raise exception using errcode = 'check_violation', message = 'Every registered SPOGOMI place must be assigned before locking'; end if;
  if exists (
    select 1 from public.spogomi_teams team join public.spogomi_divisions division on division.id = team.division_id and division.event_id = team.event_id
    left join public.spogomi_participants participant on participant.team_id = team.id and participant.event_id = p_event_id and participant.division_id = team.division_id and participant.registration_status = 'registered'
    where team.event_id = p_event_id and division.division_type = 'world_cup' group by team.id having count(participant.id) <> 3
  ) then raise exception using errcode = 'check_violation', message = 'World Cup teams require exactly three members'; end if;
  if exists (
    select 1 from (
      select team.id, count(participant.id) member_count from public.spogomi_teams team join public.spogomi_divisions division on division.id = team.division_id and division.event_id = team.event_id
      left join public.spogomi_participants participant on participant.team_id = team.id and participant.event_id = p_event_id and participant.division_id = team.division_id and participant.registration_status = 'registered'
      where team.event_id = p_event_id and division.division_type = 'casual' group by team.id
    ) sizes
    where (v_event.team_size_config -> 'casual' ->> 'minMembers') is not null and sizes.member_count < (v_event.team_size_config -> 'casual' ->> 'minMembers')::integer
       or (v_event.team_size_config -> 'casual' ->> 'maxMembers') is not null and sizes.member_count > (v_event.team_size_config -> 'casual' ->> 'maxMembers')::integer
  ) then raise exception using errcode = 'check_violation', message = 'A Casual team is outside the event bounds'; end if;
  perform set_config('spogomi.composition_write_context', 'composition_lock', true);
  update public.spogomi_teams set composition_state = 'locked', updated_at = now() where event_id = p_event_id;
  update public.spogomi_events set state = 'composition_locked', updated_at = now() where id = p_event_id;
  select composition_revision into v_revision from public.spogomi_events where id = p_event_id;
  insert into public.spogomi_team_composition_mutation_audit(event_id, division_id, revision, action, actor_clerk_id, details)
  select p_event_id, division.id, v_revision, 'composition_lock', p_actor_clerk_id, jsonb_build_object('teamCount', count(team.id), 'registeredParticipantCount', count(participant.id))
    from public.spogomi_divisions division left join public.spogomi_teams team on team.event_id = p_event_id and team.division_id = division.id
    left join public.spogomi_participants participant on participant.event_id = p_event_id and participant.division_id = division.id and participant.registration_status = 'registered'
   where division.event_id = p_event_id group by division.id;
  return jsonb_build_object('already_processed', false, 'locked', true, 'teamCount', v_team_count, 'compositionRevision', v_revision);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_move_participant_to_team(p_event_id uuid, p_participant_id uuid, p_team_id uuid, p_expected_revision bigint, p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_participant public.spogomi_participants%rowtype;
  v_team public.spogomi_teams%rowtype;
  v_revision bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'SPOGOMI team moves require the server role';
  end if;
  if p_actor_clerk_id is null or length(btrim(p_actor_clerk_id)) = 0 then
    raise exception using errcode = '23514', message = 'A composition actor is required';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found or v_event.composition_revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'SPOGOMI composition changed since the page was loaded';
  end if;
  if v_event.state not in ('draft', 'registration_open') then
    raise exception using errcode = '23514', message = 'SPOGOMI composition changes require preparation state';
  end if;
  select * into v_participant from public.spogomi_participants where id = p_participant_id and event_id = p_event_id for update;
  if not found or v_participant.registration_status <> 'registered' then
    raise exception using errcode = 'P0002', message = 'Registered SPOGOMI participant not found';
  end if;
  if p_team_id is not null then
    select * into v_team from public.spogomi_teams where id = p_team_id and event_id = p_event_id for update;
    if not found or v_team.division_id <> v_participant.division_id then
      raise exception using errcode = '23514', message = 'The target team must belong to the participant division';
    end if;
    if v_team.composition_state <> 'draft' or v_team.certified_submission_id is not null then
      raise exception using errcode = '23514', message = 'A locked SPOGOMI team requires an explicit audited correction procedure';
    end if;
  end if;
  if v_participant.team_id is not distinct from p_team_id then
    return jsonb_build_object('already_processed', true, 'participantId', p_participant_id, 'teamId', p_team_id, 'divisionId', v_participant.division_id, 'compositionRevision', v_event.composition_revision);
  end if;
  perform set_config('spogomi.composition_write_context', 'composition_single_move', true);
  update public.spogomi_participants set team_id = p_team_id, updated_at = now() where id = p_participant_id and event_id = p_event_id;
  select composition_revision into v_revision from public.spogomi_events where id = p_event_id;
  insert into public.spogomi_team_composition_mutation_audit(event_id, division_id, revision, action, actor_clerk_id, participant_id, previous_team_id, team_id, details)
  values (p_event_id, v_participant.division_id, v_revision, 'manual_move', p_actor_clerk_id, p_participant_id, v_participant.team_id, p_team_id, jsonb_build_object('source', 'organizer_preparation'));
  return jsonb_build_object('already_processed', false, 'participantId', p_participant_id, 'teamId', p_team_id, 'divisionId', v_participant.division_id, 'compositionRevision', v_revision);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_open_registration(p_event_id uuid, p_expected_revision bigint, p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_readiness jsonb;
  v_policy jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' or length(btrim(coalesce(p_actor_clerk_id, ''))) = 0 then
    raise exception using errcode = '42501', message = 'SPOGOMI registration opening is forbidden';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI event not found'; end if;
  if v_event.composition_revision <> p_expected_revision then raise exception using errcode = 'PT409', message = 'The SPOGOMI preparation revision changed'; end if;
  if v_event.state <> 'draft' then raise exception using errcode = '23514', message = 'Les inscriptions ne peuvent être ouvertes que depuis un brouillon'; end if;
  if v_event.public_visibility <> 'published' then raise exception using errcode = '42501', message = 'La fiche publique doit être publiée avant l’ouverture des inscriptions'; end if;
  v_readiness := public.spogomi_registration_readiness(p_event_id);
  if coalesce((v_readiness ->> 'ready')::boolean, false) = false then
    raise exception using errcode = '23514', message = 'spogomi_registration_readiness_incomplete';
  end if;
  v_policy := coalesce(v_event.regulation_config -> 'registrationPolicy', '{}'::jsonb) || jsonb_build_object('directRegistrationOpen', true);
  perform set_config('spogomi.composition_write_context', 'registration_open', true);
  update public.spogomi_events
     set state = 'registration_open',
         regulation_config = jsonb_set(coalesce(regulation_config, '{}'::jsonb), '{registrationPolicy}', v_policy, true),
         composition_revision = composition_revision + 1,
         updated_at = now()
   where id = p_event_id;
  select * into v_event from public.spogomi_events where id = p_event_id;
  return to_jsonb(v_event);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_reconcile_cachan_ticket_rows_legacy(p_event_id uuid, p_roster_import_id uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  -- PURPOSE: reconcile one Cachan ticket export while preserving each ticket UUID.
  -- CALLER: server-only import confirmation after Clerk organizer authorization.
  -- AUTHORIZATION_BOUNDARY: service_role only; RLS remains enabled on private tables.
  -- IDEMPOTENCY: same import row and fingerprint replay without a second history event.
  -- ATOMICITY: event lock, participant mutations and both histories share this transaction.
  -- FAILURE_BEHAVIOR: any SQL error rolls back every mutation; retry uses preserved rows.
  -- SEARCH_PATH: fixed to pg_catalog, public.
  -- GRANTS: execute is revoked from public roles and granted only to service_role below.
  v_event public.spogomi_events%rowtype;
  v_import public.spogomi_roster_imports%rowtype;
  v_prior public.spogomi_participants%rowtype;
  v_history public.spogomi_roster_import_rows%rowtype;
  v_row jsonb;
  v_row_number integer;
  v_external_reference text;
  v_source_row_id text;
  v_source_fingerprint text;
  v_order_reference text;
  v_order_alternative_reference text;
  v_ticket_status text;
  v_ticket_deleted boolean;
  v_name text;
  v_group_preference text;
  v_participant_id uuid;
  v_prior_created_at timestamptz;
  v_previous_cancelled boolean;
  v_new_cancelled boolean;
  v_cancellation_changed boolean;
  v_human_decision boolean;
  v_stale_replay boolean;
  v_has_prior boolean;
  v_has_history boolean;
  v_registration_status text;
  v_participant_ids jsonb := '{}'::jsonb;
  v_changed_rows jsonb := '[]'::jsonb;
  v_conflict_rows jsonb := '[]'::jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using
      errcode = 'insufficient_privilege',
      message = 'SPOGOMI ticket reconciliation requires the server role';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception using
      errcode = 'invalid_parameter_value',
      message = 'Cachan ticket rows must be a JSON array';
  end if;

  -- Serialise all imports for one event. This also makes the external-reference
  -- lookup and the stale-import comparison observe one current database state.
  select * into v_event
    from public.spogomi_events
   where id = p_event_id
   for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found';
  end if;

  select * into v_import
    from public.spogomi_roster_imports
   where id = p_roster_import_id
     and event_id = p_event_id
   for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'SPOGOMI roster import not found';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(p_rows) item
     group by item ->> 'externalReference'
    having count(*) > 1
  ) then
    raise exception using errcode = 'unique_violation', message = 'A Cachan ticket reference appears more than once in the import';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(p_rows) item
     group by (item ->> 'rowNumber')::integer
    having count(*) > 1
  ) then
    raise exception using errcode = 'unique_violation', message = 'A source row appears more than once in the import';
  end if;

  for v_row in
    select value
      from jsonb_array_elements(p_rows)
     order by (value ->> 'rowNumber')::integer
  loop
    v_row_number := nullif(v_row ->> 'rowNumber', '')::integer;
    v_external_reference := nullif(btrim(v_row ->> 'externalReference'), '');
    v_source_row_id := nullif(v_row ->> 'sourceRowId', '');
    v_source_fingerprint := nullif(btrim(v_row ->> 'sourceFingerprint'), '');
    v_order_reference := nullif(v_row ->> 'orderReference', '');
    v_order_alternative_reference := nullif(v_row ->> 'orderAlternativeReference', '');
    v_ticket_status := nullif(v_row ->> 'ticketStatus', '');
    v_name := nullif(v_row ->> 'name', '');
    v_group_preference := nullif(v_row ->> 'groupPreference', '');

    if v_row_number is null or v_row_number <= 1 or v_external_reference is null or v_source_fingerprint is null then
      raise exception using errcode = 'check_violation', message = 'A Cachan ticket row is missing its stable reference or fingerprint';
    end if;
    if v_row ->> 'sourceSystem' is distinct from 'cachan_ticketing' then
      raise exception using errcode = 'check_violation', message = 'The atomic ticket reconciler accepts Cachan ticket rows only';
    end if;
    if jsonb_typeof(v_row -> 'ticketDeleted') <> 'boolean' then
      raise exception using errcode = 'check_violation', message = 'The ticket deletion state must be explicit';
    end if;
    v_ticket_deleted := (v_row ->> 'ticketDeleted')::boolean;

    -- A source-row collision is never silently overwritten. An identical
    -- history row is the only replay that may continue without writing it again.
    select * into v_history
      from public.spogomi_roster_import_rows
     where roster_import_id = p_roster_import_id
       and source_row_number = v_row_number
     for update;
    v_has_history := found;
    if v_has_history then
      if v_history.source_fingerprint is distinct from v_source_fingerprint
         or v_history.source_snapshot ->> 'externalReference' is distinct from v_external_reference then
        raise exception using errcode = 'PT409', message = 'A confirmed Cachan import row changed while it was being replayed';
      end if;
      v_participant_id := v_history.participant_id;
      v_participant_ids := v_participant_ids || jsonb_build_object(v_external_reference, v_participant_id::text);
      continue;
    end if;

    select * into v_prior
      from public.spogomi_participants
     where event_id = p_event_id
       and source_system = 'cachan_ticketing'
       and external_reference = v_external_reference
     for update;
    v_has_prior := found;
    v_stale_replay := false;
    if v_has_prior and v_prior.roster_import_id is not null and v_prior.roster_import_id <> p_roster_import_id then
      select created_at into v_prior_created_at
        from public.spogomi_roster_imports
       where id = v_prior.roster_import_id
         and event_id = p_event_id;
      v_stale_replay := v_prior_created_at is not null and v_prior_created_at > v_import.created_at;
    end if;

    if not v_has_prior then
      v_new_cancelled := v_ticket_deleted or coalesce(v_ticket_status, '') ~* 'annul|cancel|supprim|deleted|refus|refund';
      insert into public.spogomi_participants(
        event_id, external_reference, source_system, roster_import_id,
        source_row_number, source_row_id, source_fingerprint,
        group_preference, display_name, ticket_status, ticket_deleted,
        identity_status, registration_status, attendance_status, account_link_status
      ) values (
        p_event_id, v_external_reference, 'cachan_ticketing', p_roster_import_id,
        v_row_number, v_source_row_id, v_source_fingerprint,
        v_group_preference, v_name, v_ticket_status, v_ticket_deleted,
        case when v_name is null then 'unknown' else 'identified' end,
        case when v_new_cancelled then 'withdrawn' else 'registered' end,
        'unknown', 'unlinked'
      )
      returning id into v_participant_id;
    elsif not v_stale_replay then
      v_previous_cancelled := v_prior.ticket_deleted or coalesce(v_prior.ticket_status, '') ~* 'annul|cancel|supprim|deleted|refus|refund';
      v_new_cancelled := v_ticket_deleted or coalesce(v_ticket_status, '') ~* 'annul|cancel|supprim|deleted|refus|refund';
      v_cancellation_changed := v_previous_cancelled is distinct from v_new_cancelled;
      v_human_decision := v_prior.attendance_status <> 'unknown'
        or v_prior.account_link_status = 'verified'
        or v_prior.clerk_id is not null
        or v_prior.identity_status = 'identified'
        or v_prior.team_id is not null;
      v_registration_status := v_prior.registration_status;
      if v_cancellation_changed and v_new_cancelled and not v_human_decision then
        v_registration_status := 'withdrawn';
      elsif v_cancellation_changed and not v_new_cancelled and v_prior.registration_status = 'withdrawn' then
        v_registration_status := 'registered';
      end if;

      update public.spogomi_participants
         set roster_import_id = p_roster_import_id,
             source_row_number = v_row_number,
             source_row_id = v_source_row_id,
             source_fingerprint = v_source_fingerprint,
             external_reference = v_external_reference,
             order_reference = v_order_reference,
             order_alternative_reference = v_order_alternative_reference,
             source_system = 'cachan_ticketing',
             ticket_status = v_ticket_status,
             ticket_deleted = v_ticket_deleted,
             registration_status = v_registration_status,
             updated_at = now()
       where id = v_prior.id
         and event_id = p_event_id;
      v_participant_id := v_prior.id;

      if v_cancellation_changed then
        insert into public.spogomi_roster_import_changes(event_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
        values (p_event_id, p_roster_import_id, v_participant_id,
          case when v_new_cancelled then 'ticket_cancelled' else 'ticket_reactivated' end,
          to_jsonb(v_prior), v_row)
        on conflict (roster_import_id, participant_id, change_kind) do nothing;
        v_changed_rows := v_changed_rows || to_jsonb(v_row_number);
        if v_human_decision and v_new_cancelled then
          insert into public.spogomi_roster_import_changes(event_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
          values (p_event_id, p_roster_import_id, v_participant_id, 'ticket_cancellation_conflict', to_jsonb(v_prior), v_row)
          on conflict (roster_import_id, participant_id, change_kind) do nothing;
          v_conflict_rows := v_conflict_rows || to_jsonb(v_row_number);
        end if;
      end if;
      if v_prior.ticket_status is distinct from v_ticket_status then
        insert into public.spogomi_roster_import_changes(event_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
        values (p_event_id, p_roster_import_id, v_participant_id, 'ticket_status_changed', to_jsonb(v_prior), v_row)
        on conflict (roster_import_id, participant_id, change_kind) do nothing;
        v_changed_rows := v_changed_rows || to_jsonb(v_row_number);
      end if;
      if v_prior.order_reference is distinct from v_order_reference then
        insert into public.spogomi_roster_import_changes(event_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
        values (p_event_id, p_roster_import_id, v_participant_id, 'ticket_order_changed', to_jsonb(v_prior), v_row)
        on conflict (roster_import_id, participant_id, change_kind) do nothing;
        v_changed_rows := v_changed_rows || to_jsonb(v_row_number);
      end if;
      if v_prior.order_alternative_reference is distinct from v_order_alternative_reference then
        insert into public.spogomi_roster_import_changes(event_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
        values (p_event_id, p_roster_import_id, v_participant_id, 'ticket_advanced_order_changed', to_jsonb(v_prior), v_row)
        on conflict (roster_import_id, participant_id, change_kind) do nothing;
        v_changed_rows := v_changed_rows || to_jsonb(v_row_number);
      end if;
      if v_prior.display_name is distinct from v_name then
        insert into public.spogomi_roster_import_changes(event_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
        values (p_event_id, p_roster_import_id, v_participant_id, 'ticket_identity_changed', to_jsonb(v_prior), v_row)
        on conflict (roster_import_id, participant_id, change_kind) do nothing;
        v_changed_rows := v_changed_rows || to_jsonb(v_row_number);
      end if;
    else
      v_participant_id := v_prior.id;
    end if;

    v_participant_ids := v_participant_ids || jsonb_build_object(v_external_reference, v_participant_id::text);
    insert into public.spogomi_roster_import_rows(
      event_id, roster_import_id, participant_id, source_row_number,
      source_row_id, source_fingerprint, source_snapshot
    ) values (
      p_event_id, p_roster_import_id, v_participant_id, v_row_number,
      v_source_row_id, v_source_fingerprint, v_row
    );
  end loop;

  return jsonb_build_object(
    'participantIdsByReference', v_participant_ids,
    'changedRows', v_changed_rows,
    'conflictRows', v_conflict_rows
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_reconcile_cachan_ticket_rows(p_event_id uuid, p_roster_import_id uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  -- PURPOSE: reconcile one Cachan ticket export while preserving each ticket UUID,
  -- division scope, complete commercial references, and the distinction between source data and decisions.
  -- CALLER: server-only import confirmation after Clerk organizer authorization.
  -- AUTHORIZATION_BOUNDARY: service_role only; RLS remains enabled on private tables.
  -- IDEMPOTENCY: same import row and fingerprint replay without a second history event.
  -- ATOMICITY: event lock, participant mutations and both histories share this transaction.
  -- FAILURE_BEHAVIOR: any SQL error rolls back every mutation; retry uses preserved rows.
  -- SEARCH_PATH: fixed to pg_catalog, public.
  -- GRANTS: execute is revoked from public roles and granted only to service_role below.
  v_event public.spogomi_events%rowtype;
  v_import public.spogomi_roster_imports%rowtype;
  v_prior public.spogomi_participants%rowtype;
  v_history public.spogomi_roster_import_rows%rowtype;
  v_division_id uuid;
  v_row jsonb;
  v_row_number integer;
  v_external_reference text;
  v_source_row_id text;
  v_source_fingerprint text;
  v_order_reference text;
  v_order_alternative_reference text;
  v_ticket_status text;
  v_ticket_deleted boolean;
  v_name text;
  v_group_preference text;
  v_participant_id uuid;
  v_prior_created_at timestamptz;
  v_previous_cancelled boolean;
  v_new_cancelled boolean;
  v_cancellation_changed boolean;
  v_source_withdrawal_proven boolean;
  v_human_decision boolean;
  v_stale_replay boolean;
  v_has_prior boolean;
  v_has_history boolean;
  v_composition_protected boolean;
  v_post_lock_conflict boolean;
  v_registration_status text;
  v_participant_ids jsonb := '{}'::jsonb;
  v_changed_rows jsonb := '[]'::jsonb;
  v_conflict_rows jsonb := '[]'::jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI ticket reconciliation requires the server role';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception using errcode = 'invalid_parameter_value', message = 'Cachan ticket rows must be a JSON array';
  end if;

  select * into v_event
    from public.spogomi_events
   where id = p_event_id
   for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found';
  end if;
  select v_event.state not in ('draft', 'registration_open')
      or exists (
        select 1
          from public.spogomi_teams team
         where team.event_id = p_event_id
           and public.spogomi_team_requires_composition_correction(p_event_id, team.id)
      )
    into v_composition_protected;

  select * into v_import
    from public.spogomi_roster_imports
   where id = p_roster_import_id
     and event_id = p_event_id
   for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'SPOGOMI roster import not found';
  end if;
  v_division_id := v_import.division_id;
  if v_division_id is null then
    raise exception using errcode = 'check_violation', message = 'SPOGOMI roster import is missing division_id';
  end if;

  -- The event lock serializes ticket reconciliation with composition locking.
  -- The lifecycle trigger below uses this transaction-local context to allow
  -- only the source-owned reconciliation path to retain commercial history.
  perform set_config('spogomi.composition_write_context', 'ticket_reconciliation', true);

  if exists (
    select 1
      from jsonb_array_elements(p_rows) item
     group by item ->> 'externalReference'
     having count(*) > 1
  ) then
    raise exception using errcode = 'unique_violation', message = 'A Cachan ticket reference appears more than once in the import';
  end if;
  if exists (
    select 1
      from jsonb_array_elements(p_rows) item
     group by (item ->> 'rowNumber')::integer
     having count(*) > 1
  ) then
    raise exception using errcode = 'unique_violation', message = 'A source row appears more than once in the import';
  end if;

  for v_row in
    select value
      from jsonb_array_elements(p_rows)
     order by (value ->> 'rowNumber')::integer
  loop
    v_row_number := nullif(v_row ->> 'rowNumber', '')::integer;
    v_external_reference := nullif(btrim(v_row ->> 'externalReference'), '');
    v_source_row_id := nullif(v_row ->> 'sourceRowId', '');
    v_source_fingerprint := nullif(btrim(v_row ->> 'sourceFingerprint'), '');
    v_order_reference := nullif(v_row ->> 'orderReference', '');
    v_order_alternative_reference := nullif(v_row ->> 'orderAlternativeReference', '');
    v_ticket_status := nullif(v_row ->> 'ticketStatus', '');
    v_name := nullif(v_row ->> 'name', '');
    v_group_preference := nullif(v_row ->> 'groupPreference', '');

    if v_row_number is null or v_row_number <= 1 or v_external_reference is null or v_source_fingerprint is null then
      raise exception using errcode = 'check_violation', message = 'A Cachan ticket row is missing its stable reference or fingerprint';
    end if;
    if v_row ->> 'sourceSystem' is distinct from 'cachan_ticketing' then
      raise exception using errcode = 'check_violation', message = 'The atomic ticket reconciler accepts Cachan ticket rows only';
    end if;
    if jsonb_typeof(v_row -> 'ticketDeleted') <> 'boolean' then
      raise exception using errcode = 'check_violation', message = 'The ticket deletion state must be explicit';
    end if;
    v_ticket_deleted := (v_row ->> 'ticketDeleted')::boolean;

    select * into v_history
      from public.spogomi_roster_import_rows
     where roster_import_id = p_roster_import_id
       and source_row_number = v_row_number
      for update;
    v_has_history := found;
    if v_has_history then
      if v_history.source_fingerprint is distinct from v_source_fingerprint
         or v_history.source_snapshot ->> 'externalReference' is distinct from v_external_reference then
        raise exception using errcode = 'PT409', message = 'A confirmed Cachan import row changed while it was being replayed';
      end if;
      v_participant_id := v_history.participant_id;
      v_participant_ids := v_participant_ids || jsonb_build_object(v_external_reference, v_participant_id::text);
      continue;
    end if;

    select * into v_prior
      from public.spogomi_participants
     where event_id = p_event_id
       and source_system = 'cachan_ticketing'
       and external_reference = v_external_reference
      for update;
    v_has_prior := found;
    if v_has_prior and v_prior.division_id is distinct from v_division_id then
      raise exception using errcode = 'check_violation', message = 'A Cachan ticket reference cannot cross SPOGOMI divisions';
    end if;
    v_stale_replay := false;
    if v_has_prior and v_prior.roster_import_id is not null and v_prior.roster_import_id <> p_roster_import_id then
      select created_at into v_prior_created_at
        from public.spogomi_roster_imports
       where id = v_prior.roster_import_id
         and event_id = p_event_id;
      v_stale_replay := v_prior_created_at is not null and v_prior_created_at > v_import.created_at;
    end if;

    if not v_has_prior then
      v_new_cancelled := public.spogomi_ticket_is_cancelled(v_ticket_status, v_ticket_deleted);
      insert into public.spogomi_participants(
        event_id, division_id, external_reference, source_system, roster_import_id,
        source_row_number, source_row_id, source_fingerprint,
        group_preference, display_name, order_reference, order_alternative_reference,
        ticket_status, ticket_deleted,
        identity_status, registration_status, attendance_status, account_link_status
      ) values (
        p_event_id, v_division_id, v_external_reference, 'cachan_ticketing', p_roster_import_id,
        v_row_number, v_source_row_id, v_source_fingerprint,
        v_group_preference, v_name, v_order_reference, v_order_alternative_reference,
        v_ticket_status, v_ticket_deleted,
        'unknown',
        case when v_new_cancelled or v_composition_protected then 'withdrawn' else 'registered' end,
        'unknown', 'unlinked'
      )
      returning id into v_participant_id;
      if v_composition_protected then
        insert into public.spogomi_roster_import_changes(event_id, division_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
        values (p_event_id, v_division_id, p_roster_import_id, v_participant_id, 'ticket_composition_lock_conflict', '{}'::jsonb, v_row)
        on conflict (roster_import_id, participant_id, change_kind) do nothing;
        v_conflict_rows := v_conflict_rows || to_jsonb(v_row_number);
      end if;
      if v_new_cancelled then
        insert into public.spogomi_roster_import_changes(event_id, division_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
        values (p_event_id, v_division_id, p_roster_import_id, v_participant_id, 'ticket_cancelled', '{}'::jsonb, v_row)
        on conflict (roster_import_id, participant_id, change_kind) do nothing;
      end if;
    elsif not v_stale_replay then
      v_previous_cancelled := public.spogomi_ticket_is_cancelled(v_prior.ticket_status, v_prior.ticket_deleted);
      v_new_cancelled := public.spogomi_ticket_is_cancelled(v_ticket_status, v_ticket_deleted);
      v_cancellation_changed := v_previous_cancelled is distinct from v_new_cancelled;
      select exists (
        select 1
          from public.spogomi_roster_import_changes history_row
         where history_row.event_id = p_event_id
           and history_row.participant_id = v_prior.id
           and history_row.change_kind = 'ticket_cancelled'
           and history_row.current_snapshot ->> 'ticketStatus' is not distinct from v_prior.ticket_status
           and coalesce((history_row.current_snapshot ->> 'ticketDeleted')::boolean, false) is not distinct from coalesce(v_prior.ticket_deleted, false)
      ) into v_source_withdrawal_proven;
      v_human_decision := public.spogomi_participant_has_human_decision(
        v_prior.attendance_status,
        v_prior.account_link_status,
        v_prior.clerk_id,
        v_prior.identity_status,
        v_prior.team_id,
        v_prior.registration_status,
        v_source_withdrawal_proven
      );
      v_registration_status := v_prior.registration_status;
      v_post_lock_conflict := v_composition_protected and v_cancellation_changed;
      if v_cancellation_changed and v_new_cancelled and not v_human_decision then
        v_registration_status := 'withdrawn';
      elsif v_cancellation_changed and not v_new_cancelled and v_prior.registration_status = 'withdrawn' and not v_human_decision then
        v_registration_status := 'registered';
      end if;
      if v_post_lock_conflict then
        -- Commercial facts remain importable, but eligibility cannot change
        -- after the official composition boundary without arbitration.
        v_registration_status := v_prior.registration_status;
      end if;

      update public.spogomi_participants
         set roster_import_id = p_roster_import_id,
             source_row_number = v_row_number,
             source_row_id = v_source_row_id,
             source_fingerprint = v_source_fingerprint,
             external_reference = v_external_reference,
             order_reference = v_order_reference,
             order_alternative_reference = v_order_alternative_reference,
             group_preference = case when v_row ? 'groupPreference' then v_group_preference else v_prior.group_preference end,
             source_system = 'cachan_ticketing',
             ticket_status = v_ticket_status,
             ticket_deleted = v_ticket_deleted,
             registration_status = v_registration_status,
             updated_at = now()
       where id = v_prior.id
         and event_id = p_event_id;
      v_participant_id := v_prior.id;

      if v_cancellation_changed then
        insert into public.spogomi_roster_import_changes(event_id, division_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
        values (p_event_id, v_division_id, p_roster_import_id, v_participant_id,
          case when v_new_cancelled then 'ticket_cancelled' else 'ticket_reactivated' end,
          to_jsonb(v_prior), v_row)
        on conflict (roster_import_id, participant_id, change_kind) do nothing;
        v_changed_rows := v_changed_rows || to_jsonb(v_row_number);
        if v_human_decision and v_new_cancelled then
          insert into public.spogomi_roster_import_changes(event_id, division_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
          values (p_event_id, v_division_id, p_roster_import_id, v_participant_id, 'ticket_cancellation_conflict', to_jsonb(v_prior), v_row)
          on conflict (roster_import_id, participant_id, change_kind) do nothing;
          v_conflict_rows := v_conflict_rows || to_jsonb(v_row_number);
        end if;
        if v_post_lock_conflict then
          insert into public.spogomi_roster_import_changes(event_id, division_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
          values (p_event_id, v_division_id, p_roster_import_id, v_participant_id, 'ticket_composition_lock_conflict', to_jsonb(v_prior), v_row)
          on conflict (roster_import_id, participant_id, change_kind) do nothing;
          v_conflict_rows := v_conflict_rows || to_jsonb(v_row_number);
        end if;
      end if;
      if v_prior.ticket_status is distinct from v_ticket_status then
        insert into public.spogomi_roster_import_changes(event_id, division_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
        values (p_event_id, v_division_id, p_roster_import_id, v_participant_id, 'ticket_status_changed', to_jsonb(v_prior), v_row)
        on conflict (roster_import_id, participant_id, change_kind) do nothing;
        v_changed_rows := v_changed_rows || to_jsonb(v_row_number);
      end if;
      if v_prior.order_reference is distinct from v_order_reference then
        insert into public.spogomi_roster_import_changes(event_id, division_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
        values (p_event_id, v_division_id, p_roster_import_id, v_participant_id, 'ticket_order_changed', to_jsonb(v_prior), v_row)
        on conflict (roster_import_id, participant_id, change_kind) do nothing;
        v_changed_rows := v_changed_rows || to_jsonb(v_row_number);
      end if;
      if v_prior.order_alternative_reference is distinct from v_order_alternative_reference then
        insert into public.spogomi_roster_import_changes(event_id, division_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
        values (p_event_id, v_division_id, p_roster_import_id, v_participant_id, 'ticket_advanced_order_changed', to_jsonb(v_prior), v_row)
        on conflict (roster_import_id, participant_id, change_kind) do nothing;
        v_changed_rows := v_changed_rows || to_jsonb(v_row_number);
      end if;
      if v_prior.display_name is distinct from v_name then
        insert into public.spogomi_roster_import_changes(event_id, division_id, roster_import_id, participant_id, change_kind, previous_snapshot, current_snapshot)
        values (p_event_id, v_division_id, p_roster_import_id, v_participant_id, 'ticket_identity_changed', to_jsonb(v_prior), v_row)
        on conflict (roster_import_id, participant_id, change_kind) do nothing;
        v_changed_rows := v_changed_rows || to_jsonb(v_row_number);
      end if;
    else
      v_participant_id := v_prior.id;
    end if;

    v_participant_ids := v_participant_ids || jsonb_build_object(v_external_reference, v_participant_id::text);
    insert into public.spogomi_roster_import_rows(
      event_id, division_id, roster_import_id, participant_id, source_row_number,
      source_row_id, source_fingerprint, source_snapshot
    ) values (
      p_event_id, v_division_id, p_roster_import_id, v_participant_id, v_row_number,
      v_source_row_id, v_source_fingerprint, v_row
    );
  end loop;

  return jsonb_build_object(
    'participantIdsByReference', v_participant_ids,
    'changedRows', v_changed_rows,
    'conflictRows', v_conflict_rows
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_rename_team_public_name(p_event_id uuid, p_team_id uuid, p_expected_public_name text, p_public_name text, p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_team public.spogomi_teams%rowtype;
  v_public_name text;
begin
  -- AUTHORIZATION_BOUNDARY: the HTTP route authenticates and authorizes the organizer;
  -- this RPC remains service_role-only and checks event/team ownership in the transaction.
  -- ATOMICITY: event lock, stale-name check, collision check, update and audit commit together.
  -- IDEMPOTENCY: the canonical same-value replay returns without a second audit row.
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI team renames require the server role';
  end if;
  if p_actor_clerk_id is null or length(btrim(p_actor_clerk_id)) = 0 then
    raise exception using errcode = 'check_violation', message = 'A rename actor is required';
  end if;
  if p_expected_public_name is null then
    raise exception using errcode = 'check_violation', message = 'The expected team public name is required';
  end if;
  if p_public_name is null or btrim(p_public_name) = '' then
    raise exception using errcode = 'check_violation', message = 'The team public name is required';
  end if;
  if p_public_name ~ '[[:cntrl:]]' then
    raise exception using errcode = 'check_violation', message = 'The team public name cannot contain control characters';
  end if;

  v_public_name := public.spogomi_normalize_team_public_name(p_public_name);
  if length(v_public_name) = 0 or char_length(v_public_name) > 60 then
    raise exception using errcode = 'check_violation', message = 'The team public name must contain between 1 and 60 characters';
  end if;

  select * into v_event
    from public.spogomi_events
   where id = p_event_id
   for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found';
  end if;

  select * into v_team
    from public.spogomi_teams
   where id = p_team_id
     and event_id = p_event_id
   for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'SPOGOMI team not found for this event';
  end if;

  if public.spogomi_normalize_team_public_name(v_team.public_name) is distinct from public.spogomi_normalize_team_public_name(p_expected_public_name)
     and public.spogomi_normalize_team_public_name(v_team.public_name) is distinct from v_public_name then
    raise exception using errcode = 'PT409', message = 'The team public name changed since the page was loaded';
  end if;

  if public.spogomi_normalize_team_public_name(v_team.public_name) is not distinct from v_public_name then
    return jsonb_build_object(
      'already_processed', true,
      'id', v_team.id,
      'event_id', v_team.event_id,
      'team_number', v_team.team_number,
      'public_name', v_team.public_name,
      'composition_state', v_team.composition_state,
      'certified_submission_id', v_team.certified_submission_id
    );
  end if;

  if exists (
    select 1
      from public.spogomi_teams other_team
     where other_team.event_id = p_event_id
       and other_team.id <> p_team_id
       and public.spogomi_team_public_name_key(other_team.public_name) = public.spogomi_team_public_name_key(v_public_name)
  ) then
    raise exception using errcode = 'unique_violation', message = 'This team public name is already used in this event';
  end if;

  perform set_config('spogomi.team_name_write_context', 'team_name_rename', true);
  update public.spogomi_teams
     set public_name = v_public_name
   where id = p_team_id
     and event_id = p_event_id;

  insert into public.admin_operations_audit(
    operation_id, at, actor_user_id, operation_type, outcome, target_id, details
  ) values (
    gen_random_uuid()::text,
    now(),
    p_actor_clerk_id,
    'spogomi_team_name_rename',
    'success',
    p_team_id::text,
    jsonb_build_object(
      'eventId', p_event_id,
      'teamId', p_team_id,
      'teamNumber', v_team.team_number,
      'previousPublicName', v_team.public_name,
      'publicName', v_public_name
    )
  );

  select * into v_team from public.spogomi_teams where id = p_team_id and event_id = p_event_id;
  return jsonb_build_object(
    'already_processed', false,
    'id', v_team.id,
    'event_id', v_team.event_id,
    'team_number', v_team.team_number,
    'public_name', v_team.public_name,
    'composition_state', v_team.composition_state,
    'certified_submission_id', v_team.certified_submission_id
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_review_team_submission_for_division(p_event_id uuid, p_division_id uuid, p_team_id uuid, p_submission_id uuid, p_decision text, p_reviewer_clerk_id text, p_reason text, p_actor_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_submission public.spogomi_result_submissions%rowtype;
  v_previous_certified uuid;
  v_division public.spogomi_divisions%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_decision not in ('certified', 'rejected') or p_actor_kind not in ('organizer', 'referee')
     or not exists (select 1 from public.spogomi_divisions where id = p_division_id and event_id = p_event_id)
     or not exists (select 1 from public.spogomi_teams where id = p_team_id and event_id = p_event_id and division_id = p_division_id) then
    raise exception using errcode = '42501', message = 'SPOGOMI review division is forbidden';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_team_id::text, 0));
  select * into v_division from public.spogomi_divisions where id = p_division_id and event_id = p_event_id for update;
  select * into v_submission from public.spogomi_result_submissions where id = p_submission_id and event_id = p_event_id and team_id = p_team_id and division_id = p_division_id for update;
  if not found or v_submission.status <> 'submitted' then raise exception using errcode = 'PT409', message = 'Submission is no longer awaiting review'; end if;
  if p_decision = 'certified' then
    if not public.spogomi_division_regulation_is_complete(p_event_id, p_division_id, v_division.regulation_version) or v_submission.regulation_version <> v_division.regulation_version then
      raise exception using errcode = '23514', message = 'A complete matching division regulation is required for certification';
    end if;
    if exists (select 1 from public.spogomi_category_rules c where c.event_id = p_event_id and c.division_id = p_division_id and (c.is_complete = false or not exists (select 1 from public.spogomi_result_items i where i.submission_id = v_submission.id and i.division_id = p_division_id and i.category_rule_id = c.id and i.quantity is not null and length(btrim(i.provenance)) > 0 and length(btrim(coalesce(i.measurement_method, ''))) > 0))) then
      raise exception using errcode = '23514', message = 'Every complete category in the division must have a measured item';
    end if;
    select certified_submission_id into v_previous_certified from public.spogomi_teams where id = p_team_id and event_id = p_event_id and division_id = p_division_id for update;
    update public.spogomi_result_submissions set status = 'certified', certified_by_clerk_id = p_reviewer_clerk_id, certified_at = now() where id = v_submission.id;
    update public.spogomi_teams set certified_submission_id = v_submission.id, updated_at = now() where id = p_team_id and event_id = p_event_id and division_id = p_division_id;
    if v_previous_certified is not null and v_previous_certified <> v_submission.id then update public.spogomi_result_submissions set status = 'superseded', updated_at = now() where id = v_previous_certified and division_id = p_division_id and status = 'certified'; end if;
  else
    update public.spogomi_result_submissions set status = 'rejected', updated_at = now() where id = v_submission.id;
  end if;
  insert into public.spogomi_result_reviews (event_id, division_id, submission_id, decision, reviewer_clerk_id, reason, replaces_submission_id)
  values (p_event_id, p_division_id, v_submission.id, p_decision, p_reviewer_clerk_id, p_reason, v_previous_certified);
  insert into public.spogomi_result_audit_events (event_id, division_id, team_id, submission_id, action, actor_kind, actor_clerk_id, details)
  values (p_event_id, p_division_id, p_team_id, v_submission.id, p_decision, p_actor_kind, p_reviewer_clerk_id, jsonb_build_object('divisionId', p_division_id, 'reason', p_reason));
  select * into v_submission from public.spogomi_result_submissions where id = p_submission_id;
  return jsonb_build_object('submission', to_jsonb(v_submission), 'decision', p_decision, 'divisionId', p_division_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_review_team_submission(p_event_id uuid, p_team_id uuid, p_submission_id uuid, p_decision text, p_reviewer_clerk_id text, p_reason text, p_actor_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_submission public.spogomi_result_submissions%rowtype;
  v_previous_certified uuid;
  v_event public.spogomi_events%rowtype;
begin
  -- PURPOSE: atomically certify or reject one submitted team version.
  -- CALLER: organizer/referee route after event AuthZ and reviewer identity checks.
  -- AUTHORIZATION_BOUNDARY: function is executable only by service_role.
  -- IDEMPOTENCY: row locks and the submitted-status predicate reject concurrent decisions.
  -- ATOMICITY: regulation validation, decision, current pointer, supersession and audit commit together.
  -- FAILURE_BEHAVIOR: stale/concurrent versions or regulation changes fail closed.
  -- SEARCH_PATH: explicitly public-qualified objects under pg_catalog, public.
  -- GRANTS: service_role only.
  if p_decision not in ('certified', 'rejected') then
    raise exception using errcode = 'check_violation', message = 'Review decision is invalid';
  end if;
  if p_actor_kind not in ('organizer', 'referee') or length(btrim(coalesce(p_reviewer_clerk_id, ''))) = 0 then
    raise exception using errcode = 'insufficient_privilege', message = 'A reviewer identity is required';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_team_id::text, 0));
  select * into v_event
    from public.spogomi_events
   where id = p_event_id
   for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found';
  end if;

  select * into v_submission
    from public.spogomi_result_submissions
   where id = p_submission_id and event_id = p_event_id and team_id = p_team_id
   for update;
  if not found or v_submission.status <> 'submitted' then
    raise exception using errcode = 'PT409', message = 'Submission is no longer awaiting review';
  end if;

  if p_decision = 'certified' then
    if not public.spogomi_regulation_is_complete(p_event_id, v_event.regulation_version)
       or v_submission.regulation_version <> v_event.regulation_version then
      raise exception using errcode = 'check_violation', message = 'A complete matching regulation is required for certification';
    end if;
    if exists (
      select 1
        from public.spogomi_category_rules cr
       where cr.event_id = p_event_id
         and not exists (
           select 1
             from public.spogomi_result_items ri
            where ri.submission_id = v_submission.id
              and ri.event_id = p_event_id
              and ri.category_rule_id = cr.id
              and ri.quantity is not null
              and length(btrim(ri.provenance)) > 0
              and length(btrim(coalesce(ri.measurement_method, ''))) > 0
         )
    ) then
      raise exception using errcode = 'check_violation', message = 'Every complete category must have a measured item';
    end if;

    select certified_submission_id into v_previous_certified
      from public.spogomi_teams where id = p_team_id for update;
    update public.spogomi_result_submissions
       set status = 'certified', certified_by_clerk_id = p_reviewer_clerk_id,
           certified_at = now()
     where id = v_submission.id;
    update public.spogomi_teams
       set certified_submission_id = v_submission.id, updated_at = now()
     where id = p_team_id;
    if v_previous_certified is not null and v_previous_certified <> v_submission.id then
      update public.spogomi_result_submissions
         set status = 'superseded', updated_at = now()
       where id = v_previous_certified and status = 'certified';
      insert into public.spogomi_result_audit_events (
        event_id, team_id, submission_id, action, actor_kind, actor_clerk_id, details
      ) values (
        p_event_id, p_team_id, v_previous_certified, 'superseded', p_actor_kind,
        p_reviewer_clerk_id, jsonb_build_object('replaced_by', v_submission.id)
      );
    end if;
    insert into public.spogomi_result_reviews (
      event_id, submission_id, decision, reviewer_clerk_id, reason, replaces_submission_id
    ) values (p_event_id, v_submission.id, 'certified', p_reviewer_clerk_id, p_reason, v_previous_certified);
    insert into public.spogomi_result_audit_events (
      event_id, team_id, submission_id, action, actor_kind, actor_clerk_id, details
    ) values (
      p_event_id, p_team_id, v_submission.id, 'certified', p_actor_kind,
      p_reviewer_clerk_id, jsonb_build_object('reason', p_reason, 'regulation_version', v_event.regulation_version)
    );
  else
    update public.spogomi_result_submissions
       set status = 'rejected', updated_at = now()
     where id = v_submission.id;
    insert into public.spogomi_result_reviews (
      event_id, submission_id, decision, reviewer_clerk_id, reason
    ) values (p_event_id, v_submission.id, 'rejected', p_reviewer_clerk_id, p_reason);
    insert into public.spogomi_result_audit_events (
      event_id, team_id, submission_id, action, actor_kind, actor_clerk_id, details
    ) values (
      p_event_id, p_team_id, v_submission.id, 'rejected', p_actor_kind,
      p_reviewer_clerk_id, jsonb_build_object('reason', p_reason)
    );
  end if;

  select * into v_submission from public.spogomi_result_submissions where id = p_submission_id;
  return jsonb_build_object('submission', to_jsonb(v_submission), 'decision', p_decision);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_save_team_composition_draft_for_division(p_event_id uuid, p_division_id uuid, p_expected_revision bigint, p_teams jsonb, p_participants jsonb, p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_item jsonb;
  v_team public.spogomi_teams%rowtype;
  v_participant public.spogomi_participants%rowtype;
  v_name text;
  v_label text;
  v_team_id uuid;
  v_team_number integer;
  v_revision bigint;
  v_team_map jsonb := '{}'::jsonb;
  v_participant_map jsonb := '{}'::jsonb;
  v_leader_id uuid;
  v_changed boolean := false;
  v_existing_teams integer;
  v_existing_participants integer;
  v_public_name_changed boolean := false;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI draft save requires the server role';
  end if;
  if p_actor_clerk_id is null or length(btrim(p_actor_clerk_id)) = 0 then
    raise exception using errcode = 'check_violation', message = 'A composition actor is required';
  end if;
  if jsonb_typeof(p_teams) <> 'array' or jsonb_typeof(p_participants) <> 'array' then
    raise exception using errcode = 'invalid_parameter_value', message = 'The team draft must contain JSON arrays';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found'; end if;
  if v_event.composition_revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'SPOGOMI composition changed since the page was loaded';
  end if;
  if v_event.state not in ('draft', 'registration_open') then
    raise exception using errcode = 'check_violation', message = 'SPOGOMI team drafts can only be saved during preparation';
  end if;
  if not exists (select 1 from public.spogomi_divisions where id = p_division_id and event_id = p_event_id) then
    raise exception using errcode = 'check_violation', message = 'The selected SPOGOMI division is invalid';
  end if;
  -- Reuse the audited write contexts enforced by the existing composition and
  -- public-name triggers; this RPC does not create a second authorization path.
  perform set_config('spogomi.composition_write_context', 'composition_manual_move', true);
  perform set_config('spogomi.team_name_write_context', 'team_name_rename', true);

  select count(*) into v_existing_teams from public.spogomi_teams where event_id = p_event_id and division_id = p_division_id;
  if v_existing_teams <> (select count(*) from jsonb_array_elements(p_teams) item where item->>'id' is not null) then
    raise exception using errcode = 'PT409', message = 'The team draft cannot silently remove a persisted team';
  end if;
  if exists (select 1 from jsonb_array_elements(p_teams) item where (item->>'id' is null) = (item->>'clientKey' is null)) then
    raise exception using errcode = 'invalid_parameter_value', message = 'Each team must have exactly one persisted id or local key';
  end if;
  if exists (select 1 from (select item->>'id' as id from jsonb_array_elements(p_teams) item where item->>'id' is not null group by item->>'id' having count(*) > 1) duplicate) then
    raise exception using errcode = 'invalid_parameter_value', message = 'A persisted team appears more than once';
  end if;
  if exists (select 1 from public.spogomi_teams team where team.event_id = p_event_id and team.division_id = p_division_id and not exists (select 1 from jsonb_array_elements(p_teams) item where (item->>'id')::uuid = team.id)) then
    raise exception using errcode = 'PT409', message = 'The team draft is incomplete';
  end if;

  for v_item in select value from jsonb_array_elements(p_teams)
  loop
    v_name := public.spogomi_normalize_team_public_name(nullif(btrim(v_item->>'publicName'), ''));
    if v_name is null or length(v_name) > 60 or v_name ~ '[[:cntrl:]]' then
      raise exception using errcode = 'check_violation', message = 'The team public name must contain between 1 and 60 characters';
    end if;
    if v_item->>'id' is null then
      if exists (select 1 from jsonb_array_elements(p_teams) other where other->>'id' is distinct from null and public.spogomi_team_public_name_key(other->>'publicName') = public.spogomi_team_public_name_key(v_name)) then
        raise exception using errcode = 'unique_violation', message = 'This team public name is already used in this division';
      end if;
      if exists (select 1 from jsonb_array_elements(p_teams) other where other->>'clientKey' = v_item->>'clientKey' and other <> v_item) then
        raise exception using errcode = 'invalid_parameter_value', message = 'A local team key appears more than once';
      end if;
      v_team_number := coalesce((select max(team_number) + 1 from public.spogomi_teams where event_id = p_event_id and division_id = p_division_id), 1);
      insert into public.spogomi_teams(event_id, division_id, team_number, public_name, composition_state)
      values (p_event_id, p_division_id, v_team_number, v_name, 'draft') returning * into v_team;
      v_team_map := v_team_map || jsonb_build_object(v_item->>'clientKey', v_team.id::text);
      v_changed := true;
    else
      select * into v_team from public.spogomi_teams where id = (v_item->>'id')::uuid and event_id = p_event_id and division_id = p_division_id for update;
      if not found then raise exception using errcode = 'PT409', message = 'A team is no longer part of this division'; end if;
      if v_team.composition_state <> 'draft' or v_team.certified_submission_id is not null then
        raise exception using errcode = 'check_violation', message = 'A locked SPOGOMI team requires an explicit audited correction procedure';
      end if;
      if exists (select 1 from public.spogomi_teams other where other.event_id = p_event_id and other.division_id = p_division_id and other.id <> v_team.id and public.spogomi_team_public_name_key(other.public_name) = public.spogomi_team_public_name_key(v_name)) then
        raise exception using errcode = 'unique_violation', message = 'This team public name is already used in this division';
      end if;
      if v_team.public_name is distinct from v_name then
        if v_team.public_name is distinct from nullif(btrim(v_item->>'expectedPublicName'), '') then
          raise exception using errcode = 'PT409', message = 'A team public name changed since the page was loaded';
        end if;
        update public.spogomi_teams set public_name = v_name, updated_at = now() where id = v_team.id;
        v_changed := true;
        v_public_name_changed := true;
      end if;
    end if;
  end loop;

  select count(*) into v_existing_participants from public.spogomi_participants where event_id = p_event_id and division_id = p_division_id and registration_status = 'registered';
  if v_existing_participants <> (select count(*) from jsonb_array_elements(p_participants) item where item->>'id' is not null) then
    raise exception using errcode = 'PT409', message = 'The participant draft cannot silently remove a persisted place';
  end if;
  if exists (select 1 from jsonb_array_elements(p_participants) item where (item->>'id' is null) = (item->>'clientKey' is null)) then
    raise exception using errcode = 'invalid_parameter_value', message = 'Each place must have exactly one persisted id or local key';
  end if;
  if exists (select 1 from public.spogomi_participants participant where participant.event_id = p_event_id and participant.division_id = p_division_id and participant.registration_status = 'registered' and not exists (select 1 from jsonb_array_elements(p_participants) item where (item->>'id')::uuid = participant.id)) then
    raise exception using errcode = 'PT409', message = 'The participant draft is incomplete';
  end if;

  for v_item in select value from jsonb_array_elements(p_participants)
  loop
    v_team_id := null;
    if nullif(v_item->>'teamKey', '') is not null then
      if v_team_map ? (v_item->>'teamKey') then v_team_id := (v_team_map->>(v_item->>'teamKey'))::uuid;
      else v_team_id := (v_item->>'teamKey')::uuid;
      end if;
      if not exists (select 1 from public.spogomi_teams where id = v_team_id and event_id = p_event_id and division_id = p_division_id) then
        raise exception using errcode = 'check_violation', message = 'A place targets an invalid team in this division';
      end if;
      if exists (select 1 from public.spogomi_teams where id = v_team_id and composition_state in ('locked', 'verified')) then
        raise exception using errcode = 'check_violation', message = 'A locked SPOGOMI team requires an explicit audited correction procedure';
      end if;
    end if;
    v_label := nullif(btrim(v_item->>'privateLabel'), '');
    if v_item->>'id' is null then
      if v_label is null or length(v_label) > 160 or v_label ~ '[[:cntrl:]]' then raise exception using errcode = 'check_violation', message = 'The private place label must contain between 1 and 160 characters'; end if;
      insert into public.spogomi_participants(event_id, division_id, source_system, display_name, identity_status, registration_status, attendance_status, account_link_status, team_id)
      values (p_event_id, p_division_id, 'manual_roster', v_label, 'unknown', 'registered', 'unknown', 'unlinked', v_team_id)
      returning id into v_participant.id;
      v_participant_map := v_participant_map || jsonb_build_object(v_item->>'clientKey', v_participant.id::text);
      v_changed := true;
    else
      select * into v_participant from public.spogomi_participants where id = (v_item->>'id')::uuid and event_id = p_event_id and division_id = p_division_id and registration_status = 'registered' for update;
      if not found then raise exception using errcode = 'PT409', message = 'A place is no longer part of this division'; end if;
      if v_participant.team_id is not null and exists (select 1 from public.spogomi_teams where id = v_participant.team_id and composition_state in ('locked', 'verified')) then raise exception using errcode = 'check_violation', message = 'A locked SPOGOMI team requires an explicit audited correction procedure'; end if;
      if v_participant.display_name is distinct from v_label or v_participant.team_id is distinct from v_team_id then
        update public.spogomi_participants set display_name = v_label, team_id = v_team_id, updated_at = now() where id = v_participant.id;
        v_changed := true;
      end if;
    end if;
  end loop;

  for v_item in select value from jsonb_array_elements(p_teams)
  loop
    if v_item->>'id' is null then v_team_id := (v_team_map->>(v_item->>'clientKey'))::uuid;
    else v_team_id := (v_item->>'id')::uuid;
    end if;
    v_leader_id := null;
    if nullif(v_item->>'leaderParticipantId', '') is not null then
      if v_participant_map ? (v_item->>'leaderParticipantId') then v_leader_id := (v_participant_map->>(v_item->>'leaderParticipantId'))::uuid;
      else v_leader_id := (v_item->>'leaderParticipantId')::uuid;
      end if;
      if not exists (select 1 from public.spogomi_participants where id = v_leader_id and event_id = p_event_id and division_id = p_division_id and team_id = v_team_id and registration_status = 'registered') then
        raise exception using errcode = 'check_violation', message = 'A team leader must be an active competitor assigned to the same team';
      end if;
    end if;
    select * into v_team from public.spogomi_teams where id = v_team_id and event_id = p_event_id and division_id = p_division_id for update;
    if v_team.composition_state <> 'draft' and v_team.leader_participant_id is distinct from v_leader_id then
      raise exception using errcode = 'check_violation', message = 'A locked SPOGOMI team cannot change its team leader';
    end if;
    if v_team.leader_participant_id is distinct from v_leader_id then
      update public.spogomi_teams set leader_participant_id = v_leader_id, updated_at = now() where id = v_team_id;
      v_changed := true;
    end if;
  end loop;

  select composition_revision into v_revision from public.spogomi_events where id = p_event_id;
  if v_changed then
    if v_revision <> p_expected_revision then
      insert into public.spogomi_team_composition_mutation_audit(event_id, division_id, revision, action, actor_clerk_id, details)
      values (p_event_id, p_division_id, v_revision, 'manual_batch_save', p_actor_clerk_id, jsonb_build_object('source', 'organizer_preparation', 'teamCount', jsonb_array_length(p_teams), 'participantCount', jsonb_array_length(p_participants)));
    elsif v_public_name_changed then
      insert into public.admin_operations_audit(operation_id, actor_user_id, operation_type, outcome, target_id, details)
      values (gen_random_uuid()::text, p_actor_clerk_id, 'admin_operation', 'success', p_event_id::text, jsonb_build_object('operation', 'spogomi_team_draft_save', 'divisionId', p_division_id, 'teamCount', jsonb_array_length(p_teams), 'participantCount', jsonb_array_length(p_participants)));
    end if;
  end if;
  return jsonb_build_object('already_processed', not v_changed, 'divisionId', p_division_id, 'compositionRevision', v_revision);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_save_team_submission_for_division(p_event_id uuid, p_division_id uuid, p_team_id uuid, p_submission_id uuid, p_idempotency_key text, p_status text, p_regulation_version text, p_replaces_submission_id uuid, p_correction_reason text, p_items jsonb, p_actor_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_submission public.spogomi_result_submissions%rowtype;
  v_existing public.spogomi_result_submissions%rowtype;
  v_version integer;
  v_action text;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_status not in ('draft', 'submitted')
     or p_actor_kind <> 'team_session' or jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array'
     or not exists (select 1 from public.spogomi_divisions where id = p_division_id and event_id = p_event_id)
     or not exists (select 1 from public.spogomi_teams where id = p_team_id and event_id = p_event_id and division_id = p_division_id) then
    raise exception using errcode = '42501', message = 'SPOGOMI team submission division is forbidden';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) item where not exists (
    select 1 from public.spogomi_category_rules category
     where category.id = (item ->> 'category_rule_id')::uuid and category.event_id = p_event_id and category.division_id = p_division_id
  )) then
    raise exception using errcode = '23514', message = 'Every submission category must belong to the selected division';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_team_id::text, 0));
  if p_idempotency_key is not null then
    select * into v_existing from public.spogomi_result_submissions where team_id = p_team_id and division_id = p_division_id and idempotency_key = p_idempotency_key;
    if found then return jsonb_build_object('submission', to_jsonb(v_existing), 'already_processed', true); end if;
  end if;
  if p_submission_id is not null then
    select * into v_submission from public.spogomi_result_submissions where id = p_submission_id and event_id = p_event_id and team_id = p_team_id and division_id = p_division_id for update;
    if not found or v_submission.status <> 'draft' then raise exception using errcode = 'PT409', message = 'Only the current draft in this division can be edited'; end if;
    delete from public.spogomi_result_items where submission_id = v_submission.id and event_id = p_event_id and division_id = p_division_id;
    update public.spogomi_result_submissions set status = 'draft', idempotency_key = coalesce(p_idempotency_key, idempotency_key), regulation_version = p_regulation_version, correction_reason = p_correction_reason, updated_at = now() where id = v_submission.id returning * into v_submission;
  else
    select * into v_submission from public.spogomi_result_submissions where team_id = p_team_id and division_id = p_division_id and status = 'draft' order by version desc limit 1 for update;
    if found then
      delete from public.spogomi_result_items where submission_id = v_submission.id and event_id = p_event_id and division_id = p_division_id;
      update public.spogomi_result_submissions set idempotency_key = coalesce(p_idempotency_key, idempotency_key), regulation_version = p_regulation_version, updated_at = now() where id = v_submission.id returning * into v_submission;
    else
      select coalesce(max(version), 0) + 1 into v_version from public.spogomi_result_submissions where team_id = p_team_id and division_id = p_division_id;
      insert into public.spogomi_result_submissions (event_id, division_id, team_id, version, status, regulation_version, replaces_submission_id, correction_reason, idempotency_key)
      values (p_event_id, p_division_id, p_team_id, v_version, 'draft', p_regulation_version, p_replaces_submission_id, p_correction_reason, p_idempotency_key)
      returning * into v_submission;
    end if;
  end if;
  insert into public.spogomi_result_items (event_id, division_id, submission_id, category_rule_id, measurement_kind, unit, quantity, mass_grams, object_count, measurement_method, provenance, arbitration_comment, source_reference)
  select p_event_id, p_division_id, v_submission.id, item.category_rule_id, item.measurement_kind, item.unit, item.quantity, item.mass_grams, item.object_count, item.measurement_method, item.provenance, item.arbitration_comment, item.source_reference
    from jsonb_to_recordset(p_items) as item(category_rule_id uuid, measurement_kind text, unit text, quantity numeric, mass_grams numeric, object_count numeric, measurement_method text, provenance text, arbitration_comment text, source_reference text);
  if p_status = 'submitted' then
    update public.spogomi_result_submissions set status = 'submitted', submitted_at = now(), submitted_by_clerk_id = coalesce(submitted_by_clerk_id, current_setting('request.jwt.claim.sub', true)) where id = v_submission.id returning * into v_submission;
    v_action := case when v_submission.replaces_submission_id is null then 'submitted' else 'corrected' end;
  else
    v_action := 'draft_saved';
  end if;
  insert into public.spogomi_result_audit_events (event_id, division_id, team_id, submission_id, action, actor_kind, details)
  values (p_event_id, p_division_id, p_team_id, v_submission.id, v_action, p_actor_kind, jsonb_build_object('version', v_submission.version, 'status', v_submission.status));
  return jsonb_build_object('submission', to_jsonb(v_submission), 'already_processed', false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_save_team_submission(p_event_id uuid, p_team_id uuid, p_submission_id uuid, p_idempotency_key text, p_status text, p_regulation_version text, p_replaces_submission_id uuid, p_correction_reason text, p_items jsonb, p_actor_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_submission public.spogomi_result_submissions%rowtype;
  v_existing public.spogomi_result_submissions%rowtype;
  v_version integer;
  v_action text;
begin
  -- PURPOSE: serialize one team's draft/submission version and its item set.
  -- CALLER: server route after a valid team session has scoped event_id/team_id.
  -- AUTHORIZATION_BOUNDARY: function is executable only by service_role.
  -- IDEMPOTENCY: team_id + idempotency_key returns the existing submission.
  -- ATOMICITY: submission, items and audit event commit or fail together.
  -- FAILURE_BEHAVIOR: invalid status, team, version or item constraints abort the transaction.
  -- SEARCH_PATH: explicitly public-qualified objects under pg_catalog, public.
  -- GRANTS: service_role only.
  if p_status not in ('draft', 'submitted') then
    raise exception using errcode = 'check_violation', message = 'Team submission status is invalid';
  end if;
  if p_actor_kind <> 'team_session' then
    raise exception using errcode = 'insufficient_privilege', message = 'Team submission requires a team session';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_team_id::text, 0));

  if p_idempotency_key is not null then
    select * into v_existing
      from public.spogomi_result_submissions
     where team_id = p_team_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object('submission', to_jsonb(v_existing), 'already_processed', true);
    end if;
  end if;

  if p_submission_id is not null then
    select * into v_submission
      from public.spogomi_result_submissions
     where id = p_submission_id and event_id = p_event_id and team_id = p_team_id
     for update;
    if not found then
      raise exception using errcode = 'no_data_found', message = 'Submission does not belong to this team';
    end if;
    if v_submission.status <> 'draft' then
      raise exception using errcode = 'PT409', message = 'Only a draft submission can be edited';
    end if;
    delete from public.spogomi_result_items where submission_id = v_submission.id;
    update public.spogomi_result_submissions
       set status = 'draft',
           idempotency_key = coalesce(p_idempotency_key, idempotency_key),
           regulation_version = p_regulation_version,
           correction_reason = p_correction_reason,
           updated_at = now()
     where id = v_submission.id
     returning * into v_submission;
  else
    select * into v_submission
      from public.spogomi_result_submissions
     where team_id = p_team_id and status = 'draft'
     order by version desc
     limit 1
     for update;
    if found then
      delete from public.spogomi_result_items where submission_id = v_submission.id;
      update public.spogomi_result_submissions
         set idempotency_key = coalesce(p_idempotency_key, idempotency_key),
             regulation_version = p_regulation_version,
             updated_at = now()
       where id = v_submission.id
       returning * into v_submission;
    else
      select coalesce(max(version), 0) + 1 into v_version
        from public.spogomi_result_submissions
       where team_id = p_team_id;
      insert into public.spogomi_result_submissions (
        event_id, team_id, version, status, regulation_version,
        replaces_submission_id, correction_reason, idempotency_key
      ) values (
        p_event_id, p_team_id, v_version, 'draft', p_regulation_version,
        p_replaces_submission_id, p_correction_reason, p_idempotency_key
      ) returning * into v_submission;
    end if;
  end if;

  insert into public.spogomi_result_items (
    event_id, submission_id, category_rule_id, measurement_kind, unit,
    quantity, mass_grams, object_count, measurement_method, provenance,
    arbitration_comment, source_reference
  )
  select p_event_id, v_submission.id, item.category_rule_id, item.measurement_kind,
         item.unit, item.quantity, item.mass_grams, item.object_count,
         item.measurement_method, item.provenance, item.arbitration_comment,
         item.source_reference
    from jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) as item(
      category_rule_id uuid,
      measurement_kind text,
      unit text,
      quantity numeric,
      mass_grams numeric,
      object_count numeric,
      measurement_method text,
      provenance text,
      arbitration_comment text,
      source_reference text
    );

  if p_status = 'submitted' then
    update public.spogomi_result_submissions
       set status = 'submitted',
           submitted_at = now()
     where id = v_submission.id
     returning * into v_submission;
    v_action := case when v_submission.replaces_submission_id is null then 'submitted' else 'corrected' end;
  else
    v_action := 'draft_saved';
  end if;

  insert into public.spogomi_result_audit_events (
    event_id, team_id, submission_id, action, actor_kind, details
  ) values (
    p_event_id, p_team_id, v_submission.id, v_action, p_actor_kind,
    jsonb_build_object('version', v_submission.version, 'status', v_submission.status)
  );

  return jsonb_build_object('submission', to_jsonb(v_submission), 'already_processed', false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_set_attendance_status(p_event_id uuid, p_division_id uuid, p_participant_id uuid, p_next_status text, p_actor_clerk_id text, p_reason text, p_provenance text, p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_participant public.spogomi_participants%rowtype;
  v_previous_status text;
  v_changed boolean := false;
begin
  -- PURPOSE: atomically record an event-scoped day-of attendance decision.
  -- CALLER: server route after organizer/checkin AuthZ; no Clerk id is required for the participant.
  -- IDEMPOTENCY: repeating the current status is a no-op and creates no duplicate history.
  -- CONCURRENCY: event and participant row locks plus an optional updated_at precondition.
  -- ATOMICITY: current value and append-only evidence commit or fail together.
  -- GRANTS: service_role only; direct client execution is denied.
  if auth.role() <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI attendance is server-only';
  end if;
  if p_next_status not in ('unknown', 'present', 'absent') then
    raise exception using errcode = 'check_violation', message = 'SPOGOMI attendance status is invalid';
  end if;
  if length(btrim(coalesce(p_actor_clerk_id, ''))) = 0
     or length(btrim(coalesce(p_reason, ''))) = 0
     or length(btrim(coalesce(p_provenance, ''))) = 0 then
    raise exception using errcode = 'check_violation', message = 'SPOGOMI attendance actor, reason and provenance are required';
  end if;
  if not exists (
    select 1 from public.spogomi_divisions d
    where d.id = p_division_id and d.event_id = p_event_id
  ) then
    raise exception using errcode = '23503', message = 'SPOGOMI division does not belong to the event';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(format('%s:%s', p_event_id, p_participant_id), 0));
  select * into v_participant
    from public.spogomi_participants
   where id = p_participant_id
     and event_id = p_event_id
     and division_id = p_division_id
   for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'SPOGOMI participant not found';
  end if;
  if p_expected_updated_at is not null and v_participant.updated_at is distinct from p_expected_updated_at then
    raise exception using errcode = 'PT409', message = 'SPOGOMI attendance is stale; reload the current roster';
  end if;

  v_previous_status := v_participant.attendance_status;
  if v_previous_status <> p_next_status then
    update public.spogomi_participants
       set attendance_status = p_next_status, updated_at = now()
     where id = p_participant_id and event_id = p_event_id and division_id = p_division_id;
    insert into public.spogomi_attendance_audit (
      event_id, division_id, participant_id, previous_status, next_status,
      actor_clerk_id, reason, provenance
    ) values (
      p_event_id, p_division_id, p_participant_id, v_previous_status, p_next_status,
      btrim(p_actor_clerk_id), btrim(p_reason), btrim(p_provenance)
    );
    v_changed := true;
  end if;

  select * into v_participant
    from public.spogomi_participants
   where id = p_participant_id and event_id = p_event_id and division_id = p_division_id;
  return jsonb_build_object(
    'changed', v_changed,
    'eventId', p_event_id,
    'divisionId', p_division_id,
    'participantId', p_participant_id,
    'previousStatus', v_previous_status,
    'attendanceStatus', v_participant.attendance_status,
    'updatedAt', v_participant.updated_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_set_team_closure_decision(p_event_id uuid, p_division_id uuid, p_team_id uuid, p_status text, p_sport_eligible boolean, p_environmental_eligibility text, p_reason text, p_decision_version integer, p_actor_clerk_id text)
 RETURNS spogomi_team_closure_decisions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_existing public.spogomi_team_closure_decisions%rowtype;
  v_decision public.spogomi_team_closure_decisions%rowtype;
  v_ranking public.spogomi_official_rankings%rowtype;
  v_attestation public.spogomi_recognition_attestations%rowtype;
  v_award public.spogomi_collection_awards%rowtype;
  v_has_existing boolean := false;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_event_id is null or p_division_id is null or p_team_id is null
     or p_status not in ('present_measured', 'absent', 'forfeit', 'excluded', 'disqualified', 'result_missing', 'contested')
     or p_environmental_eligibility not in ('eligible', 'excluded', 'unknown')
     or p_decision_version is null or p_decision_version < 1
     or length(btrim(coalesce(p_reason, ''))) = 0
     or length(btrim(coalesce(p_actor_clerk_id, ''))) = 0 then
    raise exception using errcode = '22023', message = 'Invalid SPOGOMI closure decision';
  end if;

  perform 1 from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI event not found'; end if;
  perform 1 from public.spogomi_teams where id = p_team_id and event_id = p_event_id and division_id = p_division_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI team is outside the selected division'; end if;

  select * into v_existing
    from public.spogomi_team_closure_decisions
   where event_id = p_event_id and division_id = p_division_id and team_id = p_team_id and is_current
   for update;
  if found then
    v_has_existing := true;
    if v_existing.decision_version = p_decision_version
       and v_existing.status = p_status
       and v_existing.sport_eligible = p_sport_eligible
       and v_existing.environmental_eligibility = p_environmental_eligibility
       and v_existing.reason = btrim(p_reason) then
      return v_existing;
    end if;
    if p_decision_version <= v_existing.decision_version then
      raise exception using errcode = 'PT409', message = 'The SPOGOMI closure decision version is stale';
    end if;
    update public.spogomi_team_closure_decisions set is_current = false where id = v_existing.id;
  end if;

  insert into public.spogomi_team_closure_decisions (
    event_id, division_id, team_id, status, sport_eligible,
    environmental_eligibility, decision_version, reason,
    supersedes_decision_id, decided_by_clerk_id
  ) values (
    p_event_id, p_division_id, p_team_id, p_status, p_sport_eligible,
    p_environmental_eligibility, p_decision_version, btrim(p_reason),
    case when v_has_existing then v_existing.id else null end, btrim(p_actor_clerk_id)
  ) returning * into v_decision;

  -- A correction after certification invalidates dependent projections without
  -- deleting their historical rows. The next explicit ranking/consolidation
  -- publication must use the new decision snapshot; sports sanctions do not
  -- rewrite the measured mass, but they do force a revalidation of the source.
  for v_ranking in
    select * from public.spogomi_official_rankings
     where event_id = p_event_id and division_id = p_division_id and status = 'certified'
     for update
  loop
    update public.spogomi_official_rankings set status = 'revoked', updated_at = now() where id = v_ranking.id;
    insert into public.spogomi_official_ranking_history
      (ranking_id, event_id, division_id, team_id, kind, rank, status, action, team_eligible, decision_version, source_reference, source_snapshot, actor_clerk_id)
    values
      (v_ranking.id, v_ranking.event_id, v_ranking.division_id, v_ranking.team_id, v_ranking.kind, v_ranking.rank, 'revoked', 'revoked', v_ranking.team_eligible, v_ranking.decision_version, v_ranking.source_reference, v_ranking.source_snapshot, btrim(p_actor_clerk_id));
  end loop;

  update public.spogomi_action_consolidations
     set is_current = false, status = 'superseded', updated_at = now()
   where event_id = p_event_id and is_current;

  for v_attestation in
    select attestation.*
      from public.spogomi_recognition_attestations attestation
      join public.spogomi_participants participant on participant.id = attestation.participant_id
       and participant.event_id = attestation.event_id and participant.division_id = attestation.division_id
     where attestation.event_id = p_event_id and attestation.division_id = p_division_id
       and participant.team_id = p_team_id and attestation.kind = 'collector' and attestation.status = 'certified'
       for update
  loop
    update public.spogomi_recognition_attestations
       set status = 'revoked', revoked_at = now(), revoked_by_clerk_id = btrim(p_actor_clerk_id),
           revocation_reason = 'La décision de clôture a été corrigée ; une nouvelle certification est requise.', updated_at = now()
     where id = v_attestation.id;
    insert into public.spogomi_recognition_attestation_history
      (attestation_id, event_id, division_id, participant_id, kind, status, action, evidence_reference, certification_version, actor_clerk_id, reason)
    values
      (v_attestation.id, v_attestation.event_id, v_attestation.division_id, v_attestation.participant_id, v_attestation.kind, 'revoked', 'revoked', v_attestation.evidence_reference, v_attestation.certification_version, btrim(p_actor_clerk_id), 'Correction de clôture SPOGOMI.');
  end loop;

  for v_award in
    select * from public.spogomi_collection_awards
     where event_id = p_event_id and status = 'active' and ranking_version is not null
     for update
  loop
    update public.spogomi_collection_awards set status = 'replaced', updated_at = now() where id = v_award.id;
    insert into public.spogomi_collection_award_history
      (award_id, event_id, division_id, user_id, badge_type_id, action, status, proof_reference, actor_clerk_id, reason)
    values
      (v_award.id, v_award.event_id, v_award.division_id, v_award.user_id, v_award.badge_type_id, 'replaced', 'replaced', v_award.proof_reference, btrim(p_actor_clerk_id), 'Correction de clôture SPOGOMI ; réconciliation requise.');
  end loop;

  return v_decision;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_submit_referee_quiz(p_event_id uuid, p_division_id uuid, p_user_id text, p_quiz_version text, p_answers jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_definition jsonb; v_question jsonb; v_application public.spogomi_referee_applications%rowtype;
  v_proof_id uuid; v_answer text; v_errors jsonb := '[]'; v_critical_total int := 0;
  v_critical_correct int := 0; v_other_total int := 0; v_other_correct int := 0;
  v_score int; v_passed boolean; v_reg_version text;
begin
  if coalesce(auth.role(), '') <> 'service_role' or jsonb_typeof(coalesce(p_answers, '{}')) <> 'object' then
    raise exception using errcode = '22023', message = 'invalid_spogomi_referee_quiz_submission';
  end if;
  select * into v_application
    from public.spogomi_referee_applications
   where event_id = p_event_id and division_id = p_division_id and clerk_id = btrim(p_user_id)
   for update;
  if not found or v_application.status in ('refused', 'revoked') then
    raise exception using errcode = '42501', message = 'spogomi_referee_application_required';
  end if;
  v_definition := public.spogomi_referee_quiz_definition_private(p_event_id, p_division_id);
  if not coalesce((v_definition ->> 'available')::boolean, false) then
    raise exception using errcode = '42501', message = 'spogomi_referee_quiz_unavailable';
  end if;
  v_reg_version := v_definition ->> 'regulationVersion';
  if p_quiz_version is distinct from v_definition ->> 'quizVersion' then
    raise exception using errcode = 'PT409', message = 'spogomi_referee_quiz_stale';
  end if;
  if v_application.status = 'habilitated'
     and v_application.quiz_version = v_definition ->> 'quizVersion'
     and v_application.regulation_version = v_reg_version then
    raise exception using errcode = '42501', message = 'spogomi_referee_application_required';
  end if;
  if (select count(*) from public.spogomi_referee_quiz_attempts where application_id = v_application.id and created_at > now() - interval '1 hour') >= 10 then
    raise exception using errcode = '42900', message = 'spogomi_referee_quiz_attempt_limit';
  end if;
  for v_question in select value from jsonb_array_elements(v_definition -> 'questions') as questions(value) loop
    v_answer := p_answers ->> (v_question ->> 'id');
    if coalesce((v_question ->> 'critical')::boolean, false) then
      v_critical_total := v_critical_total + 1;
    else
      v_other_total := v_other_total + 1;
    end if;
    if v_answer = v_question ->> 'correctOptionId' then
      if coalesce((v_question ->> 'critical')::boolean, false) then
        v_critical_correct := v_critical_correct + 1;
      else
        v_other_correct := v_other_correct + 1;
      end if;
    else
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'questionId', v_question ->> 'id',
        'explanation', coalesce(v_question ->> 'explanation', 'Relisez la consigne applicable pour cette question.')
      ));
    end if;
  end loop;
  v_score := round((v_critical_correct + v_other_correct) * 100.0 / nullif(v_critical_total + v_other_total, 0))::int;
  v_passed := v_critical_correct = v_critical_total and v_other_correct * 100 >= v_other_total * 90;
  insert into public.spogomi_referee_quiz_attempts(application_id, event_id, division_id, clerk_id, quiz_version, passed, score)
  values (v_application.id, p_event_id, p_division_id, btrim(p_user_id), p_quiz_version, v_passed, v_score);
  insert into public.spogomi_referee_application_events(application_id, event_id, subject_clerk_id, action, actor_clerk_id, details)
  values (v_application.id, p_event_id, btrim(p_user_id), 'quiz_attempted', btrim(p_user_id), jsonb_build_object('passed', v_passed, 'score', v_score));
  if v_passed then
    insert into public.spogomi_referee_quiz_proofs(
      event_id, division_id, clerk_id, quiz_version, regulation_version,
      score, critical_correct, critical_total, other_correct, other_total
    ) values (
      p_event_id, p_division_id, btrim(p_user_id), p_quiz_version, v_reg_version,
      v_score, v_critical_correct, v_critical_total, v_other_correct, v_other_total
    )
    on conflict (event_id, division_id, clerk_id, quiz_version) do update
      set regulation_version = excluded.regulation_version,
          score = excluded.score,
          critical_correct = excluded.critical_correct,
          critical_total = excluded.critical_total,
          other_correct = excluded.other_correct,
          other_total = excluded.other_total,
          passed_at = now()
    returning id into v_proof_id;

    update public.spogomi_referee_applications
       set status = 'theory_qualified',
           regulation_version = v_reg_version,
           quiz_version = p_quiz_version,
           theory_proof_id = v_proof_id,
           practical_confirmation_version = null,
           practical_confirmed_by_clerk_id = null,
           practical_confirmed_at = null,
           organizer_decision = null,
           organizer_decided_by_clerk_id = null,
           organizer_decided_at = null,
           updated_at = now()
     where id = v_application.id;

    insert into public.spogomi_referee_application_events(application_id, event_id, subject_clerk_id, action, actor_clerk_id, details)
    values (v_application.id, p_event_id, btrim(p_user_id), 'theory_qualified', btrim(p_user_id), jsonb_build_object('proof_id', v_proof_id, 'quiz_version', p_quiz_version, 'regulation_version', v_reg_version));
  end if;
  return jsonb_build_object(
    'passed', v_passed,
    'quizVersion', p_quiz_version,
    'score', v_score,
    'totalQuestions', v_critical_total + v_other_total,
    'criticalCorrect', v_critical_correct,
    'criticalTotal', v_critical_total,
    'otherCorrect', v_other_correct,
    'otherTotal', v_other_total,
    'errors', v_errors,
    'proofId', v_proof_id
  );
end; $function$;

CREATE OR REPLACE FUNCTION public.spogomi_submit_registration_quiz_legacy(p_event_id uuid, p_division_id uuid, p_user_id text, p_quiz_version text, p_answers jsonb, p_experience text DEFAULT NULL::text, p_experience_description text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_definition jsonb;
  v_question jsonb;
  v_answers jsonb := coalesce(p_answers, '{}'::jsonb);
  v_answer text;
  v_correct_option text;
  v_errors jsonb := '[]'::jsonb;
  v_proof_id uuid;
  v_quiz_version text;
  v_critical_total integer := 0;
  v_critical_correct integer := 0;
  v_other_total integer := 0;
  v_other_correct integer := 0;
  v_total integer;
  v_correct integer;
  v_passed boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or length(btrim(coalesce(p_user_id, ''))) = 0
     or length(btrim(coalesce(p_quiz_version, ''))) = 0
     or jsonb_typeof(v_answers) <> 'object'
     or p_experience is not null and p_experience not in ('yes', 'no', 'prefer_not_to_say')
     or length(coalesce(p_experience_description, '')) > 2000 then
    raise exception using errcode = '22023', message = 'invalid_spogomi_registration_quiz_submission';
  end if;

  v_definition := public.spogomi_registration_quiz_definition(p_event_id, p_division_id);
  if coalesce((v_definition ->> 'available')::boolean, false) = false then
    raise exception using errcode = '42501', message = 'spogomi_registration_quiz_unavailable';
  end if;
  v_quiz_version := v_definition ->> 'quizVersion';
  if p_quiz_version is distinct from v_quiz_version then
    raise exception using errcode = 'PT409', message = 'spogomi_registration_quiz_stale';
  end if;

  for v_question in select value from jsonb_array_elements(v_definition -> 'questions') as questions(value) loop
    v_answer := v_answers ->> (v_question ->> 'id');
    v_correct_option := v_question ->> 'correctOptionId';
    if (v_question ->> 'critical')::boolean then
      v_critical_total := v_critical_total + 1;
    else
      v_other_total := v_other_total + 1;
    end if;
    if v_answer = v_correct_option then
      if (v_question ->> 'critical')::boolean then v_critical_correct := v_critical_correct + 1; else v_other_correct := v_other_correct + 1; end if;
    else
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('questionId', v_question ->> 'id', 'explanation', v_question ->> 'explanation'));
    end if;
  end loop;

  v_total := v_critical_total + v_other_total;
  v_correct := v_critical_correct + v_other_correct;
  v_passed := v_critical_correct = v_critical_total and (v_other_total = 0 or v_other_correct * 100 >= v_other_total * 80);
  if v_passed then
    insert into public.spogomi_registration_quiz_proofs (
      event_id, division_id, clerk_id, quiz_version, score,
      critical_correct, critical_total, other_correct, other_total
    ) values (
      p_event_id, p_division_id, btrim(p_user_id), v_quiz_version,
      round(v_correct * 100.0 / nullif(v_total, 0))::integer,
      v_critical_correct, v_critical_total, v_other_correct, v_other_total
    ) on conflict (event_id, division_id, clerk_id, quiz_version) do update
      set score = excluded.score,
          critical_correct = excluded.critical_correct,
          critical_total = excluded.critical_total,
          other_correct = excluded.other_correct,
          other_total = excluded.other_total,
          passed_at = now()
    returning id into v_proof_id;
  end if;

  return jsonb_build_object(
    'passed', v_passed,
    'quizVersion', v_quiz_version,
    'score', round(v_correct * 100.0 / nullif(v_total, 0))::integer,
    'totalQuestions', v_total,
    'criticalCorrect', v_critical_correct,
    'criticalTotal', v_critical_total,
    'otherCorrect', v_other_correct,
    'otherTotal', v_other_total,
    'errors', v_errors,
    'proofId', v_proof_id
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_submit_registration_quiz(p_event_id uuid, p_division_id uuid, p_user_id text, p_quiz_version text, p_answers jsonb, p_experience text DEFAULT NULL::text, p_experience_description text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_definition jsonb;
  v_question jsonb;
  v_answers jsonb := coalesce(p_answers, '{}'::jsonb);
  v_answer text;
  v_correct_option text;
  v_errors jsonb := '[]'::jsonb;
  v_proof_id uuid;
  v_quiz_version text;
  v_contract_revision bigint;
  v_critical_total integer := 0;
  v_critical_correct integer := 0;
  v_other_total integer := 0;
  v_other_correct integer := 0;
  v_total integer;
  v_correct integer;
  v_passed boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or length(btrim(coalesce(p_user_id, ''))) = 0
     or length(btrim(coalesce(p_quiz_version, ''))) = 0
     or jsonb_typeof(v_answers) <> 'object'
     or p_experience is not null and p_experience not in ('yes', 'no', 'prefer_not_to_say')
     or length(coalesce(p_experience_description, '')) > 2000 then
    raise exception using errcode = '22023', message = 'invalid_spogomi_registration_quiz_submission';
  end if;

  v_definition := public.spogomi_registration_quiz_definition(p_event_id, p_division_id);
  if coalesce((v_definition ->> 'available')::boolean, false) = false then
    raise exception using errcode = '42501', message = 'spogomi_registration_quiz_unavailable';
  end if;
  v_quiz_version := v_definition ->> 'quizVersion';
  if p_quiz_version is distinct from v_quiz_version then
    raise exception using errcode = 'PT409', message = 'spogomi_registration_quiz_stale';
  end if;
  select registration_contract_revision into v_contract_revision from public.spogomi_events where id = p_event_id;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI event not found'; end if;

  for v_question in select value from jsonb_array_elements(v_definition -> 'questions') as questions(value) loop
    v_answer := v_answers ->> (v_question ->> 'id');
    v_correct_option := v_question ->> 'correctOptionId';
    if (v_question ->> 'critical')::boolean then v_critical_total := v_critical_total + 1; else v_other_total := v_other_total + 1; end if;
    if v_answer = v_correct_option then
      if (v_question ->> 'critical')::boolean then v_critical_correct := v_critical_correct + 1; else v_other_correct := v_other_correct + 1; end if;
    else
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('questionId', v_question ->> 'id', 'explanation', v_question ->> 'explanation'));
    end if;
  end loop;

  v_total := v_critical_total + v_other_total;
  v_correct := v_critical_correct + v_other_correct;
  v_passed := v_critical_correct = v_critical_total and (v_other_total = 0 or v_other_correct * 100 >= v_other_total * 80);
  if v_passed then
    insert into public.spogomi_registration_quiz_proofs (
      event_id, division_id, clerk_id, quiz_version, registration_contract_revision,
      score, critical_correct, critical_total, other_correct, other_total
    ) values (
      p_event_id, p_division_id, btrim(p_user_id), v_quiz_version, v_contract_revision,
      round(v_correct * 100.0 / nullif(v_total, 0))::integer,
      v_critical_correct, v_critical_total, v_other_correct, v_other_total
    ) on conflict (event_id, division_id, clerk_id, quiz_version, registration_contract_revision) do update
      set score = excluded.score,
          critical_correct = excluded.critical_correct,
          critical_total = excluded.critical_total,
          other_correct = excluded.other_correct,
          other_total = excluded.other_total,
          passed_at = now()
    returning id into v_proof_id;
  end if;

  return jsonb_build_object(
    'passed', v_passed,
    'quizVersion', v_quiz_version,
    'score', round(v_correct * 100.0 / nullif(v_total, 0))::integer,
    'totalQuestions', v_total,
    'criticalCorrect', v_critical_correct,
    'criticalTotal', v_critical_total,
    'otherCorrect', v_other_correct,
    'otherTotal', v_other_total,
    'errors', v_errors,
    'proofId', v_proof_id
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_transition_event(p_event_id uuid, p_transition text, p_expected_revision bigint, p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_snapshot public.spogomi_event_closure_snapshots%rowtype;
  v_closed_at timestamptz;
  v_next_revision bigint;
  v_anomalies jsonb := '[]'::jsonb;
begin
  -- PURPOSE: serialize the explicit start/closure transition of one edition.
  -- CALLER: server-only cockpit action after Clerk ACTIVE_ROLE and event scope checks.
  -- AUTHORIZATION_BOUNDARY: service_role only; business authorization stays in the server route.
  -- IDEMPOTENCY: start replays in in_progress; closure replays its immutable snapshot.
  -- ATOMICITY: event lock, action phase, snapshot and revision commit together.
  if coalesce(auth.role(), '') <> 'service_role'
     or p_event_id is null
     or p_transition not in ('start', 'close')
     or p_expected_revision is null
     or p_expected_revision < 0
     or length(btrim(coalesce(p_actor_clerk_id, ''))) = 0 then
    raise exception using errcode = '42501', message = 'Invalid SPOGOMI lifecycle transition';
  end if;

  select * into v_event
    from public.spogomi_events
   where id = p_event_id
   for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'SPOGOMI event not found';
  end if;
  perform set_config('spogomi.change_actor', btrim(p_actor_clerk_id), true);

  if p_transition = 'start' then
    if v_event.state = 'in_progress' then
      return jsonb_build_object(
        'already_processed', true,
        'transition', 'start',
        'eventId', v_event.id,
        'state', v_event.state,
        'compositionRevision', v_event.composition_revision
      );
    end if;
    if v_event.composition_revision <> p_expected_revision then
      raise exception using errcode = 'PT409', message = 'The SPOGOMI event changed since the start preview';
    end if;
    if v_event.state <> 'composition_locked' then
      raise exception using errcode = 'check_violation', message = 'The SPOGOMI event is not ready to start';
    end if;
    update public.spogomi_events
       set state = 'in_progress',
           composition_revision = composition_revision + 1,
           updated_at = now()
     where id = p_event_id;
    v_next_revision := v_event.composition_revision + 1;
    return jsonb_build_object(
      'already_processed', false,
      'transition', 'start',
      'eventId', v_event.id,
      'state', 'in_progress',
      'compositionRevision', v_next_revision
    );
  end if;

  select * into v_snapshot
    from public.spogomi_event_closure_snapshots
   where event_id = p_event_id;
  if found and v_event.state in ('judging', 'certified', 'archived') then
    return jsonb_build_object(
      'already_processed', true,
      'transition', 'close',
      'eventId', v_event.id,
      'state', v_event.state,
      'endsAt', v_event.ends_at,
      'compositionRevision', v_event.composition_revision,
      'snapshotId', v_snapshot.id,
      'snapshotVersion', v_snapshot.snapshot_version
    );
  end if;
  if v_event.composition_revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI event changed since the closure preview';
  end if;
  if v_event.state <> 'in_progress' then
    raise exception using errcode = 'check_violation', message = 'Only a started SPOGOMI event can be closed';
  end if;
  if found then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI closure snapshot is inconsistent with the event state';
  end if;

  v_closed_at := clock_timestamp();
  update public.spogomi_events
     set state = 'judging',
         ends_at = v_closed_at,
         composition_revision = composition_revision + 1,
         updated_at = now()
   where id = p_event_id;
  update public.actions
     set action_phase = 'post_action_draft', updated_at = now()
   where id = v_event.action_id;
  v_next_revision := v_event.composition_revision + 1;

  if not public.spogomi_route_coverage_complete(p_event_id) then
    v_anomalies := v_anomalies || jsonb_build_array(jsonb_build_object(
      'kind', 'missing', 'code', 'planned_route', 'message', 'Le parcours prévu n’est pas complet.',
      'provenance', jsonb_build_array('spogomi_event_routes')
    ));
  end if;
  if v_event.regulation_status <> 'complete' or exists (
    select 1 from public.spogomi_divisions where event_id = p_event_id and regulation_status <> 'complete'
  ) then
    v_anomalies := v_anomalies || jsonb_build_array(jsonb_build_object(
      'kind', 'missing', 'code', 'regulation', 'message', 'Le règlement applicable n’est pas complet.',
      'provenance', jsonb_build_array('spogomi_events', 'spogomi_divisions')
    ));
  end if;
  if not exists (select 1 from public.spogomi_teams where event_id = p_event_id) then
    v_anomalies := v_anomalies || jsonb_build_array(jsonb_build_object(
      'kind', 'missing', 'code', 'teams', 'message', 'Aucune équipe n’est enregistrée.',
      'provenance', jsonb_build_array('spogomi_teams')
    ));
  end if;
  if exists (select 1 from public.spogomi_participants where event_id = p_event_id and attendance_status = 'unknown') then
    v_anomalies := v_anomalies || jsonb_build_array(jsonb_build_object(
      'kind', 'unverified', 'code', 'attendance', 'message', 'Des présences restent non vérifiées.',
      'provenance', jsonb_build_array('spogomi_participants')
    ));
  end if;
  if exists (
    select 1
      from public.spogomi_teams t
      left join public.spogomi_result_submissions s
        on s.id = t.certified_submission_id
       and s.event_id = t.event_id
       and s.team_id = t.id
       and s.status = 'certified'
      left join public.spogomi_team_closure_decisions d
        on d.event_id = t.event_id
       and d.team_id = t.id
       and d.is_current
     where t.event_id = p_event_id
       and coalesce(
             d.status,
             case when s.id is not null then 'present_measured' else 'result_missing' end
           ) not in ('absent', 'forfeit')
       and (
         s.id is null
         or coalesce(d.status, 'present_measured') in ('result_missing', 'contested')
       )
  ) then
    v_anomalies := v_anomalies || jsonb_build_array(jsonb_build_object(
      'kind', 'certification_blocker', 'code', 'results', 'message', 'Les résultats ne sont pas tous certifiés.',
      'provenance', jsonb_build_array('spogomi_teams', 'spogomi_result_submissions', 'spogomi_team_closure_decisions')
    ));
  end if;
  if exists (
    select 1
      from public.spogomi_result_submissions s
      left join public.spogomi_teams t on t.id = s.team_id and t.event_id = s.event_id
     where s.event_id = p_event_id and t.id is null
  ) then
    v_anomalies := v_anomalies || jsonb_build_array(jsonb_build_object(
      'kind', 'inconsistent', 'code', 'result_team_scope', 'message', 'Une soumission de résultat ne correspond pas à une équipe de cette édition.',
      'provenance', jsonb_build_array('spogomi_result_submissions', 'spogomi_teams')
    ));
  end if;
  if exists (select 1 from public.spogomi_operational_measurements where event_id = p_event_id and status in ('draft', 'submitted')) then
    v_anomalies := v_anomalies || jsonb_build_array(jsonb_build_object(
      'kind', 'unverified', 'code', 'measurements', 'message', 'Des mesures restent à vérifier ou certifier.',
      'provenance', jsonb_build_array('spogomi_operational_measurements')
    ));
  end if;
  if exists (select 1 from public.spogomi_field_incidents where event_id = p_event_id and decision_status = 'open') then
    v_anomalies := v_anomalies || jsonb_build_array(jsonb_build_object(
      'kind', 'unverified', 'code', 'incidents', 'message', 'Des incidents terrain restent ouverts.',
      'provenance', jsonb_build_array('spogomi_field_incidents')
    ));
  end if;
  if not exists (select 1 from public.spogomi_action_consolidations where event_id = p_event_id and is_current and status = 'published') then
    v_anomalies := v_anomalies || jsonb_build_array(jsonb_build_object(
      'kind', 'unverified', 'code', 'environmental_consolidation', 'message', 'La consolidation environnementale n’est pas publiée.',
      'provenance', jsonb_build_array('spogomi_action_consolidations')
    ));
  end if;

  insert into public.spogomi_event_closure_snapshots (
    event_id, event_state, closed_at, actor_clerk_id, event_revision, snapshot
  ) values (
    p_event_id, 'judging', v_closed_at, btrim(p_actor_clerk_id), v_next_revision,
    jsonb_build_object(
      'snapshotVersion', 1,
      'event', jsonb_build_object(
        'id', v_event.id, 'name', v_event.name, 'mode', v_event.mode,
        'state', 'judging', 'startsAt', v_event.starts_at, 'endsAt', v_closed_at,
        'regulationVersion', v_event.regulation_version,
        'regulationStatus', v_event.regulation_status
      ),
      'divisions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'type', d.division_type, 'regulationStatus', d.regulation_status
      ) order by d.division_type) from public.spogomi_divisions d where d.event_id = p_event_id), '[]'::jsonb),
      'routes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'divisionId', r.division_id, 'source', r.source, 'fileName', r.file_name,
        'routeVersion', r.route_version, 'pointCount', r.point_count,
        'referenceDistanceKm', r.reference_distance_km
      ) order by r.division_id nulls first) from public.spogomi_event_routes r where r.event_id = p_event_id), '[]'::jsonb),
      'teams', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'divisionId', t.division_id, 'teamNumber', t.team_number,
        'publicName', t.public_name, 'compositionState', t.composition_state
      ) order by t.division_id, t.team_number) from public.spogomi_teams t where t.event_id = p_event_id), '[]'::jsonb),
      'attendance', coalesce((select jsonb_agg(jsonb_build_object(
        'divisionId', attendance.division_id,
        'registered', attendance.registered,
        'present', attendance.present,
        'absent', attendance.absent,
        'unknown', attendance.unknown
      ) order by attendance.division_id) from (
        select p.division_id,
          count(*) filter (where p.registration_status = 'registered') as registered,
          count(*) filter (where p.attendance_status = 'present') as present,
          count(*) filter (where p.attendance_status = 'absent') as absent,
          count(*) filter (where p.attendance_status = 'unknown') as unknown
        from public.spogomi_participants p
        where p.event_id = p_event_id
        group by p.division_id
      ) attendance), '[]'::jsonb),
      'closureDecisions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'divisionId', d.division_id, 'teamId', d.team_id,
        'status', d.status, 'sportEligible', d.sport_eligible,
        'environmentalEligibility', d.environmental_eligibility,
        'decisionVersion', d.decision_version, 'decidedAt', d.decided_at
      ) order by d.division_id, d.team_id) from public.spogomi_team_closure_decisions d where d.event_id = p_event_id and d.is_current), '[]'::jsonb),
      'results', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'teamId', s.team_id, 'status', s.status, 'version', s.version
      ) order by s.team_id, s.version desc) from public.spogomi_result_submissions s where s.event_id = p_event_id), '[]'::jsonb),
      'measurements', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'divisionId', m.division_id, 'teamId', m.team_id,
        'status', m.status, 'revision', m.revision, 'provenance', m.provenance
      ) order by m.division_id, m.team_id, m.revision desc) from public.spogomi_operational_measurements m where m.event_id = p_event_id), '[]'::jsonb),
      'certifications', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'participantId', a.participant_id, 'kind', a.kind, 'status', a.status,
        'certificationVersion', a.certification_version, 'certifiedAt', a.certified_at
      ) order by a.kind, a.participant_id) from public.spogomi_recognition_attestations a where a.event_id = p_event_id), '[]'::jsonb),
      'rankings', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'divisionId', t.division_id, 'teamId', r.team_id, 'kind', r.kind,
        'rank', r.rank, 'status', r.status, 'decisionVersion', r.decision_version,
        'sourceReference', r.source_reference
      ) order by t.division_id, r.kind, r.rank) from public.spogomi_official_rankings r join public.spogomi_teams t on t.id = r.team_id where r.event_id = p_event_id), '[]'::jsonb),
      'consolidation', coalesce((select jsonb_build_object(
        'id', c.id, 'status', c.status, 'projectionVersion', c.projection_version,
        'projectionRevision', c.projection_revision, 'sourceHash', c.source_hash,
        'mappingVersion', c.mapping_version, 'sourceSubmissionIds', c.source_submission_ids
      ) from public.spogomi_action_consolidations c where c.event_id = p_event_id and c.is_current limit 1), jsonb_build_object('status', 'missing')),
      'anomalies', v_anomalies,
      'provenance', jsonb_build_object(
        'eventRevision', v_next_revision,
        'sources', jsonb_build_array(
          'spogomi_events', 'spogomi_divisions', 'spogomi_event_routes', 'spogomi_teams',
          'spogomi_participants', 'spogomi_team_closure_decisions', 'spogomi_result_submissions',
          'spogomi_operational_measurements', 'spogomi_recognition_attestations',
          'spogomi_official_rankings', 'spogomi_action_consolidations'
        )
      )
    )
  ) returning * into v_snapshot;

  return jsonb_build_object(
    'already_processed', false,
    'transition', 'close',
    'eventId', p_event_id,
    'state', 'judging',
    'endsAt', v_closed_at,
    'compositionRevision', v_next_revision,
    'snapshotId', v_snapshot.id,
    'snapshotVersion', v_snapshot.snapshot_version,
    'snapshot', v_snapshot.snapshot
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_update_division_regulation_apply(p_event_id uuid, p_division_id uuid, p_expected_revision bigint, p_actor_clerk_id text, p_regulation_version text, p_regulation_status text, p_regulation_source_reference text, p_regulation_config jsonb, p_team_size_config jsonb)
 RETURNS spogomi_divisions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_division public.spogomi_divisions%rowtype;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_event_id is null or p_division_id is null
     or length(btrim(coalesce(p_actor_clerk_id, ''))) = 0
     or length(btrim(coalesce(p_regulation_version, ''))) = 0
     or p_regulation_status not in ('incomplete', 'complete')
     or jsonb_typeof(coalesce(p_regulation_config, '{}'::jsonb)) <> 'object'
     or jsonb_typeof(coalesce(p_team_size_config, '{}'::jsonb)) <> 'object' then
    raise exception using errcode = '42501', message = 'SPOGOMI division regulation update is forbidden';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI event not found'; end if;
  if v_event.composition_revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI preparation revision changed';
  end if;
  select * into v_division from public.spogomi_divisions
   where id = p_division_id and event_id = p_event_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI division not found'; end if;
  update public.spogomi_divisions
     set regulation_version = btrim(p_regulation_version),
         regulation_status = p_regulation_status,
         regulation_source_reference = nullif(btrim(coalesce(p_regulation_source_reference, '')), ''),
         regulation_config = p_regulation_config,
         team_size_config = p_team_size_config,
         updated_at = now()
   where id = p_division_id
   returning * into v_division;
  return v_division;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_update_division_regulation(p_event_id uuid, p_division_id uuid, p_expected_revision bigint, p_actor_clerk_id text, p_regulation_version text, p_regulation_status text, p_regulation_source_reference text, p_regulation_config jsonb, p_team_size_config jsonb, p_categories jsonb, p_environment_mappings jsonb)
 RETURNS spogomi_divisions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_division public.spogomi_divisions%rowtype;
  v_item jsonb;
  v_category_id uuid;
  v_category_code text;
  v_mapping_version text;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or p_event_id is null or p_division_id is null
     or p_expected_revision is null or p_expected_revision < 0
     or length(btrim(coalesce(p_actor_clerk_id, ''))) = 0
     or length(btrim(coalesce(p_regulation_version, ''))) = 0
     or p_regulation_status not in ('incomplete', 'complete')
     or jsonb_typeof(coalesce(p_regulation_config, '{}'::jsonb)) <> 'object'
     or jsonb_typeof(coalesce(p_team_size_config, '{}'::jsonb)) <> 'object'
     or jsonb_typeof(coalesce(p_categories, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_environment_mappings, '[]'::jsonb)) <> 'array' then
    raise exception using errcode = '42501', message = 'SPOGOMI division regulation update is forbidden';
  end if;

  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI event not found'; end if;
  if v_event.composition_revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'The SPOGOMI preparation revision changed';
  end if;
  if v_event.state not in ('draft', 'registration_open') then
    raise exception using errcode = '23514', message = 'La configuration du règlement est verrouillée par l’état de l’édition';
  end if;
  if exists (select 1 from public.spogomi_result_submissions where event_id = p_event_id and division_id = p_division_id) then
    raise exception using errcode = '23514', message = 'La configuration est protégée après la première soumission';
  end if;

  select * into v_division from public.spogomi_divisions
   where id = p_division_id and event_id = p_event_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI division not found'; end if;

  if v_division.division_type = 'casual' and (
    jsonb_typeof(p_team_size_config #> '{casual,minMembers}') not in ('number', 'null')
    or jsonb_typeof(p_team_size_config #> '{casual,maxMembers}') not in ('number', 'null')
    or (p_team_size_config #>> '{casual,minMembers}' is not null and (p_team_size_config #>> '{casual,minMembers}') !~ '^[1-9][0-9]*$')
    or (p_team_size_config #>> '{casual,maxMembers}' is not null and (p_team_size_config #>> '{casual,maxMembers}') !~ '^[1-9][0-9]*$')
    or ((p_team_size_config #>> '{casual,minMembers}')::integer > (p_team_size_config #>> '{casual,maxMembers}')::integer)
  ) then
    raise exception using errcode = '23514', message = 'Les bornes Casual sont invalides';
  end if;
  if p_regulation_status = 'complete' and jsonb_array_length(p_categories) = 0 then
    raise exception using errcode = '23514', message = 'Une configuration complète nécessite au moins une catégorie';
  end if;

  for v_item in select value from jsonb_array_elements(p_categories)
  loop
    v_category_code := btrim(coalesce(v_item ->> 'code', ''));
    if v_category_code = '' or btrim(coalesce(v_item ->> 'label', '')) = '' or btrim(coalesce(v_item ->> 'unit', '')) = '' then
      raise exception using errcode = '23514', message = 'Chaque catégorie doit avoir un code, un libellé et une unité';
    end if;
    if (select count(*) from jsonb_array_elements(p_categories) item where btrim(coalesce(item ->> 'code', '')) = v_category_code) > 1 then
      raise exception using errcode = '23514', message = 'Les codes de catégorie doivent être uniques';
    end if;
    if v_item ->> 'measurementKind' not in ('mass', 'count', 'volume')
       or v_item ->> 'coefficientStatus' not in ('unknown', 'confirmed', 'not_applicable')
       or jsonb_typeof(v_item -> 'isComplete') <> 'boolean'
       or jsonb_typeof(v_item -> 'displayOrder') <> 'number' then
      raise exception using errcode = '23514', message = 'La catégorie contient une valeur non autorisée';
    end if;
    if v_item ->> 'coefficientStatus' = 'confirmed' and (v_item -> 'coefficient') is null then
      raise exception using errcode = '23514', message = 'Un coefficient confirmé doit être renseigné';
    end if;
  end loop;

  if jsonb_typeof(p_regulation_config -> 'rounding') = 'object' then
    if (p_regulation_config #>> '{rounding,mode}') not in ('half_up', 'down', 'up')
       or (p_regulation_config #>> '{rounding,decimals}') !~ '^[0-6]$' then
      raise exception using errcode = '23514', message = 'L’arrondi du règlement est invalide';
    end if;
  end if;
  if jsonb_typeof(p_regulation_config -> 'eligibility') = 'object'
     and jsonb_typeof(p_regulation_config #> '{eligibility,requiresAllCategories}') <> 'boolean' then
    raise exception using errcode = '23514', message = 'L’éligibilité du règlement est invalide';
  end if;
  if jsonb_typeof(p_regulation_config -> 'tiebreakers') <> 'array' then
    raise exception using errcode = '23514', message = 'Les départages du règlement sont requis';
  end if;
  if exists (select 1 from jsonb_array_elements_text(p_regulation_config -> 'tiebreakers') value where value not in ('sporting_score', 'mass_grams', 'counted_objects')) then
    raise exception using errcode = '23514', message = 'Un départage du règlement est inconnu';
  end if;

  v_mapping_version := coalesce(v_event.environmental_mapping_version, 'spogomi-cleanmymap-v1');
  delete from public.spogomi_environment_category_mappings where event_id = p_event_id and division_id = p_division_id;
  delete from public.spogomi_category_rules where event_id = p_event_id and division_id = p_division_id;
  for v_item in select value from jsonb_array_elements(p_categories)
  loop
    v_category_id := nullif(v_item ->> 'id', '')::uuid;
    insert into public.spogomi_category_rules (
      event_id, division_id, regulation_version, code, label, measurement_kind, unit,
      coefficient, coefficient_status, environmental_category_slug, display_order, is_complete
    ) values (
      p_event_id, p_division_id, btrim(p_regulation_version), btrim(v_item ->> 'code'), btrim(v_item ->> 'label'),
      v_item ->> 'measurementKind', btrim(v_item ->> 'unit'), nullif(v_item ->> 'coefficient', '')::numeric,
      v_item ->> 'coefficientStatus', nullif(btrim(v_item ->> 'environmentalCategorySlug'), ''),
      (v_item ->> 'displayOrder')::integer, (v_item ->> 'isComplete')::boolean
    ) returning id into v_category_id;
  end loop;

  for v_item in select value from jsonb_array_elements(p_environment_mappings)
  loop
    select c.id into v_category_id
      from public.spogomi_category_rules c
     where c.event_id = p_event_id and c.division_id = p_division_id
       and c.regulation_version = btrim(p_regulation_version)
       and c.code = btrim(v_item ->> 'categoryCode');
    if v_category_id is null then
      raise exception using errcode = '23514', message = 'Chaque correspondance environnementale doit viser une catégorie';
    end if;
    if v_item ->> 'mappingStatus' = 'mapped' and (
      nullif(btrim(v_item ->> 'environmentalCategorySlug'), '') is null
      or v_item ->> 'sourceField' not in ('mass_grams', 'object_count', 'quantity')
      or v_item ->> 'targetUnit' not in ('grams', 'count', 'quantity')
      or nullif(v_item ->> 'unitFactorToTarget', '') is null
      or (v_item ->> 'unitFactorToTarget')::numeric <= 0
    ) then
      raise exception using errcode = '23514', message = 'Une correspondance mappée est incomplète';
    end if;
    if v_item ->> 'mappingStatus' <> 'mapped' and length(btrim(coalesce(v_item ->> 'exclusionReason', ''))) = 0 then
      raise exception using errcode = '23514', message = 'Une correspondance exclue ou non mappée doit être justifiée';
    end if;
    insert into public.spogomi_environment_category_mappings (
      event_id, division_id, category_rule_id, mapping_version, category_code,
      environmental_category_slug, source_field, source_unit, target_unit,
      unit_factor_to_target, counts_toward_total, is_megots, mapping_status, exclusion_reason
    ) values (
      p_event_id, p_division_id, v_category_id, v_mapping_version, btrim(v_item ->> 'categoryCode'),
      nullif(btrim(v_item ->> 'environmentalCategorySlug'), ''), v_item ->> 'sourceField', btrim(coalesce(v_item ->> 'sourceUnit', '')),
      v_item ->> 'targetUnit', nullif(v_item ->> 'unitFactorToTarget', '')::numeric,
      (v_item ->> 'countsTowardTotal')::boolean, (v_item ->> 'isMegots')::boolean,
      v_item ->> 'mappingStatus', nullif(btrim(v_item ->> 'exclusionReason'), '')
    );
  end loop;

  select * into v_division
    from public.spogomi_update_division_regulation(
      p_event_id, p_division_id, p_expected_revision, p_actor_clerk_id,
      p_regulation_version, p_regulation_status, p_regulation_source_reference,
      p_regulation_config, p_team_size_config
    );
  if p_regulation_status = 'complete' and not public.spogomi_division_regulation_is_complete(p_event_id, p_division_id, btrim(p_regulation_version)) then
    raise exception using errcode = '23514', message = 'La configuration complète ne satisfait pas les prérequis de certification';
  end if;
  update public.spogomi_events set composition_revision = composition_revision + 1, updated_at = now() where id = p_event_id;
  return v_division;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_update_event_metadata(p_event_id uuid, p_expected_revision bigint, p_actor_clerk_id text, p_name text, p_location_label text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone, p_mode text, p_team_size_config jsonb, p_public_visibility text, p_public_results_visibility text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_casual_config jsonb;
  v_min_json jsonb;
  v_max_json jsonb;
  v_min_members integer;
  v_max_members integer;
  v_rules_changed boolean;
  v_revision bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI event updates require the server role';
  end if;
  if p_actor_clerk_id is null or length(btrim(p_actor_clerk_id)) = 0 then
    raise exception using errcode = 'check_violation', message = 'A composition actor is required';
  end if;
  if p_mode not in ('casual', 'world_cup', 'mixed') then
    raise exception using errcode = 'check_violation', message = 'Invalid SPOGOMI event mode';
  end if;
  if jsonb_typeof(p_team_size_config) <> 'object' then
    raise exception using errcode = 'check_violation', message = 'Invalid SPOGOMI team-size configuration';
  end if;

  select * into v_event
    from public.spogomi_events
   where id = p_event_id
   for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found';
  end if;
  if p_mode = 'mixed' and v_event.mode <> 'mixed' then
    raise exception using errcode = 'check_violation', message = 'Converting an existing SPOGOMI event to mixed is not allowed';
  end if;
  if v_event.mode is distinct from p_mode then
    raise exception using errcode = 'check_violation', message = 'Changing the mode of an existing SPOGOMI event is not allowed';
  end if;
  if v_event.composition_revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'SPOGOMI event changed since the page was loaded';
  end if;

  v_rules_changed := v_event.team_size_config is distinct from p_team_size_config;
  if v_rules_changed and (
    v_event.state not in ('draft', 'registration_open')
    or exists (
      select 1
        from public.spogomi_teams team
       where team.event_id = p_event_id
         and public.spogomi_team_requires_composition_correction(p_event_id, team.id)
    )
  ) then
    raise exception using errcode = 'check_violation', message = 'SPOGOMI mode and team-size rules are immutable after composition lock';
  end if;

  v_casual_config := p_team_size_config -> 'casual';
  v_min_json := v_casual_config -> 'minMembers';
  v_max_json := v_casual_config -> 'maxMembers';
  if p_mode in ('casual', 'mixed') then
    if (v_min_json is not null and jsonb_typeof(v_min_json) not in ('number', 'null'))
       or (v_max_json is not null and jsonb_typeof(v_max_json) not in ('number', 'null'))
       or (jsonb_typeof(v_min_json) = 'number' and (v_min_json #>> '{}') !~ '^-?[0-9]+$')
       or (jsonb_typeof(v_max_json) = 'number' and (v_max_json #>> '{}') !~ '^-?[0-9]+$') then
      raise exception using errcode = 'check_violation', message = 'Casual team-size bounds must be positive integers or null';
    end if;
    v_min_members := case when jsonb_typeof(v_min_json) = 'number' then (v_min_json #>> '{}')::integer else null end;
    v_max_members := case when jsonb_typeof(v_max_json) = 'number' then (v_max_json #>> '{}')::integer else null end;
    if (v_min_members is not null and v_min_members < 1)
       or (v_max_members is not null and v_max_members < 1)
       or (v_min_members is not null and v_max_members is not null and v_min_members > v_max_members) then
      raise exception using errcode = 'check_violation', message = 'Casual team-size bounds are invalid';
    end if;
  end if;

  if v_rules_changed and p_mode = 'world_cup' and exists (
    select 1
      from public.spogomi_teams team
      join public.spogomi_divisions division on division.id = team.division_id
      left join public.spogomi_participants participant
        on participant.team_id = team.id
       and participant.event_id = p_event_id
       and participant.registration_status = 'registered'
     where team.event_id = p_event_id
       and division.division_type = 'world_cup'
     group by team.id
    having count(participant.id) <> 3
  ) then
    raise exception using errcode = 'check_violation', message = 'World Cup teams require exactly three members';
  end if;
  if v_rules_changed and p_mode in ('casual', 'mixed') and exists (
    select 1
      from (
        select team.id, count(participant.id) as member_count
          from public.spogomi_teams team
          join public.spogomi_divisions division on division.id = team.division_id
          left join public.spogomi_participants participant
            on participant.team_id = team.id
           and participant.event_id = p_event_id
           and participant.registration_status = 'registered'
         where team.event_id = p_event_id
           and division.division_type = 'casual'
         group by team.id
      ) team_sizes
     where (v_min_members is not null and member_count < v_min_members)
        or (v_max_members is not null and member_count > v_max_members)
  ) then
    raise exception using errcode = 'check_violation', message = 'A Casual team is outside the event bounds';
  end if;

  perform set_config('spogomi.change_actor', btrim(p_actor_clerk_id), true);
  perform set_config('spogomi.composition_write_context', 'event_metadata_update', true);
  update public.spogomi_events
     set name = p_name,
         location_label = p_location_label,
         starts_at = p_starts_at,
         ends_at = p_ends_at,
         mode = p_mode,
         team_size_config = p_team_size_config,
         public_visibility = p_public_visibility,
         public_results_visibility = p_public_results_visibility,
         composition_revision = composition_revision + case when v_rules_changed then 1 else 0 end,
         updated_at = now()
   where id = p_event_id;
  select composition_revision into v_revision from public.spogomi_events where id = p_event_id;
  select * into v_event from public.spogomi_events where id = p_event_id;
  return jsonb_build_object(
    'id', v_event.id,
    'action_id', v_event.action_id,
    'created_by_clerk_id', v_event.created_by_clerk_id,
    'name', v_event.name,
    'location_label', v_event.location_label,
    'mode', v_event.mode,
    'state', v_event.state,
    'starts_at', v_event.starts_at,
    'ends_at', v_event.ends_at,
    'team_size_config', v_event.team_size_config,
    'creation_state', v_event.creation_state,
    'event_slug', v_event.event_slug,
    'public_visibility', v_event.public_visibility,
    'public_results_visibility', v_event.public_results_visibility,
    'composition_revision', v_revision
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_update_participant_private_label(p_event_id uuid, p_division_id uuid, p_participant_id uuid, p_expected_revision bigint, p_expected_private_label text, p_private_label text, p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_participant public.spogomi_participants%rowtype;
  v_label text := public.spogomi_normalize_team_public_name(nullif(btrim(coalesce(p_private_label, '')), ''));
  v_revision bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI place-label updates require the server role';
  end if;
  if v_label is null or length(v_label) = 0 or length(v_label) > 160 or v_label ~ '[[:cntrl:]]' then
    raise exception using errcode = 'check_violation', message = 'The private place label must contain between 1 and 160 characters';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found or v_event.composition_revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'SPOGOMI composition changed since the page was loaded';
  end if;
  if v_event.state not in ('draft', 'registration_open') then
    raise exception using errcode = 'check_violation', message = 'SPOGOMI place labels can only be edited during preparation';
  end if;
  select * into v_participant from public.spogomi_participants where id = p_participant_id and event_id = p_event_id and division_id = p_division_id for update;
  if not found or v_participant.registration_status <> 'registered' then
    raise exception using errcode = 'no_data_found', message = 'Registered SPOGOMI place not found in this division';
  end if;
  if v_participant.display_name is distinct from p_expected_private_label then
    raise exception using errcode = 'PT409', message = 'The private place label changed since the page was loaded';
  end if;
  if v_participant.team_id is not null and exists (select 1 from public.spogomi_teams where id = v_participant.team_id and event_id = p_event_id and division_id = p_division_id and composition_state in ('locked', 'verified')) then
    raise exception using errcode = 'check_violation', message = 'A locked SPOGOMI team requires an explicit audited correction procedure';
  end if;
  if v_participant.display_name is not distinct from v_label then
    return jsonb_build_object('already_processed', true, 'participantId', v_participant.id, 'displayName', v_participant.display_name, 'compositionRevision', v_event.composition_revision);
  end if;

  update public.spogomi_participants set display_name = v_label, updated_at = now() where id = v_participant.id and event_id = p_event_id and division_id = p_division_id;
  select composition_revision into v_revision from public.spogomi_events where id = p_event_id;
  insert into public.spogomi_team_composition_mutation_audit(event_id, division_id, revision, action, actor_clerk_id, participant_id, team_id, details)
  values (p_event_id, p_division_id, v_revision, 'private_label_edit', p_actor_clerk_id, v_participant.id, v_participant.team_id, jsonb_build_object('source', 'organizer_preparation', 'previousLabel', v_participant.display_name, 'privateLabel', v_label));
  return jsonb_build_object('already_processed', false, 'participantId', v_participant.id, 'displayName', v_label, 'compositionRevision', v_revision);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_update_registration_policy(p_event_id uuid, p_expected_revision bigint, p_actor_clerk_id text, p_registration_policy jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event public.spogomi_events%rowtype;
  v_policy jsonb;
  v_patch jsonb := coalesce(p_registration_policy, '{}'::jsonb);
  v_capacity integer;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     or length(btrim(coalesce(p_actor_clerk_id, ''))) = 0
     or jsonb_typeof(coalesce(p_registration_policy, '{}'::jsonb)) <> 'object' then
    raise exception using errcode = '42501', message = 'SPOGOMI registration policy update is forbidden';
  end if;
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'SPOGOMI event not found'; end if;
  if v_event.composition_revision <> p_expected_revision then raise exception using errcode = 'PT409', message = 'The SPOGOMI preparation revision changed'; end if;
  if v_event.state not in ('draft', 'registration_open') then raise exception using errcode = '23514', message = 'La préparation des inscriptions est verrouillée par l’état de l’édition'; end if;
  if v_patch ? 'capacity' and jsonb_typeof(v_patch -> 'capacity') <> 'null' then
    v_capacity := public.spogomi_registration_capacity_value(v_patch -> 'capacity');
    if v_capacity is null then raise exception using errcode = '23514', message = 'La capacité doit être un entier positif représentable'; end if;
    v_patch := jsonb_set(v_patch, '{capacity}', to_jsonb(v_capacity), true);
  end if;
  if jsonb_typeof(v_patch -> 'minorsApplicable') is not null and jsonb_typeof(v_patch -> 'minorsApplicable') <> 'boolean' then
    raise exception using errcode = '23514', message = 'La déclaration mineurs est invalide';
  end if;
  v_policy := coalesce(v_event.regulation_config -> 'registrationPolicy', '{}'::jsonb) || v_patch;
  perform set_config('spogomi.composition_write_context', 'registration_policy_update', true);
  update public.spogomi_events
     set regulation_config = jsonb_set(coalesce(regulation_config, '{}'::jsonb), '{registrationPolicy}', v_policy, true),
         composition_revision = composition_revision + 1,
         updated_at = now()
   where id = p_event_id;
  select * into v_event from public.spogomi_events where id = p_event_id;
  return to_jsonb(v_event);
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_update_team_selection_config(p_event_id uuid, p_actor_clerk_id text, p_expected_revision bigint, p_enabled boolean, p_maximum_selected_teams integer, p_questions jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare v_revision bigint; v_question jsonb;
begin
  if coalesce(auth.role(),'') <> 'service_role' or not public.spogomi_actor_is_event_organizer(p_event_id,p_actor_clerk_id) then raise exception using errcode='42501',message='spogomi_team_selection_organizer_required'; end if;
  if p_enabled is null or p_expected_revision is null or (p_maximum_selected_teams is not null and p_maximum_selected_teams < 1) or jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions)>30 then raise exception using errcode='22023',message='spogomi_team_selection_config_invalid'; end if;
  if not exists(select 1 from public.spogomi_team_selection_config where event_id=p_event_id) and p_expected_revision<>0 then raise exception using errcode = 'PT409',message='spogomi_team_selection_config_stale'; end if;
  if p_enabled and not exists(select 1 from public.spogomi_divisions where event_id=p_event_id and division_type='world_cup') then raise exception using errcode='22023',message='spogomi_team_selection_world_cup_division_required'; end if;
  if p_enabled and jsonb_array_length(p_questions)=0 then raise exception using errcode='22023',message='spogomi_team_selection_question_required'; end if;
  if (select count(distinct value->>'id') from jsonb_array_elements(p_questions))<>jsonb_array_length(p_questions) then raise exception using errcode='22023',message='spogomi_team_selection_question_ids_must_be_unique'; end if;
  for v_question in select value from jsonb_array_elements(p_questions) loop
    if jsonb_typeof(v_question) <> 'object' or length(btrim(coalesce(v_question->>'id',''))) not between 1 and 80 or length(btrim(coalesce(v_question->>'prompt',''))) not between 1 and 500 or jsonb_typeof(v_question->'required')<>'boolean' or jsonb_typeof(v_question->'critical')<>'boolean' then raise exception using errcode='22023',message='spogomi_team_selection_question_invalid'; end if;
  end loop;
  perform 1 from public.spogomi_events where id=p_event_id for update;
  if not found then raise exception using errcode='P0002',message='spogomi_team_selection_event_missing'; end if;
  insert into public.spogomi_team_selection_config(event_id,enabled,maximum_selected_teams,questions,revision,updated_by_clerk_id)
  values(p_event_id,p_enabled,p_maximum_selected_teams,p_questions,1,p_actor_clerk_id)
  on conflict(event_id) do update set enabled=excluded.enabled,maximum_selected_teams=excluded.maximum_selected_teams,questions=excluded.questions,revision=public.spogomi_team_selection_config.revision+1,updated_by_clerk_id=excluded.updated_by_clerk_id,updated_at=now()
  where public.spogomi_team_selection_config.revision=p_expected_revision
  returning revision into v_revision;
  if v_revision is null then raise exception using errcode = 'PT409',message='spogomi_team_selection_config_stale'; end if;
  return jsonb_build_object('revision',v_revision,'enabled',p_enabled,'maximumSelectedTeams',p_maximum_selected_teams,'questions',p_questions);
end; $function$;

CREATE OR REPLACE FUNCTION public.spogomi_upsert_planned_route(p_event_id uuid, p_division_id uuid, p_expected_revision bigint, p_source text, p_file_name text, p_point_count integer, p_reference_distance_km numeric, p_inferred_topology text, p_geometry_geojson jsonb, p_change_reason text, p_reference_media_id uuid, p_actor_clerk_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  -- PURPOSE: atomically upsert one planned route, enforce route_reference media purpose, and preserve replaced versions.
  -- CALLER: server-only event organizer API after Clerk/ownership authorization.
  -- AUTHORIZATION_BOUNDARY: service_role only; division ownership and route_reference media purpose are checked here.
  -- IDEMPOTENCY: expected event revision rejects stale concurrent edits with SQLSTATE 40001.
  -- ATOMICITY: event lock, revision snapshot, route update and media validation share one transaction.
  -- FAILURE_BEHAVIOR: any error rolls back; caller reloads the event revision.
  -- SEARCH_PATH: fixed to pg_catalog, public.
  -- GRANTS: service_role only below.
  v_event public.spogomi_events%rowtype;
  v_route public.spogomi_event_routes%rowtype;
  v_existing public.spogomi_event_routes%rowtype;
  v_media public.action_media%rowtype;
  v_version bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = 'insufficient_privilege', message = 'SPOGOMI route mutation requires the server role';
  end if;
  if p_actor_clerk_id is null or length(btrim(p_actor_clerk_id)) = 0 then
    raise exception using errcode = 'check_violation', message = 'A route mutation actor is required';
  end if;
  if p_source not in ('official_reference', 'gpx_reference', 'manual_reference')
     or p_file_name is null or length(btrim(p_file_name)) = 0 or length(p_file_name) > 255
     or p_point_count is null or p_point_count < 2
     or p_reference_distance_km is null or p_reference_distance_km < 0
     or p_inferred_topology not in ('loop', 'point_to_point')
     or jsonb_typeof(p_geometry_geojson) <> 'object'
     or p_geometry_geojson ->> 'type' <> 'LineString'
     or jsonb_typeof(p_geometry_geojson -> 'coordinates') <> 'array'
     or p_change_reason is not null and length(btrim(p_change_reason)) not between 3 and 500 then
    raise exception using errcode = 'check_violation', message = 'Invalid planned SPOGOMI route';
  end if;

  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found'; end if;
  if v_event.composition_revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'SPOGOMI event changed since the route preview';
  end if;
  if v_event.state in ('composition_locked', 'certified', 'closed', 'archived') then
    raise exception using errcode = 'check_violation', message = 'The planned route cannot be changed after event closure';
  end if;
  if v_event.state = 'in_progress' and (p_change_reason is null or length(btrim(p_change_reason)) < 3) then
    raise exception using errcode = 'check_violation', message = 'A correction reason is required during the event';
  end if;
  if p_division_id is not null and not exists (select 1 from public.spogomi_divisions where id = p_division_id and event_id = p_event_id) then
    raise exception using errcode = 'foreign_key_violation', message = 'The route division does not belong to the event';
  end if;
  if p_division_id is null and v_event.mode = 'mixed' and not exists (select 1 from public.spogomi_divisions where event_id = p_event_id) then
    raise exception using errcode = 'check_violation', message = 'The mixed event has no valid divisions';
  end if;
  if p_reference_media_id is not null then
    select * into v_media
    from public.action_media
    where id = p_reference_media_id
      and action_id = v_event.action_id
    for update;
    if not found or v_media.upload_state <> 'ready' or v_media.purpose <> 'route_reference' then
      raise exception using errcode = 'check_violation', message = 'The route reference image is not ready for this event';
    end if;
  end if;

  select * into v_existing from public.spogomi_event_routes
   where event_id = p_event_id and division_id is not distinct from p_division_id
   for update;
  if found then
    insert into public.spogomi_event_route_revisions(
      route_id, event_id, division_id, action_id, route_version, source, file_name,
      point_count, reference_distance_km, inferred_topology, geometry_geojson,
      last_change_reason, reference_media_id, changed_by_clerk_id
    ) values (
      v_existing.id, v_existing.event_id, v_existing.division_id, v_existing.action_id,
      v_existing.route_version, v_existing.source, v_existing.file_name, v_existing.point_count,
      v_existing.reference_distance_km, v_existing.inferred_topology, v_existing.geometry_geojson,
      coalesce(p_change_reason, v_existing.last_change_reason), v_existing.reference_media_id,
      p_actor_clerk_id
    );
    v_version := v_existing.route_version + 1;
    update public.spogomi_event_routes set
      source = p_source, file_name = btrim(p_file_name), point_count = p_point_count,
      reference_distance_km = p_reference_distance_km, inferred_topology = p_inferred_topology,
      geometry_geojson = p_geometry_geojson, route_version = v_version,
      last_change_reason = nullif(btrim(p_change_reason), ''), updated_by_clerk_id = p_actor_clerk_id,
      reference_media_id = p_reference_media_id, updated_at = now()
    where id = v_existing.id
    returning * into v_route;
  else
    v_version := 1;
    insert into public.spogomi_event_routes(
      event_id, action_id, division_id, source, file_name, point_count,
      reference_distance_km, inferred_topology, geometry_geojson, route_version,
      last_change_reason, updated_by_clerk_id, reference_media_id, imported_by_clerk_id
    ) values (
      p_event_id, v_event.action_id, p_division_id, p_source, btrim(p_file_name), p_point_count,
      p_reference_distance_km, p_inferred_topology, p_geometry_geojson, v_version,
      nullif(btrim(p_change_reason), ''), p_actor_clerk_id, p_reference_media_id, p_actor_clerk_id
    ) returning * into v_route;
  end if;

  update public.spogomi_events set composition_revision = composition_revision + 1, updated_at = now() where id = p_event_id;
  return jsonb_build_object(
    'already_processed', false, 'eventId', p_event_id, 'actionId', v_event.action_id,
    'routeId', v_route.id, 'divisionId', v_route.division_id, 'routeVersion', v_route.route_version,
    'compositionRevision', v_event.composition_revision + 1, 'source', v_route.source,
    'fileName', v_route.file_name, 'pointCount', v_route.point_count,
    'referenceDistanceKm', v_route.reference_distance_km, 'inferredTopology', v_route.inferred_topology
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.spogomi_validate_route_snapshot_before_consolidation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_routes jsonb := NEW.projection -> 'sourceSnapshot' -> 'routes';
begin
  if v_routes is null then return NEW; end if;
  if jsonb_typeof(v_routes) <> 'array' then
    raise exception using errcode = 'check_violation', message = 'The planned route source snapshot must be an array';
  end if;
  if jsonb_array_length(v_routes) <> (select count(*) from public.spogomi_event_routes where event_id = NEW.event_id) then
    raise exception using errcode = 'PT409', message = 'The planned route source snapshot is stale';
  end if;
  if exists (
    select 1 from public.spogomi_event_routes route
    where route.event_id = NEW.event_id
      and not exists (
        select 1 from jsonb_array_elements(v_routes) captured(value)
        where captured.value ->> 'id' = route.id::text
          and (captured.value ->> 'updatedAt')::timestamptz is not distinct from route.updated_at
      )
  ) or exists (
    select 1 from jsonb_array_elements(v_routes) captured(value)
    where not exists (
      select 1 from public.spogomi_event_routes route
      where route.event_id = NEW.event_id
        and route.id::text = captured.value ->> 'id'
        and route.updated_at is not distinct from (captured.value ->> 'updatedAt')::timestamptz
    )
  ) then
    raise exception using errcode = 'PT409', message = 'The planned route source snapshot is stale';
  end if;
  return NEW;
end;
$function$;

CREATE OR REPLACE FUNCTION public.transition_action_need_offer(p_need_id uuid, p_offer_id uuid, p_actor_clerk_id text, p_operation text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_locked record;
  v_need public.action_needs%rowtype;
  v_action public.actions%rowtype;
  v_offer public.action_need_offers%rowtype;
  v_target_status text;
  v_notification_id uuid;
begin
  if nullif(btrim(p_actor_clerk_id), '') is null then
    raise exception 'action_need_offer_actor_required' using errcode = '42501';
  end if;
  if p_operation not in ('accept', 'decline', 'withdraw') then
    raise exception 'action_need_offer_operation_invalid' using errcode = '22023';
  end if;

  -- Lock the expected need and its action before resolving the offer. The
  -- second predicate binds the offer identity to that locked need, so a URL
  -- containing another need can never reach a status or notification write.
  select n as need_row, a as action_row
    into v_locked
    from public.action_needs n
    join public.actions a on a.id = n.action_id
   where n.id = p_need_id
   for update of n, a;
  if not found then
    raise exception 'action_need_offer_not_found' using errcode = 'P0002';
  end if;
  v_need := v_locked.need_row;
  v_action := v_locked.action_row;

  select * into v_offer
    from public.action_need_offers
   where id = p_offer_id
     and need_id = v_need.id
   for update;
  if not found then
    raise exception 'action_need_offer_not_found' using errcode = 'P0002';
  end if;

  if p_operation = 'withdraw' then
    if v_offer.offered_by_clerk_id <> btrim(p_actor_clerk_id) then
      raise exception 'action_need_offer_withdraw_forbidden' using errcode = '42501';
    end if;
    if v_offer.status = 'withdrawn' then
      return jsonb_build_object('status', 'withdrawn', 'offer', to_jsonb(v_offer), 'notificationId', null);
    end if;
    if v_offer.status <> 'pending' then
      raise exception 'action_need_offer_transition_conflict' using errcode = 'PT409';
    end if;
    update public.action_need_offers
       set status = 'withdrawn'
     where id = v_offer.id
     returning * into v_offer;
    return jsonb_build_object('status', 'withdrawn', 'offer', to_jsonb(v_offer), 'notificationId', null);
  end if;

  if v_action.created_by_clerk_id <> btrim(p_actor_clerk_id)
     and not exists (
       select 1
       from public.action_organizers ao
       where ao.action_id = v_action.id
         and ao.organizer_clerk_id = btrim(p_actor_clerk_id)
     ) then
    raise exception 'action_need_offer_manager_forbidden' using errcode = '42501';
  end if;

  v_target_status := case when p_operation = 'accept' then 'accepted' else 'declined' end;
  if v_offer.status = v_target_status then
    -- A retry is idempotent. Repair the notification if an older accepted row
    -- predates this boundary, while the unique index prevents duplication.
    if v_target_status = 'accepted' then
      insert into public.app_notifications (user_id, type, title, content, payload)
      values (
        v_offer.offered_by_clerk_id,
        'community',
        'Offre d’aide acceptée',
        'Votre proposition d’aide pour un besoin d’action a été acceptée.',
        jsonb_build_object(
          'kind', 'action_need_offer_accepted',
          'offerId', v_offer.id::text,
          'needId', v_need.id::text,
          'actionId', v_action.id::text
        )
      )
      on conflict (user_id, type, ((payload ->> 'offerId')))
        where type = 'community'
          and (payload ->> 'kind') = 'action_need_offer_accepted'
      do nothing
      returning id into v_notification_id;
      if v_notification_id is null then
        select id into v_notification_id
          from public.app_notifications
         where user_id = v_offer.offered_by_clerk_id
           and type = 'community'
           and payload ->> 'kind' = 'action_need_offer_accepted'
           and payload ->> 'offerId' = v_offer.id::text
         limit 1;
      end if;
    end if;
    return jsonb_build_object('status', v_offer.status, 'offer', to_jsonb(v_offer), 'notificationId', v_notification_id);
  end if;

  if v_offer.status <> 'pending' then
    raise exception 'action_need_offer_transition_conflict' using errcode = 'PT409';
  end if;
  if not public.is_public_open_action_need(v_need.id) then
    raise exception 'action_need_offer_need_not_eligible' using errcode = 'PT409';
  end if;

  update public.action_need_offers
     set status = v_target_status
   where id = v_offer.id
   returning * into v_offer;

  if v_target_status = 'accepted' then
    insert into public.app_notifications (user_id, type, title, content, payload)
    values (
      v_offer.offered_by_clerk_id,
      'community',
      'Offre d’aide acceptée',
      'Votre proposition d’aide pour un besoin d’action a été acceptée.',
      jsonb_build_object(
        'kind', 'action_need_offer_accepted',
        'offerId', v_offer.id::text,
        'needId', v_need.id::text,
        'actionId', v_action.id::text
      )
    )
    on conflict (user_id, type, ((payload ->> 'offerId')))
      where type = 'community'
        and (payload ->> 'kind') = 'action_need_offer_accepted'
    do nothing
    returning id into v_notification_id;
  end if;

  return jsonb_build_object('status', v_offer.status, 'offer', to_jsonb(v_offer), 'notificationId', v_notification_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.transition_spogomi_admission_request(p_request_id uuid, p_event_id uuid, p_target_status text, p_actor_kind text, p_actor_clerk_id text, p_actor_role text, p_matched_participant_id uuid, p_verification_note text, p_resolution_note text, p_decision_message text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_request public.spogomi_team_join_requests%rowtype;
  v_event public.spogomi_events%rowtype;
  v_participant public.spogomi_participants%rowtype;
  v_policy jsonb := '{}'::jsonb;
  v_capacity_info jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' or p_target_status not in ('approved', 'rejected', 'cancelled') or p_actor_kind not in ('requester', 'admin') or length(btrim(coalesce(p_actor_clerk_id, ''))) = 0 then
    raise exception using errcode = '22023', message = 'invalid_spogomi_admission_transition';
  end if;
  select * into v_request from public.spogomi_team_join_requests where id = p_request_id and event_id = p_event_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'spogomi_admission_request_unavailable'; end if;
  if p_target_status = 'cancelled' then
    if p_actor_kind <> 'requester' or btrim(p_actor_clerk_id) <> v_request.requester_clerk_id then raise exception using errcode = '42501', message = 'spogomi_admission_requester_required'; end if;
  elsif p_actor_kind <> 'admin' or p_actor_role not in ('admin', 'max') or btrim(p_actor_clerk_id) = v_request.requester_clerk_id then
    raise exception using errcode = '42501', message = 'spogomi_admission_admin_required';
  end if;
  if v_request.status = p_target_status then return to_jsonb(v_request); end if;
  if not public.spogomi_admission_transition_allowed(v_request.status, p_target_status) then raise exception using errcode = 'PT409', message = 'spogomi_admission_request_already_resolved'; end if;
  if p_target_status = 'approved' and v_request.request_kind = 'team_join' and (p_matched_participant_id is null or length(btrim(coalesce(p_verification_note, ''))) < 10) then raise exception using errcode = '42501', message = 'spogomi_admission_verification_required'; end if;
  if p_target_status = 'approved' and v_request.request_kind = 'registration' and length(btrim(coalesce(p_verification_note, ''))) < 10 then raise exception using errcode = '42501', message = 'spogomi_registration_verification_required'; end if;
  if p_target_status = 'approved' and v_request.request_kind = 'presence_regularization' and length(btrim(coalesce(p_verification_note, ''))) < 10 then raise exception using errcode = '42501', message = 'spogomi_presence_verification_required'; end if;
  if p_target_status = 'approved' and v_request.request_kind = 'team_join' then
    select * into v_participant from public.spogomi_participants where id = p_matched_participant_id and event_id = p_event_id and team_id = v_request.team_id and registration_status = 'registered' and account_link_status <> 'verified' for update;
    if not found then raise exception using errcode = '42501', message = 'spogomi_team_join_participant_mismatch'; end if;
    if exists (select 1 from public.spogomi_participants where event_id = p_event_id and clerk_id = v_request.requester_clerk_id and account_link_status = 'verified' and registration_status = 'registered') then raise exception using errcode = '23505', message = 'spogomi_account_already_linked_for_event'; end if;
    update public.spogomi_participants set account_link_status = 'verified', clerk_id = v_request.requester_clerk_id, identity_link_code_hash = null, identity_link_code_expires_at = null, identity_link_code_revoked_at = now(), updated_at = now() where id = v_participant.id and event_id = p_event_id;
    insert into public.spogomi_identity_link_events(event_id, participant_id, event_type, actor_kind, actor_clerk_id, outcome, reason) values (p_event_id, v_participant.id, 'admin_approved', 'admin', p_actor_clerk_id, 'success', 'team_join_request_verified');
  elsif p_target_status = 'approved' and v_request.request_kind = 'registration' then
    select * into v_event from public.spogomi_events where id = p_event_id for update;
    if v_event.state <> 'registration_open' then raise exception using errcode = '42501', message = 'spogomi_direct_registration_closed'; end if;
    v_policy := public.spogomi_registration_policy_for_division(p_event_id, v_request.division_id);
    if coalesce(v_policy ->> 'directRegistrationOpen', 'false') <> 'true' then raise exception using errcode = '42501', message = 'spogomi_direct_registration_closed'; end if;
    if coalesce(v_policy ->> 'externalTicketingRequired', 'false') = 'true' then raise exception using errcode = '42501', message = 'spogomi_external_ticketing_required'; end if;
    if v_event.mode = 'world_cup' or exists (select 1 from public.spogomi_divisions where id = v_request.division_id and division_type = 'world_cup') then
      if coalesce(v_policy ->> 'worldCupDirectRegistrationAllowed', 'false') <> 'true' then raise exception using errcode = '42501', message = 'spogomi_world_cup_official_path_required'; end if;
    end if;
    v_capacity_info := public.spogomi_registration_capacity_for_division(p_event_id, v_request.division_id);
    if (v_capacity_info ->> 'capacity') is not null and (v_capacity_info ->> 'registeredCount')::integer >= (v_capacity_info ->> 'capacity')::integer then raise exception using errcode = '42501', message = 'spogomi_registration_capacity_reached'; end if;
    if exists (select 1 from public.spogomi_participants where event_id = p_event_id and clerk_id = v_request.requester_clerk_id and account_link_status = 'verified' and registration_status = 'registered') then raise exception using errcode = '23505', message = 'spogomi_account_already_linked_for_event'; end if;
    select * into v_participant from public.spogomi_participants where event_id = p_event_id and division_id = v_request.division_id and clerk_id = v_request.requester_clerk_id and account_link_status = 'verified' and registration_status = 'withdrawn' and source_system = 'direct_registration' order by updated_at desc limit 1 for update;
    if found then
      update public.spogomi_participants set registration_status = 'registered', attendance_status = 'unknown', updated_at = now() where id = v_participant.id and event_id = p_event_id;
      insert into public.spogomi_participant_lifecycle_events(event_id, participant_id, from_status, to_status, actor_kind, actor_clerk_id, reason) values (p_event_id, v_participant.id, 'withdrawn', 'registered', 'admin', p_actor_clerk_id, 'direct_registration_reopened');
    else
      insert into public.spogomi_participants(event_id, division_id, source_system, identity_status, registration_status, attendance_status, account_link_status, clerk_id) values (p_event_id, v_request.division_id, 'direct_registration', 'identified', 'registered', 'unknown', 'verified', v_request.requester_clerk_id) returning * into v_participant;
    end if;
    p_matched_participant_id := v_participant.id;
  end if;
  update public.spogomi_team_join_requests set status = p_target_status, matched_participant_id = case when p_target_status = 'approved' and v_request.request_kind in ('team_join', 'registration') then p_matched_participant_id else null end, verification_note = case when p_target_status = 'approved' then nullif(btrim(p_verification_note), '') else null end, resolution_note = nullif(btrim(coalesce(p_resolution_note, '')), ''), decision_message = nullif(btrim(coalesce(p_decision_message, '')), ''), decided_by_clerk_id = btrim(p_actor_clerk_id), decided_at = now(), updated_at = now() where id = p_request_id and event_id = p_event_id returning * into v_request;
  insert into public.spogomi_team_join_request_events(request_id, event_id, status, actor_kind, actor_clerk_id, details) values (v_request.id, v_request.event_id, v_request.status, p_actor_kind, btrim(p_actor_clerk_id), jsonb_build_object('request_kind', v_request.request_kind, 'division_id', v_request.division_id, 'matched_participant_id', v_request.matched_participant_id, 'has_verification_note', v_request.verification_note is not null));
  return to_jsonb(v_request);
end;
$function$;

CREATE OR REPLACE FUNCTION public.transition_spogomi_identity_assistance_request(p_request_id uuid, p_event_id uuid, p_target_status text, p_actor_kind text, p_actor_clerk_id text, p_matched_participant_id uuid, p_verification_note text, p_resolution_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_request public.spogomi_identity_assistance_requests%rowtype;
begin
  -- PURPOSE: record a manual organizer decision or requester cancellation.
  -- CALLER: server route after explicit event-scoped AuthZ; no identity is linked here.
  -- AUTHORIZATION_BOUNDARY: service_role only; organizer/requester ownership is checked by the route.
  -- IDEMPOTENCY: a repeated target status returns the current request without a second history row.
  -- ATOMICITY: request transition and history row commit together.
  -- FAILURE_BEHAVIOR: stale, cross-event, invalid or incomplete decisions abort atomically.
  -- SEARCH_PATH: explicitly pg_catalog, public; persistent objects are qualified.
  -- GRANTS: service_role only.
  if p_target_status not in ('treated', 'rejected', 'cancelled')
     or p_actor_kind not in ('requester', 'organizer')
     or length(btrim(coalesce(p_actor_clerk_id, ''))) = 0 then
    raise exception using errcode = '22023', message = 'invalid_spogomi_identity_assistance_transition';
  end if;

  select * into v_request
    from public.spogomi_identity_assistance_requests request
   where request.id = p_request_id and request.event_id = p_event_id
   for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'spogomi_identity_assistance_unavailable';
  end if;
  if v_request.status = p_target_status then
    return to_jsonb(v_request);
  end if;
  if v_request.status <> 'pending' then
    raise exception using errcode = 'PT409', message = 'spogomi_identity_assistance_already_resolved';
  end if;
  if p_target_status = 'treated' then
    if p_actor_kind <> 'organizer'
       or p_matched_participant_id is null
       or length(btrim(coalesce(p_verification_note, ''))) < 10
       or not exists (
         select 1 from public.spogomi_participants participant
          where participant.id = p_matched_participant_id
            and participant.event_id = p_event_id
            and participant.registration_status = 'registered'
            and participant.account_link_status <> 'verified'
       ) then
      raise exception using errcode = '42501', message = 'independent_spogomi_identity_verification_required';
    end if;
  elsif p_target_status = 'rejected' and p_actor_kind <> 'organizer' then
    raise exception using errcode = '42501', message = 'spogomi_identity_assistance_organizer_required';
  elsif p_target_status = 'cancelled' and p_actor_kind <> 'requester' then
    raise exception using errcode = '42501', message = 'spogomi_identity_assistance_requester_required';
  end if;

  update public.spogomi_identity_assistance_requests
     set status = p_target_status,
         matched_participant_id = case when p_target_status = 'treated' then p_matched_participant_id else null end,
         verification_note = case when p_target_status = 'treated' then btrim(p_verification_note) else null end,
         resolution_note = nullif(btrim(coalesce(p_resolution_note, '')), ''),
         handled_by_clerk_id = btrim(p_actor_clerk_id),
         handled_at = now(),
         updated_at = now()
   where id = p_request_id
   returning * into v_request;

  insert into public.spogomi_identity_assistance_request_events (
    request_id, event_id, status, actor_kind, actor_clerk_id, details
  ) values (
    v_request.id, v_request.event_id, v_request.status, p_actor_kind, btrim(p_actor_clerk_id),
    jsonb_build_object('matched_participant_id', v_request.matched_participant_id, 'has_verification_note', v_request.verification_note is not null)
  );

  return to_jsonb(v_request);
end;
$function$;

CREATE OR REPLACE FUNCTION public.transition_spogomi_volunteer_help_proposal(p_proposal_id uuid, p_event_id uuid, p_target_status text, p_actor_clerk_id text, p_decision_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_proposal public.spogomi_volunteer_help_proposals%rowtype;
  v_event public.spogomi_events%rowtype;
  v_actor text := btrim(coalesce(p_actor_clerk_id, ''));
  v_is_organizer boolean;
  v_is_requester boolean;
begin
  if auth.role() <> 'service_role' then
    raise exception using errcode = '42501', message = 'spogomi_volunteer_help_service_only';
  end if;
  if p_target_status not in ('accepted', 'rejected', 'withdrawn') or length(v_actor) = 0 then
    raise exception using errcode = '22023', message = 'invalid_spogomi_volunteer_help_transition';
  end if;

  select * into v_proposal
  from public.spogomi_volunteer_help_proposals proposal
  where proposal.id = p_proposal_id and proposal.event_id = p_event_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'spogomi_volunteer_help_unavailable';
  end if;

  select event.* into v_event from public.spogomi_events event where event.id = p_event_id;
  v_is_requester := v_actor = v_proposal.requester_clerk_id;
  select v_event.created_by_clerk_id = v_actor or exists (
    select 1 from public.action_organizers organizer
    where organizer.action_id = v_event.action_id
      and organizer.organizer_clerk_id = v_actor
  ) into v_is_organizer;

  if p_target_status = 'withdrawn' and not coalesce(v_is_requester, false) then
    raise exception using errcode = '42501', message = 'spogomi_volunteer_help_requester_required';
  end if;
  if p_target_status <> 'withdrawn' and not coalesce(v_is_organizer, false) then
    raise exception using errcode = '42501', message = 'spogomi_volunteer_help_organizer_required';
  end if;

  if v_proposal.status = p_target_status then
    if p_target_status = 'withdrawn' then
      return jsonb_build_object(
        'id', v_proposal.id,
        'event_id', v_proposal.event_id,
        'status', v_proposal.status,
        'decision_note', v_proposal.decision_note,
        'decided_at', v_proposal.decided_at,
        'created_at', v_proposal.created_at
      );
    end if;
    return to_jsonb(v_proposal);
  end if;
  if v_proposal.status <> 'pending' then
    raise exception using errcode = 'PT409', message = 'spogomi_volunteer_help_already_resolved';
  end if;

  update public.spogomi_volunteer_help_proposals
  set status = p_target_status,
      decision_note = nullif(btrim(coalesce(p_decision_note, '')), ''),
      decided_by_clerk_id = v_actor,
      decided_at = now(),
      retention_until = now() + interval '24 months',
      updated_at = now()
  where id = v_proposal.id
  returning * into v_proposal;

  insert into public.spogomi_volunteer_help_proposal_events (proposal_id, event_id, status, actor_clerk_id, details)
  values (v_proposal.id, v_proposal.event_id, v_proposal.status, v_actor, jsonb_build_object('has_decision_note', v_proposal.decision_note is not null));

  if p_target_status = 'withdrawn' then
    return jsonb_build_object(
      'id', v_proposal.id,
      'event_id', v_proposal.event_id,
      'status', v_proposal.status,
      'decision_note', v_proposal.decision_note,
      'decided_at', v_proposal.decided_at,
      'created_at', v_proposal.created_at
    );
  end if;
  return to_jsonb(v_proposal);
end;
$function$;

commit;
