-- Consolidate SPOGOMI mixed division composition replay guard:
-- 1. Restore the uncreated-team guard ((item ->> 'teamNumber') is not null and team.id is null).
-- 2. Enforce explicit division scope, participant uniqueness, and registered status on replay.

create or replace function public.spogomi_confirm_team_composition(
  p_event_id uuid,
  p_expected_revision bigint,
  p_assignments jsonb,
  p_actor_clerk_id text
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_event public.spogomi_events%rowtype;
  v_explicit_division_id uuid := nullif(current_setting('spogomi.explicit_division_id', true), '')::uuid;
  v_default_division_id uuid;
  v_registered_count integer;
  v_distinct_assignment_count integer;
  v_revision bigint;
begin
  -- PURPOSE: preserve idempotent replay before invoking the protected mutator.
  -- CALLER: server-only composition confirmation after organizer authorization.
  -- AUTHORIZATION_BOUNDARY: service_role only; unprivileged calls delegate to v2 and fail closed.
  -- IDEMPOTENCY: only an exact, unique, registered assignment against existing teams returns already_processed.
  -- ATOMICITY: parent lock serializes the replay check against concurrent composition writes.
  -- FAILURE_BEHAVIOR: uncreated target teams, duplicates, unregistered rows, or cross-division mismatches delegate to v2.
  -- SEARCH_PATH: fixed to pg_catalog, public.
  -- GRANTS: service_role only.
  select * into v_event from public.spogomi_events where id = p_event_id for update;
  if not found then
    raise exception using errcode = 'no_data_found', message = 'SPOGOMI event not found';
  end if;

  if coalesce(auth.role(), '') = 'service_role'
     and jsonb_typeof(p_assignments) = 'array'
     and (
       v_explicit_division_id is null
       or exists (
         select 1
           from public.spogomi_divisions
          where id = v_explicit_division_id
            and event_id = p_event_id
       )
     ) then
    if v_explicit_division_id is not null then
      v_default_division_id := v_explicit_division_id;
    else
      select (array_agg(id order by id))[1]
        into v_default_division_id
        from public.spogomi_divisions
       where event_id = p_event_id;
    end if;

    select count(*)::integer
      into v_registered_count
      from public.spogomi_participants
     where event_id = p_event_id
       and registration_status = 'registered'
       and (v_explicit_division_id is null or division_id = v_explicit_division_id);

    select count(distinct nullif(item ->> 'participantId', '')::uuid)::integer
      into v_distinct_assignment_count
      from jsonb_array_elements(p_assignments) item
     where nullif(item ->> 'participantId', '') is not null;

    if jsonb_array_length(p_assignments) = v_registered_count
       and v_distinct_assignment_count = v_registered_count
       and not exists (
         select 1
           from jsonb_array_elements(p_assignments) item
           left join public.spogomi_participants participant
             on participant.id = nullif(item ->> 'participantId', '')::uuid
            and participant.event_id = p_event_id
           left join public.spogomi_teams team
             on team.event_id = p_event_id
            and team.division_id = coalesce(nullif(item ->> 'divisionId', '')::uuid, v_default_division_id)
            and team.team_number = nullif(item ->> 'teamNumber', '')::integer
          where participant.id is null
             or participant.registration_status <> 'registered'
             or (
               v_explicit_division_id is not null
               and (
                 nullif(item ->> 'divisionId', '')::uuid is distinct from v_explicit_division_id
                 or participant.division_id is distinct from v_explicit_division_id
               )
             )
             or participant.division_id is distinct from coalesce(nullif(item ->> 'divisionId', '')::uuid, v_default_division_id)
             or ((item ->> 'teamNumber') is not null and team.id is null)
             or participant.team_id is distinct from team.id
       ) then
      select composition_revision into v_revision from public.spogomi_events where id = p_event_id;
      return jsonb_build_object('already_processed', true, 'compositionRevision', v_revision);
    end if;
  end if;

  return public.spogomi_confirm_team_composition_v2(p_event_id, p_expected_revision, p_assignments, p_actor_clerk_id);
end;
$$;

revoke all on function public.spogomi_confirm_team_composition(uuid, bigint, jsonb, text) from public, anon, authenticated;
grant execute on function public.spogomi_confirm_team_composition(uuid, bigint, jsonb, text) to service_role;
