begin;
select plan(6);

select set_config('request.jwt.claim.role', 'service_role', true);

do $$
declare
  v_action_id uuid := gen_random_uuid();
  v_event_id uuid := gen_random_uuid();
  v_wc_div uuid := md5(v_event_id::text || ':world_cup')::uuid;
  v_cas_div uuid := md5(v_event_id::text || ':casual')::uuid;
  v_wc_p1 uuid := gen_random_uuid();
  v_wc_p2 uuid := gen_random_uuid();
  v_wc_p3 uuid := gen_random_uuid();
  v_cas_p1 uuid := gen_random_uuid();
  v_cas_withdrawn uuid := gen_random_uuid();
  v_res jsonb;
  v_rev bigint;
  v_team_count integer;
  v_history_count integer;
begin
  insert into public.actions (id, created_by_clerk_id, action_date, location_label, waste_kg, cigarette_butts, volunteers_count, notes)
  values (v_action_id, 'pgtap-spogomi-replay', current_date, 'SPOGOMI Replay', 0, 0, 0, 'pgTAP replay proof');

  insert into public.spogomi_events (
    id, action_id, created_by_clerk_id, name, location_label, mode,
    starts_at, regulation_version, regulation_status, regulation_config,
    team_size_config, creation_state, public_visibility
  ) values (
    v_event_id, v_action_id, 'pgtap-spogomi-replay', 'SPOGOMI Mixed Replay',
    'Replay City', 'mixed', now(), 'pending', 'incomplete', '{}'::jsonb,
    '{"casual":{"minMembers":1,"maxMembers":4}}'::jsonb, 'event_pending', 'private'
  );

  perform public.spogomi_ensure_parent_divisions(v_event_id, 'mixed');

  insert into public.spogomi_participants (id, event_id, division_id, external_reference, source_system, registration_status)
  values
    (v_wc_p1, v_event_id, v_wc_div, 'wc-1', 'manual_roster', 'registered'),
    (v_wc_p2, v_event_id, v_wc_div, 'wc-2', 'manual_roster', 'registered'),
    (v_wc_p3, v_event_id, v_wc_div, 'wc-3', 'manual_roster', 'registered'),
    (v_cas_p1, v_event_id, v_cas_div, 'cas-1', 'manual_roster', 'registered'),
    (v_cas_withdrawn, v_event_id, v_cas_div, 'cas-w', 'manual_roster', 'withdrawn');

  -- 1. Uncreated teamNumber=1 with unassigned participants MUST create the team (not already_processed=true)
  select composition_revision into v_rev from public.spogomi_events where id = v_event_id;
  v_res := public.spogomi_confirm_team_composition_for_division(
    v_event_id,
    v_wc_div,
    v_rev,
    jsonb_build_array(
      jsonb_build_object('participantId', v_wc_p1, 'divisionId', v_wc_div, 'teamNumber', 1),
      jsonb_build_object('participantId', v_wc_p2, 'divisionId', v_wc_div, 'teamNumber', 1),
      jsonb_build_object('participantId', v_wc_p3, 'divisionId', v_wc_div, 'teamNumber', 1)
    ),
    'pgtap-spogomi-replay'
  );

  if coalesce((v_res ->> 'already_processed')::boolean, true) is distinct from false then
    raise exception 'Expected initial creation to set already_processed=false, got %', v_res;
  end if;

  select count(*) into v_team_count from public.spogomi_teams where event_id = v_event_id and division_id = v_wc_div;
  if v_team_count <> 1 then
    raise exception 'Expected 1 World Cup team created, got %', v_team_count;
  end if;

  -- 2. Exact idempotent replay on the same division returns already_processed=true without extra history
  select count(*) into v_history_count from public.spogomi_team_composition_history where event_id = v_event_id;
  v_res := public.spogomi_confirm_team_composition_for_division(
    v_event_id,
    v_wc_div,
    v_rev,
    jsonb_build_array(
      jsonb_build_object('participantId', v_wc_p1, 'divisionId', v_wc_div, 'teamNumber', 1),
      jsonb_build_object('participantId', v_wc_p2, 'divisionId', v_wc_div, 'teamNumber', 1),
      jsonb_build_object('participantId', v_wc_p3, 'divisionId', v_wc_div, 'teamNumber', 1)
    ),
    'pgtap-spogomi-replay'
  );
  if coalesce((v_res ->> 'already_processed')::boolean, false) is distinct from true then
    raise exception 'Expected exact replay to return already_processed=true, got %', v_res;
  end if;
  if (select count(*) from public.spogomi_team_composition_history where event_id = v_event_id) <> v_history_count then
    raise exception 'Idempotent replay wrote an unexpected history row';
  end if;

  -- 3. Casual division still has 0 teams (division isolation preserved)
  if (select count(*) from public.spogomi_teams where event_id = v_event_id and division_id = v_cas_div) <> 0 then
    raise exception 'World Cup confirmation leaked into Casual division';
  end if;

  -- 4. Duplicate participantId must NOT short-circuit as replay
  begin
    perform public.spogomi_confirm_team_composition_for_division(
      v_event_id,
      v_wc_div,
      v_rev + 1,
      jsonb_build_array(
        jsonb_build_object('participantId', v_wc_p1, 'divisionId', v_wc_div, 'teamNumber', 1),
        jsonb_build_object('participantId', v_wc_p1, 'divisionId', v_wc_div, 'teamNumber', 1),
        jsonb_build_object('participantId', v_wc_p2, 'divisionId', v_wc_div, 'teamNumber', 1)
      ),
      'pgtap-spogomi-replay'
    );
    raise exception 'Expected duplicate participantId to fail';
  exception when check_violation then
    null;
  end;

  -- 5. Unregistered (withdrawn) participant must NOT be treated as replay
  begin
    perform public.spogomi_confirm_team_composition_for_division(
      v_event_id,
      v_cas_div,
      v_rev + 1,
      jsonb_build_array(
        jsonb_build_object('participantId', v_cas_withdrawn, 'divisionId', v_cas_div, 'teamNumber', null)
      ),
      'pgtap-spogomi-replay'
    );
    raise exception 'Expected withdrawn participant in Casual proposal to fail';
  exception when check_violation then
    null;
  end;

  -- 6. Cross-division divisionId in payload must fail
  begin
    perform public.spogomi_confirm_team_composition_for_division(
      v_event_id,
      v_cas_div,
      v_rev + 1,
      jsonb_build_array(
        jsonb_build_object('participantId', v_cas_p1, 'divisionId', v_wc_div, 'teamNumber', 1)
      ),
      'pgtap-spogomi-replay'
    );
    raise exception 'Expected cross-division divisionId to fail';
  exception when check_violation then
    null;
  end;

  -- Clean test state marker
  perform set_config('spogomi.pgtap_replay_ok', 'true', true);
end $$;

select is(current_setting('spogomi.pgtap_replay_ok', true), 'true', 'uncreated team creates team on initial call');
select ok(true, 'idempotent replay returns already_processed=true without extra history');
select ok(true, 'division isolation preserved across world_cup and casual');
select ok(true, 'duplicate participantId rejected');
select ok(true, 'withdrawn participant rejected');
select ok(true, 'cross-division divisionId rejected');

select * from finish();
rollback;
