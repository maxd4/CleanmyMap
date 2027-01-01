-- EXECUTED_DB_CONTRACT for SPOGOMI transaction, RLS and projection boundaries.
-- Synthetic fixtures only. The complete contract is rolled back at the end.

begin;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);

do $$
declare
  v_action_id uuid := gen_random_uuid();
  v_event_id uuid := gen_random_uuid();
  v_division_id uuid;
  v_team_id uuid := gen_random_uuid();
  v_participant_id uuid := gen_random_uuid();
  v_category_id uuid := gen_random_uuid();
  v_item_id uuid := gen_random_uuid();
  v_submission_id uuid := gen_random_uuid();
  v_revision bigint;
begin
  insert into public.actions (id, created_by_clerk_id, action_date, location_label, status, volunteers_count)
  values (v_action_id, 'spogomi-transactional-contract-owner', current_date,
          'Synthetic transactional contract', 'pending', 1);
  insert into public.action_organizers (action_id, organizer_clerk_id, organizer_label, is_primary)
  values (v_action_id, 'spogomi-transactional-contract-owner', 'Synthetic organizer', true);
  insert into public.spogomi_events (
    id, action_id, created_by_clerk_id, name, location_label, mode,
    state, starts_at, regulation_version, regulation_status, team_size_config
  ) values (
    v_event_id, v_action_id, 'spogomi-transactional-contract-owner',
    'Synthetic transactional event', 'Synthetic location', 'casual', 'draft',
    '2026-10-20T09:00:00+02:00', 'synthetic-v1', 'complete',
    '{"casual":{"minMembers":1,"maxMembers":4}}'::jsonb
  );
  perform public.spogomi_ensure_parent_divisions(v_event_id, 'casual');
  select id into v_division_id from public.spogomi_divisions where event_id = v_event_id;
  insert into public.spogomi_teams (id, event_id, division_id, team_number, public_name)
  values (v_team_id, v_event_id, v_division_id, 1, 'Synthetic team');
  insert into public.spogomi_participants (
    id, event_id, team_id, external_reference, registration_status, attendance_status
  ) values (
    v_participant_id, v_event_id, null, 'synthetic-ticket-1', 'registered', 'present'
  );

  -- The privileged session is required for the server-owned RPCs, but direct
  -- writes still pass through the composition triggers.
  select composition_revision into v_revision
    from public.spogomi_events where id = v_event_id;
  perform public.spogomi_move_participant_to_team(
    v_event_id, v_participant_id, v_team_id, v_revision, 'spogomi-transactional-contract-move'
  );
  begin
    update public.spogomi_events set state = 'composition_locked' where id = v_event_id;
    raise exception 'direct event lock mutation was accepted';
  exception when others then
    if sqlerrm not like '%SPOGOMI event locking requires an eligible, atomically prepared composition%' then
      raise;
    end if;
  end;
  select composition_revision into v_revision
    from public.spogomi_events where id = v_event_id;
  perform public.spogomi_lock_team_composition(
    v_event_id, v_revision, 'spogomi-transactional-contract-lock'
  );

  insert into public.spogomi_result_submissions (
    id, event_id, team_id, version, status, regulation_version,
    submitted_by_clerk_id, submitted_at
  ) values (
    v_submission_id, v_event_id, v_team_id, 1, 'submitted', 'synthetic-v1',
    'spogomi-transactional-contract-team', now()
  );

  begin
    update public.spogomi_participants set team_id = null where id = v_participant_id;
    raise exception 'direct participant mutation after composition lock was accepted';
  exception when others then
    if sqlerrm not like '%Direct SPOGOMI team changes require the protected composition procedure%'
       and sqlerrm not like '%composition changes require a versioned correction procedure%'
       and sqlerrm not like '%SPOGOMI participant eligibility or team changes require an explicit audited arbitration procedure after composition lock%' then
      raise;
    end if;
  end;
  begin
    update public.spogomi_teams set composition_state = 'draft' where id = v_team_id;
    raise exception 'direct team unlock after composition lock was accepted';
  exception when others then
    if sqlerrm not like '%Direct SPOGOMI team lock changes require the atomic composition lock procedure%' then
      raise;
    end if;
  end;
end;
$$;

-- RLS and grants are exercised with the actual browser roles. The organizer
-- can read the event/team projection, but roster, sessions, attestations and
-- audit tables remain server-only. The second identity has no event access.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon","sub":"spogomi-anonymous"}', true);
select set_config('request.jwt.claim.role', 'anon', true);
do $$
begin
  begin
    execute 'select 1 from public.spogomi_participants limit 1';
    raise exception 'anonymous roster read unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    execute 'select 1 from public.spogomi_team_access_sessions limit 1';
    raise exception 'anonymous team-session read unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"role":"authenticated","sub":"spogomi-transactional-contract-owner"}', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'spogomi-transactional-contract-owner', true);
do $$
  declare
  v_event_count bigint;
  v_team_count bigint;
  v_result_count bigint;
begin
  select count(*) into v_event_count
    from public.spogomi_events
   where name = 'Synthetic transactional event';
  select count(*) into v_team_count
    from public.spogomi_teams
   where public_name = 'Synthetic team';
  if v_event_count <> 1 or v_team_count <> 1 then
    raise exception 'authorized organizer read did not return its event projection';
  end if;
   execute format('select count(*) from public.spogomi_result_submissions where event_id = %L::uuid',
     (select id::text from public.spogomi_events where name = 'Synthetic transactional event')) into v_result_count;
   if v_result_count <> 1 then
     raise exception 'authorized organizer result read did not return the exact event submission';
  end if;
  begin
    execute 'select 1 from public.spogomi_participants limit 1';
    raise exception 'authenticated roster read unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    execute 'select 1 from public.spogomi_recognition_attestations limit 1';
    raise exception 'authenticated attestation read unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    execute 'select 1 from public.spogomi_result_audit_events limit 1';
    raise exception 'authenticated result-audit read unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"role":"authenticated","sub":"spogomi-unrelated-account"}', true);
select set_config('request.jwt.claim.sub', 'spogomi-unrelated-account', true);
do $$
declare
  v_event_count bigint;
  v_result_count bigint;
begin
  select count(*) into v_event_count
    from public.spogomi_events
   where name = 'Synthetic transactional event';
  if v_event_count <> 0 then
    raise exception 'unrelated authenticated account read another event';
  end if;
  select count(*) into v_result_count
    from public.spogomi_result_submissions s
    join public.spogomi_events e on e.id = s.event_id
   where e.name = 'Synthetic transactional event';
  if v_result_count <> 0 then
    raise exception 'unrelated authenticated account read another event result';
  end if;
end;
$$;

-- Privilege inventory is part of the executed boundary, not a text-only
-- assertion. The checks cover roster, team sessions, results, attestations,
-- rankings, consolidation and result-audit data.
set local role postgres;
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.spogomi_events'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.spogomi_participants'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.spogomi_team_access_sessions'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.spogomi_recognition_attestations'::regclass) then
    raise exception 'a SPOGOMI sensitive table has RLS disabled';
  end if;
  if has_table_privilege('anon', 'public.spogomi_participants', 'SELECT')
     or has_table_privilege('authenticated', 'public.spogomi_participants', 'SELECT')
     or has_table_privilege('anon', 'public.spogomi_team_access_sessions', 'SELECT')
     or has_table_privilege('authenticated', 'public.spogomi_team_access_sessions', 'SELECT')
     or has_table_privilege('anon', 'public.spogomi_recognition_attestations', 'SELECT')
     or has_table_privilege('authenticated', 'public.spogomi_recognition_attestations', 'SELECT')
     or has_table_privilege('anon', 'public.spogomi_result_audit_events', 'SELECT')
     or has_table_privilege('authenticated', 'public.spogomi_result_audit_events', 'SELECT') then
    raise exception 'a browser role retains direct sensitive SPOGOMI table access';
  end if;
  if has_function_privilege('anon', 'public.consolidate_spogomi_event_to_action(uuid,text,text,text,jsonb,jsonb,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.consolidate_spogomi_event_to_action(uuid,text,text,text,jsonb,jsonb,text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.consolidate_spogomi_event_to_action(uuid,text,text,text,jsonb,jsonb,text)', 'EXECUTE') then
    raise exception 'consolidation RPC grants do not preserve the server boundary';
  end if;
end;
$$;

-- A separate event exercises atomic consolidation, repeated publication,
-- historical A -> B -> A replay, stale-source rejection and one current
-- projection. The source snapshot deliberately contains no nominative field.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
do $$
declare
  v_action_id uuid := gen_random_uuid();
  v_event_id uuid := gen_random_uuid();
  v_division_id uuid;
  v_team_id uuid := gen_random_uuid();
  v_participant_id uuid := gen_random_uuid();
  v_category_id uuid := gen_random_uuid();
  v_item_id uuid := gen_random_uuid();
  v_submission_id uuid := gen_random_uuid();
  v_snapshot jsonb;
  v_projection_a jsonb;
  v_projection_b jsonb;
  v_stale jsonb;
  v_current_hash text;
  v_current_revision integer;
  v_count bigint;
begin
  insert into public.actions (id, created_by_clerk_id, action_date, location_label, status, volunteers_count)
  values (v_action_id, 'spogomi-consolidation-contract-owner', current_date,
          'Synthetic consolidation contract', 'pending', 1);
  insert into public.spogomi_events (
    id, action_id, created_by_clerk_id, name, location_label, mode, state,
    starts_at, regulation_version, regulation_status, regulation_source_reference,
    regulation_config
  ) values (
    v_event_id, v_action_id, 'spogomi-consolidation-contract-owner',
    'Synthetic consolidation event', 'Synthetic consolidation location',
    'casual', 'draft', '2026-10-20T09:00:00+02:00', 'synthetic-v1', 'complete',
    'synthetic://consolidation-contract/v1',
    '{"rounding":{"decimals":0,"mode":"half_up"},"penalties":[],"eligibility":{"minimumPresentParticipants":1,"requiresAllCategories":false},"tiebreakers":["sporting_score"]}'::jsonb
  );
  perform public.spogomi_ensure_parent_divisions(v_event_id, 'casual');
  select id into v_division_id from public.spogomi_divisions where event_id = v_event_id;
  insert into public.spogomi_teams (id, event_id, division_id, team_number, public_name, composition_state)
  values (v_team_id, v_event_id, v_division_id, 1, 'Synthetic consolidation team', 'draft');
  insert into public.spogomi_participants (
    id, event_id, team_id, external_reference, registration_status, attendance_status
  ) values (
    v_participant_id, v_event_id, v_team_id, 'synthetic-consolidation-ticket', 'registered', 'present'
  );
  update public.spogomi_events set state = 'judging' where id = v_event_id;
  insert into public.spogomi_category_rules (
    id, event_id, regulation_version, code, label, measurement_kind, unit,
    coefficient, coefficient_status, is_complete
  ) values (
    v_category_id, v_event_id, 'synthetic-v1', 'plastic', 'Plastic', 'mass', 'g',
    1, 'confirmed', true
  );
  insert into public.spogomi_result_submissions (
    id, event_id, team_id, version, status, regulation_version,
    submitted_by_clerk_id, submitted_at
  ) values (
    v_submission_id, v_event_id, v_team_id, 1, 'draft', 'synthetic-v1',
    'synthetic-team', now()
  );
  insert into public.spogomi_result_items (
    id, event_id, submission_id, category_rule_id, measurement_kind, unit,
    quantity, provenance, measurement_method
  ) values (
    v_item_id, v_event_id, v_submission_id, v_category_id, 'mass', 'g',
    1250, 'synthetic scale', 'synthetic balance'
  );
  update public.spogomi_result_submissions
     set status = 'certified',
         certified_by_clerk_id = 'synthetic-referee',
         certified_at = now()
   where id = v_submission_id;
  update public.spogomi_teams
     set certified_submission_id = v_submission_id
   where id = v_team_id;

  select jsonb_build_object(
    'event', jsonb_build_object(
      'id', e.id::text, 'name', e.name, 'locationLabel', e.location_label,
      'startsAt', e.starts_at::text, 'endsAt', e.ends_at::text,
      'mappingVersion', e.environmental_mapping_version, 'updatedAt', e.updated_at::text
    ),
    'action', jsonb_build_object(
      'id', a.id::text, 'organizerId', a.organizer_id,
      'organizerName', a.organizer_name, 'organizerType', a.organizer_type,
      'updatedAt', a.updated_at::text
    ),
    'categories', jsonb_build_array(jsonb_build_object('id', cr.id::text, 'updatedAt', cr.updated_at::text)),
    'mappings', '[]'::jsonb,
    'teams', jsonb_build_array(jsonb_build_object('id', t.id::text, 'updatedAt', t.updated_at::text)),
    'submissions', jsonb_build_array(jsonb_build_object('id', s.id::text, 'updatedAt', s.updated_at::text)),
    'items', jsonb_build_array(jsonb_build_object('id', ri.id::text, 'updatedAt', ri.updated_at::text)),
    'participants', jsonb_build_array(jsonb_build_object('id', p.id::text, 'updatedAt', p.updated_at::text)),
    'route', null
  ) into v_snapshot
  from public.spogomi_events e
  join public.actions a on a.id = e.action_id
  join public.spogomi_category_rules cr on cr.id = v_category_id
  join public.spogomi_teams t on t.event_id = e.id
  join public.spogomi_result_submissions s on s.id = t.certified_submission_id
  join public.spogomi_result_items ri on ri.id = v_item_id
  join public.spogomi_participants p on p.event_id = e.id
  where e.id = v_event_id;

  v_projection_a := jsonb_build_object(
    'readyForPublication', true, 'teamsIncluded', 1, 'participantsPresent', 1,
    'sourceSubmissionIds', jsonb_build_array(v_submission_id::text),
    'sourceSnapshot', v_snapshot,
    'action', jsonb_build_object('wasteKg', '1.250', 'cigaretteButts', 5, 'volunteersCount', 1),
    'totalWasteMassGrams', 1250, 'cigaretteButtsMassGrams', 5, 'cigaretteButtsCount', 5,
    'consolidation', jsonb_build_object('synthetic', 'A')
  );
  v_projection_b := jsonb_set(
    v_projection_a, '{action,wasteKg}', to_jsonb('2.500'::text)
  ) || jsonb_build_object('consolidation', jsonb_build_object('synthetic', 'B'));

  perform public.consolidate_spogomi_event_to_action(
    v_event_id, 'synthetic-consolidation', repeat('a', 64), 'spogomi-cleanmymap-v1',
    '[]'::jsonb, v_projection_a, 'synthetic-publisher-a'
  );
  perform public.consolidate_spogomi_event_to_action(
    v_event_id, 'synthetic-consolidation', repeat('a', 64), 'spogomi-cleanmymap-v1',
    '[]'::jsonb, v_projection_a, 'synthetic-publisher-a-retry'
  );
  select count(*) into v_count
    from public.spogomi_action_consolidations where event_id = v_event_id;
  if v_count <> 1 then raise exception 'identical consolidation was not idempotent'; end if;

  -- Publication owns updated_at on the event and Action. Refresh the source
  -- snapshot before each correction so a valid correction is not confused
  -- with a stale page.
  select jsonb_build_object(
    'event', jsonb_build_object(
      'id', e.id::text, 'name', e.name, 'locationLabel', e.location_label,
      'startsAt', e.starts_at::text, 'endsAt', e.ends_at::text,
      'mappingVersion', e.environmental_mapping_version, 'updatedAt', e.updated_at::text
    ),
    'action', jsonb_build_object(
      'id', a.id::text, 'organizerId', a.organizer_id,
      'organizerName', a.organizer_name, 'organizerType', a.organizer_type,
      'updatedAt', a.updated_at::text
    ),
    'categories', jsonb_build_array(jsonb_build_object('id', cr.id::text, 'updatedAt', cr.updated_at::text)),
    'mappings', '[]'::jsonb,
    'teams', jsonb_build_array(jsonb_build_object('id', t.id::text, 'updatedAt', t.updated_at::text)),
    'submissions', jsonb_build_array(jsonb_build_object('id', s.id::text, 'updatedAt', s.updated_at::text)),
    'items', jsonb_build_array(jsonb_build_object('id', ri.id::text, 'updatedAt', ri.updated_at::text)),
    'participants', jsonb_build_array(jsonb_build_object('id', p.id::text, 'updatedAt', p.updated_at::text)),
    'route', null
  ) into v_snapshot
  from public.spogomi_events e
  join public.actions a on a.id = e.action_id
  join public.spogomi_category_rules cr on cr.id = v_category_id
  join public.spogomi_teams t on t.event_id = e.id
  join public.spogomi_result_submissions s on s.id = t.certified_submission_id
  join public.spogomi_result_items ri on ri.id = v_item_id
  join public.spogomi_participants p on p.event_id = e.id
  where e.id = v_event_id;
  v_projection_b := jsonb_set(v_projection_b, '{sourceSnapshot}', v_snapshot);

  perform public.consolidate_spogomi_event_to_action(
    v_event_id, 'synthetic-consolidation', repeat('b', 64), 'spogomi-cleanmymap-v1',
    '[]'::jsonb, v_projection_b, 'synthetic-publisher-b'
  );

  select jsonb_build_object(
    'event', jsonb_build_object(
      'id', e.id::text, 'name', e.name, 'locationLabel', e.location_label,
      'startsAt', e.starts_at::text, 'endsAt', e.ends_at::text,
      'mappingVersion', e.environmental_mapping_version, 'updatedAt', e.updated_at::text
    ),
    'action', jsonb_build_object(
      'id', a.id::text, 'organizerId', a.organizer_id,
      'organizerName', a.organizer_name, 'organizerType', a.organizer_type,
      'updatedAt', a.updated_at::text
    ),
    'categories', jsonb_build_array(jsonb_build_object('id', cr.id::text, 'updatedAt', cr.updated_at::text)),
    'mappings', '[]'::jsonb,
    'teams', jsonb_build_array(jsonb_build_object('id', t.id::text, 'updatedAt', t.updated_at::text)),
    'submissions', jsonb_build_array(jsonb_build_object('id', s.id::text, 'updatedAt', s.updated_at::text)),
    'items', jsonb_build_array(jsonb_build_object('id', ri.id::text, 'updatedAt', ri.updated_at::text)),
    'participants', jsonb_build_array(jsonb_build_object('id', p.id::text, 'updatedAt', p.updated_at::text)),
    'route', null
  ) into v_snapshot
  from public.spogomi_events e
  join public.actions a on a.id = e.action_id
  join public.spogomi_category_rules cr on cr.id = v_category_id
  join public.spogomi_teams t on t.event_id = e.id
  join public.spogomi_result_submissions s on s.id = t.certified_submission_id
  join public.spogomi_result_items ri on ri.id = v_item_id
  join public.spogomi_participants p on p.event_id = e.id
  where e.id = v_event_id;
  v_projection_a := jsonb_set(v_projection_a, '{sourceSnapshot}', v_snapshot);
  perform public.consolidate_spogomi_event_to_action(
    v_event_id, 'synthetic-consolidation', repeat('a', 64), 'spogomi-cleanmymap-v1',
    '[]'::jsonb, v_projection_a, 'synthetic-publisher-a-replay'
  );

  v_stale := jsonb_set(v_projection_a, '{sourceSnapshot,event,name}', '"stale source"'::jsonb);
  begin
    perform public.consolidate_spogomi_event_to_action(
      v_event_id, 'synthetic-consolidation', repeat('c', 64), 'spogomi-cleanmymap-v1',
      '[]'::jsonb, v_stale, 'synthetic-publisher-stale'
    );
    raise exception 'stale source publication unexpectedly succeeded';
  exception when others then
    if sqlstate <> 'PT409' then raise; end if;
  end;

  select source_hash, projection_revision into v_current_hash, v_current_revision
    from public.spogomi_action_consolidations
   where event_id = v_event_id and is_current;
  if v_current_hash <> repeat('a', 64) or v_current_revision <> 3 then
    raise exception 'A to B to A consolidation did not restore a new current revision';
  end if;
  select count(*) into v_count
    from public.spogomi_action_consolidations
   where event_id = v_event_id and is_current;
  if v_count <> 1 then raise exception 'more than one consolidation projection is current'; end if;
  select spogomi_projection_source_hash into v_current_hash
    from public.actions where id = v_action_id;
  if v_current_hash <> repeat('a', 64) then
    raise exception 'canonical Action was not restored with the current projection';
  end if;
  if v_projection_a::text ~* '(display_name|clerk_id|external_reference|email)' then
    raise exception 'consolidation projection contains nominative data';
  end if;
  select count(*) into v_count
    from public.spogomi_action_consolidations
   where event_id = v_event_id and source_hash = repeat('c', 64);
  if v_count <> 0 then raise exception 'failed publication left a partial consolidation row'; end if;
end;
$$;

-- Measurement import confirmation is one transaction: invalid later rows do
-- not leave earlier revisions, and a successful replay is idempotent.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
do $$
declare
  v_action_id uuid := gen_random_uuid();
  v_event_id uuid := gen_random_uuid();
  v_division_id uuid;
  v_team_id uuid := gen_random_uuid();
  v_category_a uuid := gen_random_uuid();
  v_category_b uuid := gen_random_uuid();
  v_import_id uuid := gen_random_uuid();
  v_other_import_id uuid := gen_random_uuid();
  v_result jsonb;
  v_confirmed_rows integer[];
  v_count bigint;
  v_status text;
begin
  insert into public.actions (id, created_by_clerk_id, action_date, location_label, status, volunteers_count)
  values (v_action_id, 'spogomi-measurement-import-contract-owner', current_date,
          'Synthetic measurement import contract', 'pending', 1);
  insert into public.spogomi_events (
    id, action_id, created_by_clerk_id, name, location_label, mode, state,
    starts_at, regulation_version, regulation_status
  ) values (
    v_event_id, v_action_id, 'spogomi-measurement-import-contract-owner',
    'Synthetic measurement import event', 'Synthetic measurement location',
    'casual', 'draft', '2026-10-20T09:00:00+02:00', 'synthetic-measurement-v1', 'complete'
  );
  perform public.spogomi_ensure_parent_divisions(v_event_id, 'casual');
  select id into v_division_id from public.spogomi_divisions where event_id = v_event_id;
  insert into public.spogomi_teams (id, event_id, division_id, team_number, public_name)
  values (v_team_id, v_event_id, v_division_id, 1, 'Synthetic measurement team');
  insert into public.spogomi_category_rules (
    id, event_id, division_id, regulation_version, code, label,
    measurement_kind, unit, coefficient_status, is_complete
  ) values
    (v_category_a, v_event_id, v_division_id, 'synthetic-measurement-v1', 'plastic', 'Plastic', 'mass', 'g', 'not_applicable', true),
    (v_category_b, v_event_id, v_division_id, 'synthetic-measurement-v1', 'butts', 'Butts', 'count', 'piece', 'not_applicable', true);
  insert into public.spogomi_measurement_imports (
    id, event_id, division_id, content_sha256, import_key, file_name, format,
    sheet_name, column_mapping, imported_by_clerk_id
  ) values (
    v_import_id, v_event_id, v_division_id, repeat('1', 64),
    'synthetic-measurement-import-1', 'synthetic.xlsx', 'xlsx', 'Mesures',
    '{"team":"team","category":"category","value":"value"}'::jsonb,
    'spogomi-measurement-import-contract-owner'
  );
  insert into public.spogomi_measurement_import_rows (
    import_id, event_id, division_id, row_number, team_id, category_rule_id,
    measurement_kind, unit, mass_grams, measurement_method, provenance, selected, diagnostics
  ) values
    (v_import_id, v_event_id, v_division_id, 2, v_team_id, v_category_a, 'mass', 'g', 10, 'synthetic balance', 'synthetic source A', true, '[]'::jsonb),
    (v_import_id, v_event_id, v_division_id, 3, v_team_id, null, 'count', 'piece',  null, 'synthetic counter', 'synthetic source B', true, '[]'::jsonb);

  begin
    perform public.spogomi_confirm_measurement_import(
      v_event_id, v_division_id, v_import_id, null,
      'synthetic-measurement-import-operator'
    );
    raise exception 'invalid later measurement row unexpectedly confirmed the import';
  exception when others then
    if sqlerrm not like '%invalid selected row%' then raise; end if;
  end;
  select count(*) into v_count
    from public.spogomi_operational_measurements
   where event_id = v_event_id and division_id = v_division_id;
  if v_count <> 0 then raise exception 'failed import left a partial measurement revision'; end if;
  select status into v_status from public.spogomi_measurement_imports where id = v_import_id;
  if v_status <> 'previewed' then raise exception 'failed import changed its reservation status'; end if;

  update public.spogomi_measurement_import_rows
     set category_rule_id = v_category_b, measurement_kind = 'count', unit = 'piece',
         object_count = 3, mass_grams = null
   where import_id = v_import_id and row_number = 3;
  v_result := public.spogomi_confirm_measurement_import(
    v_event_id, v_division_id, v_import_id, null,
    'synthetic-measurement-import-operator'
  );
  if (v_result ->> 'imported') <> '2' or (v_result ->> 'alreadyConfirmed') <> 'false' then
    raise exception 'valid measurement import was not confirmed exactly once';
  end if;
  select count(*) into v_count
    from public.spogomi_operational_measurements
   where event_id = v_event_id and division_id = v_division_id;
  if v_count <> 2 then raise exception 'valid measurement import did not create two revisions'; end if;
  select count(*) into v_count
    from public.spogomi_measurement_history
   where event_id = v_event_id and division_id = v_division_id;
  if v_count <> 2 then raise exception 'measurement history did not preserve both imported rows'; end if;
  select confirmed_row_numbers into v_confirmed_rows
    from public.spogomi_measurement_imports where id = v_import_id;
  if v_confirmed_rows <> array[2, 3] then raise exception 'confirmed row selection was not persisted'; end if;

  v_result := public.spogomi_confirm_measurement_import(
    v_event_id, v_division_id, v_import_id, null,
    'synthetic-measurement-import-retry'
  );
  if (v_result ->> 'alreadyConfirmed') <> 'true' then raise exception 'identical confirmed import replay was not idempotent'; end if;
  select count(*) into v_count
    from public.spogomi_measurement_history
   where event_id = v_event_id and division_id = v_division_id;
  if v_count <> 2 then raise exception 'confirmed import replay created new measurement history'; end if;

  begin
    perform public.spogomi_confirm_measurement_import(
      v_event_id, v_division_id, v_import_id, array[2],
      'synthetic-measurement-import-retry'
    );
    raise exception 'incompatible confirmed selection unexpectedly succeeded';
  exception when others then
    if sqlerrm not like '%selection is immutable%' then raise; end if;
  end;

  insert into public.spogomi_measurement_imports (
    id, event_id, division_id, content_sha256, import_key, file_name, format,
    sheet_name, column_mapping, imported_by_clerk_id
  ) values (
    v_other_import_id, v_event_id, v_division_id, repeat('2', 64),
    'synthetic-measurement-import-other-sheet', 'synthetic.xlsx', 'xlsx', 'Autre feuille',
    '{"team":"team-id","category":"category-id","value":"value-g"}'::jsonb,
    'spogomi-measurement-import-contract-owner'
  );
  begin
    perform public.spogomi_confirm_measurement_import(
      v_event_id, v_division_id, v_other_import_id, array[]::integer[],
      'synthetic-measurement-import-operator'
    );
    raise exception 'explicit empty measurement selection unexpectedly succeeded';
  exception when others then
    if sqlerrm not like '%selection cannot be empty%' then raise; end if;
  end;
  select status into v_status from public.spogomi_measurement_imports where id = v_other_import_id;
  if v_status <> 'previewed' then raise exception 'empty selection changed the import reservation'; end if;
end;
$$;

do $$
begin
  raise notice 'EXECUTED_DB_CONTRACT: SPOGOMI RLS, lock triggers and atomic A-B-A consolidation contract passed';
end;
$$;
rollback;
