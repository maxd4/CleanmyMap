-- PURPOSE: keep optional leaders attached to active team members and protect converted application rosters.
-- CALLER: existing service-role composition RPCs behind organizer AuthN/AuthZ routes.
-- AUTHORIZATION_BOUNDARY: a selected roster may change only through the authenticated grouped draft save.
-- IDEMPOTENCY: guards are trigger based; repeating an unchanged mutation has no extra effect.
-- ATOMICITY: participant/team rows and their leader cleanup commit or roll back together.
-- FAILURE_BEHAVIOR: invalid leaders, unapproved selected-roster moves, and invalid team scopes are rejected.
-- SEARCH_PATH: trigger/RPC functions pin pg_catalog, public. GRANTS: trigger functions are not callable by clients.

create or replace function public.guard_spogomi_participant_team_change()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_event_state text;
  v_context text := current_setting('spogomi.composition_write_context', true);
begin
  if old.event_id is distinct from new.event_id or old.division_id is distinct from new.division_id then
    raise exception using errcode = '23514', message = 'A SPOGOMI participant cannot be moved across event or division owners';
  end if;
  if old.team_id is not distinct from new.team_id
     and old.registration_status is not distinct from new.registration_status then
    return new;
  end if;

  if old.team_id is distinct from new.team_id then
    if coalesce(v_context, '') not in ('composition_confirm', 'composition_manual_move', 'composition_single_move') then
      raise exception using errcode = '42501', message = 'Direct SPOGOMI team changes require the protected composition procedure';
    end if;
    select state into v_event_state from public.spogomi_events where id = new.event_id;
    if v_event_state not in ('draft', 'registration_open') then
      raise exception using errcode = 'check_violation', message = 'SPOGOMI composition changes require a versioned correction procedure after preparation';
    end if;
    if public.spogomi_team_requires_composition_correction(new.event_id, old.team_id)
       or public.spogomi_team_requires_composition_correction(new.event_id, new.team_id) then
      raise exception using errcode = 'check_violation', message = 'This SPOGOMI team requires an explicit audited correction procedure';
    end if;
    if exists (
      select 1
      from public.spogomi_team_application_roster_members member
      join public.spogomi_team_applications application on application.id = member.application_id
      where member.participant_id = old.id
        and application.status in ('selected', 'converted')
    ) and coalesce(v_context, '') <> 'composition_manual_move' then
      raise exception using errcode = '42501', message = 'Selected team application rosters can only be changed through the organizer grouped draft';
    end if;
  end if;

  if old.team_id is not null
     and (old.team_id is distinct from new.team_id
       or (old.registration_status = 'registered' and new.registration_status <> 'registered')) then
    update public.spogomi_teams
       set leader_participant_id = null, updated_at = now()
     where id = old.team_id and event_id = old.event_id and leader_participant_id = old.id;
  end if;
  return new;
end;
$$;

drop trigger if exists spogomi_participant_team_change_guard on public.spogomi_participants;
create trigger spogomi_participant_team_change_guard
before update of team_id, division_id, event_id, registration_status on public.spogomi_participants
for each row execute function public.guard_spogomi_participant_team_change();

create or replace function public.guard_spogomi_team_member_capacity()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_division public.spogomi_divisions%rowtype;
  v_max_members integer;
  v_member_count integer;
begin
  if new.team_id is null or new.registration_status <> 'registered' then return null; end if;
  select * into v_division from public.spogomi_divisions where id = new.division_id and event_id = new.event_id for update;
  if not found then
    raise exception using errcode = '23514', message = 'A team member must belong to a valid SPOGOMI division';
  end if;
  v_max_members := case
    when v_division.division_type = 'world_cup' then 3
    else nullif(v_division.team_size_config #>> '{casual,maxMembers}', '')::integer
  end;
  if v_max_members is null then return null; end if;
  select count(*)::integer into v_member_count
    from public.spogomi_participants participant
   where participant.event_id = new.event_id
     and participant.division_id = new.division_id
     and participant.team_id = new.team_id
     and participant.registration_status = 'registered';
  if v_member_count > v_max_members then
    raise exception using errcode = '23514', message = 'The SPOGOMI team has no available competitor place';
  end if;
  return null;
end;
$$;

revoke all on function public.guard_spogomi_team_member_capacity() from public, anon, authenticated, service_role;
drop trigger if exists spogomi_team_member_capacity_guard on public.spogomi_participants;
create constraint trigger spogomi_team_member_capacity_guard
after insert or update of team_id, division_id, event_id, registration_status on public.spogomi_participants
deferrable initially deferred
for each row execute function public.guard_spogomi_team_member_capacity();

create or replace function public.guard_spogomi_team_leader_membership()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  if new.leader_participant_id is not null and new.leader_participant_id is distinct from old.leader_participant_id then
    perform 1
      from public.spogomi_participants participant
     where participant.id = new.leader_participant_id
       and participant.event_id = new.event_id
       and participant.division_id = new.division_id
       and participant.team_id = new.id
       and participant.registration_status = 'registered'
     for key share;
    if not found then
      raise exception using errcode = '23514', message = 'A team leader must be an active competitor assigned to the same team';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists spogomi_team_leader_membership_guard on public.spogomi_teams;
create trigger spogomi_team_leader_membership_guard
before insert or update of leader_participant_id, event_id, division_id on public.spogomi_teams
for each row execute function public.guard_spogomi_team_leader_membership();

-- Keep the legacy single-place RPC distinct from the explicit grouped organizer draft.
create or replace function public.spogomi_move_participant_to_team(
  p_event_id uuid,
  p_participant_id uuid,
  p_team_id uuid,
  p_expected_revision bigint,
  p_actor_clerk_id text
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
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
    raise exception using errcode = '40001', message = 'SPOGOMI composition changed since the page was loaded';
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
$$;

revoke all on function public.guard_spogomi_participant_team_change() from public, anon, authenticated, service_role;
revoke all on function public.guard_spogomi_team_leader_membership() from public, anon, authenticated, service_role;
revoke all on function public.spogomi_move_participant_to_team(uuid, uuid, uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.spogomi_move_participant_to_team(uuid, uuid, uuid, bigint, text) to service_role;
