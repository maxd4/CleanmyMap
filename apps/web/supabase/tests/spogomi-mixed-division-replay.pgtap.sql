begin;
select plan(6);
create temporary table spogomi_replay_assertions (assertion text primary key, passed boolean not null) on commit drop;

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
  v_initial_revision bigint;
  v_effective_revision bigint;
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
  select composition_revision into v_initial_revision from public.spogomi_events where id = v_event_id;
  v_res := public.spogomi_confirm_team_composition_for_division(
    v_event_id,
    v_wc_div,
    v_initial_revision,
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

  -- Keep the initial revision for the idempotent replay, but use the revision
  -- produced by that accepted mutation when checking state and later refusals.
  select composition_revision into v_effective_revision from public.spogomi_events where id = v_event_id;
  if v_effective_revision <= v_initial_revision then
    raise exception 'Initial team creation did not advance composition_revision (initial %, effective %)', v_initial_revision, v_effective_revision;
  end if;

  select count(*) into v_team_count from public.spogomi_teams where event_id = v_event_id and division_id = v_wc_div;
  if v_team_count <> 1 then
    raise exception 'Expected 1 World Cup team created, got %', v_team_count;
  end if;
  insert into spogomi_replay_assertions values ('initial creation', v_team_count = 1);

  -- 2. Exact idempotent replay on the same division returns already_processed=true without extra history
  select count(*) into v_history_count from public.spogomi_team_composition_history where event_id = v_event_id;
  v_res := public.spogomi_confirm_team_composition_for_division(
    v_event_id,
    v_wc_div,
    v_initial_revision,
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
  if (select composition_revision from public.spogomi_events where id = v_event_id) <> v_effective_revision then
    raise exception 'Idempotent replay changed composition_revision';
  end if;
  insert into spogomi_replay_assertions values ('idempotent replay', coalesce((v_res ->> 'already_processed')::boolean, false) and (select count(*) from public.spogomi_team_composition_history where event_id = v_event_id) = v_history_count and (select composition_revision from public.spogomi_events where id = v_event_id) = v_effective_revision);

  -- 3. Casual division still has 0 teams (division isolation preserved)
  if (select count(*) from public.spogomi_teams where event_id = v_event_id and division_id = v_cas_div) <> 0 then
    raise exception 'World Cup confirmation leaked into Casual division';
  end if;
  insert into spogomi_replay_assertions values ('division isolation', (select count(*) from public.spogomi_teams where event_id = v_event_id and division_id = v_cas_div) = 0);

  -- 4. Duplicate participantId must NOT short-circuit as replay
  begin
    perform public.spogomi_confirm_team_composition_for_division(
      v_event_id,
      v_wc_div,
      v_effective_revision,
      jsonb_build_array(
        jsonb_build_object('participantId', v_wc_p1, 'divisionId', v_wc_div, 'teamNumber', 1),
        jsonb_build_object('participantId', v_wc_p1, 'divisionId', v_wc_div, 'teamNumber', 1),
        jsonb_build_object('participantId', v_wc_p2, 'divisionId', v_wc_div, 'teamNumber', 1)
      ),
      'pgtap-spogomi-replay'
    );
    raise exception 'Expected duplicate participantId to fail';
  exception when sqlstate '23514' then
    null;
  end;
  if (select count(*) from public.spogomi_teams where event_id = v_event_id) <> 1
     or (select count(*) from public.spogomi_team_composition_history where event_id = v_event_id) <> v_history_count
     or (select composition_revision from public.spogomi_events where id = v_event_id) <> v_effective_revision then
    raise exception 'Duplicate participant refusal mutated composition state';
  end if;
  insert into spogomi_replay_assertions values ('duplicate participant refusal', (select count(*) from public.spogomi_teams where event_id = v_event_id) = 1 and (select count(*) from public.spogomi_team_composition_history where event_id = v_event_id) = v_history_count and (select composition_revision from public.spogomi_events where id = v_event_id) = v_effective_revision);

  -- 5. Unregistered (withdrawn) participant must NOT be treated as replay
  begin
    perform public.spogomi_confirm_team_composition_for_division(
      v_event_id,
      v_cas_div,
      v_effective_revision,
      jsonb_build_array(
        jsonb_build_object('participantId', v_cas_withdrawn, 'divisionId', v_cas_div, 'teamNumber', null)
      ),
      'pgtap-spogomi-replay'
    );
    raise exception 'Expected withdrawn participant in Casual proposal to fail';
  exception when sqlstate '23514' then
    null;
  end;
  if (select count(*) from public.spogomi_teams where event_id = v_event_id) <> 1
     or (select count(*) from public.spogomi_team_composition_history where event_id = v_event_id) <> v_history_count
     or (select composition_revision from public.spogomi_events where id = v_event_id) <> v_effective_revision then
    raise exception 'Withdrawn participant refusal mutated composition state';
  end if;
  insert into spogomi_replay_assertions values ('withdrawn participant refusal', (select count(*) from public.spogomi_teams where event_id = v_event_id) = 1 and (select count(*) from public.spogomi_team_composition_history where event_id = v_event_id) = v_history_count and (select composition_revision from public.spogomi_events where id = v_event_id) = v_effective_revision);

  -- 6. Cross-division divisionId in payload must fail
  begin
    perform public.spogomi_confirm_team_composition_for_division(
      v_event_id,
      v_cas_div,
      v_effective_revision,
      jsonb_build_array(
        jsonb_build_object('participantId', v_cas_p1, 'divisionId', v_wc_div, 'teamNumber', 1)
      ),
      'pgtap-spogomi-replay'
    );
    raise exception 'Expected cross-division divisionId to fail';
  exception when sqlstate '22023' then
    null;
  end;
  if (select count(*) from public.spogomi_teams where event_id = v_event_id) <> 1
     or (select count(*) from public.spogomi_team_composition_history where event_id = v_event_id) <> v_history_count
     or (select composition_revision from public.spogomi_events where id = v_event_id) <> v_effective_revision then
    raise exception 'Cross-division refusal mutated composition state';
  end if;
  insert into spogomi_replay_assertions values ('cross-division refusal', (select count(*) from public.spogomi_teams where event_id = v_event_id) = 1 and (select count(*) from public.spogomi_team_composition_history where event_id = v_event_id) = v_history_count and (select composition_revision from public.spogomi_events where id = v_event_id) = v_effective_revision);

  -- Clean test state marker
  perform set_config('spogomi.pgtap_replay_ok', 'true', true);
end $$;

select is((select passed from spogomi_replay_assertions where assertion = 'initial creation'), true, 'uncreated team creates team on initial call');
select is((select passed from spogomi_replay_assertions where assertion = 'idempotent replay'), true, 'idempotent replay returns already_processed=true without extra history');
select is((select passed from spogomi_replay_assertions where assertion = 'division isolation'), true, 'division isolation preserved across world_cup and casual');
select is((select passed from spogomi_replay_assertions where assertion = 'duplicate participant refusal'), true, 'duplicate participantId rejected without mutation');
select is((select passed from spogomi_replay_assertions where assertion = 'withdrawn participant refusal'), true, 'withdrawn participant rejected without mutation');
select is((select passed from spogomi_replay_assertions where assertion = 'cross-division refusal'), true, 'cross-division divisionId rejected without mutation');

select * from finish();
rollback;
