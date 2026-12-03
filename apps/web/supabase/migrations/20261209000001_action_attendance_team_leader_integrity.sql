-- PURPOSE: keep team leadership canonical and bind retries to the full mutation.
-- CALLER: private attendance-registry server routes through service_role RPCs.
-- AUTHORIZATION_BOUNDARY: retain existing RPC grants; reject legacy leader writes.
-- IDEMPOTENCY: audit requests persist and compare the normalized full payload.
-- ATOMICITY: action/team locks, membership changes and audit share one transaction.
-- FAILURE_BEHAVIOR: key reuse with a different payload and stale revisions abort.
-- SEARCH_PATH: SECURITY DEFINER functions pin pg_catalog, public.
-- GRANTS: service_role only; no direct table grants are added.

create or replace function public.reject_legacy_action_attendance_team_leader_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.leader_entry_id is not null
     and (tg_op = 'INSERT' or new.leader_entry_id is distinct from old.leader_entry_id) then
    raise exception 'legacy_team_leader_mutation_disabled' using errcode = '0A000';
  end if;
  return new;
end;
$$;

revoke all on function public.reject_legacy_action_attendance_team_leader_write() from public, anon, authenticated, service_role;
drop trigger if exists action_attendance_teams_reject_legacy_leader_write on public.action_attendance_teams;
create trigger action_attendance_teams_reject_legacy_leader_write
before insert or update on public.action_attendance_teams
for each row execute function public.reject_legacy_action_attendance_team_leader_write();

create or replace function public.set_action_attendance_team_member_leader(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_request_id uuid,
  p_team_id uuid,
  p_entry_id uuid,
  p_is_leader boolean,
  p_expected_revision integer
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_revision integer;
  v_existing_actor text;
  v_existing_operation text;
  v_existing_team_id uuid;
  v_existing_request jsonb;
  v_request jsonb;
  v_assignments jsonb;
  v_revisions jsonb;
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
    raise exception 'revision_conflict' using errcode = '40001';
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
$$;

revoke all on function public.set_action_attendance_team_member_leader(uuid, text, uuid, uuid, uuid, boolean, integer)
  from public, anon, authenticated;
grant execute on function public.set_action_attendance_team_member_leader(uuid, text, uuid, uuid, uuid, boolean, integer)
  to service_role;

create or replace function public.mutate_action_attendance_team_batch(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_request_id uuid,
  p_assignments jsonb,
  p_expected_revisions jsonb
)
returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_actor text;
  v_operation text;
  v_existing_request jsonb;
  v_request jsonb;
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
      raise exception 'revision_conflict' using errcode = '40001';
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
$$;

revoke all on function public.mutate_action_attendance_team_batch(uuid, text, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.mutate_action_attendance_team_batch(uuid, text, uuid, jsonb, jsonb) to service_role;
