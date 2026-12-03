-- PURPOSE: make team leadership a property of each membership, allowing zero,
--          one, or several leaders per team; support forecast coorganizers.
-- CALLER: private attendance-registry server route after action AuthZ.
-- AUTHORIZATION_BOUNDARY: SECURITY DEFINER RPCs execute only as service_role.
-- DATA: migrate each existing leader_entry_id; retain the compatibility column.
-- IDEMPOTENCY: request ids are checked against the matching audit records.
-- ATOMICITY: revision check, mutation and audit share one database transaction.
-- FAILURE_BEHAVIOR: invalid/missing members and stale revisions raise SQLSTATE.
-- SEARCH_PATH: pinned to pg_catalog, public; GRANTS: service_role only.

alter table public.action_attendance_team_members
  add column if not exists is_leader boolean not null default false;

update public.action_attendance_team_members m
   set is_leader = true
  from public.action_attendance_teams t
 where t.action_id = m.action_id and t.id = m.team_id
   and t.leader_entry_id = m.entry_id and not m.is_leader;

create or replace function public.action_attendance_team_snapshot(p_action_id uuid, p_team_ids uuid[])
returns jsonb
language sql
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'team', to_jsonb(t),
      'member_entry_ids', coalesce((
        select jsonb_agg(m.entry_id order by m.created_at, m.entry_id)
        from public.action_attendance_team_members m
        where m.action_id = t.action_id and m.team_id = t.id
      ), '[]'::jsonb),
      'leader_entry_ids', coalesce((
        select jsonb_agg(m.entry_id order by m.created_at, m.entry_id)
        from public.action_attendance_team_members m
        where m.action_id = t.action_id and m.team_id = t.id and m.is_leader
      ), '[]'::jsonb)
    ) order by t.created_at, t.id
  ), '[]'::jsonb)
  from public.action_attendance_teams t
  where t.action_id = p_action_id and t.id = any(coalesce(p_team_ids, '{}'::uuid[]));
$$;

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

  perform 1 from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;

  select after_value, actor_id, operation into v_result, v_existing_actor, v_existing_operation
    from public.action_attendance_team_audit
   where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_existing_actor <> p_actor_clerk_id or v_existing_operation <> 'leader_set' then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_result;
  end if;

  select t.revision into v_revision
    from public.action_attendance_teams t
   where t.action_id = p_action_id and t.id = p_team_id
   for update;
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
    public.action_attendance_team_snapshot(p_action_id, array[p_team_id]), 'alreadyProcessed', false);
  insert into public.action_attendance_team_audit(
    action_id, team_id, actor_id, request_id, operation, before_value, after_value
  ) values (p_action_id, p_team_id, p_actor_clerk_id, p_request_id, 'leader_set', v_before, v_after);
  return v_after;
end;
$$;

revoke all on function public.action_attendance_team_snapshot(uuid, uuid[])
  from public, anon, authenticated;
grant execute on function public.action_attendance_team_snapshot(uuid, uuid[])
  to service_role;
revoke all on function public.set_action_attendance_team_member_leader(uuid, text, uuid, uuid, uuid, boolean, integer)
  from public, anon, authenticated;
grant execute on function public.set_action_attendance_team_member_leader(uuid, text, uuid, uuid, uuid, boolean, integer)
  to service_role;

create or replace function public.set_action_attendance_entry_forecast_coorganizer(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_request_id uuid,
  p_entry_id uuid,
  p_is_coorganizer boolean,
  p_expected_revision integer
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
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
  select * into v_prior from public.action_attendance_entry_audit
   where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_prior.actor_id <> p_actor_clerk_id or v_prior.operation <> 'field_roles_set'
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
    raise exception 'action_attendance_entry_revision_conflict' using errcode = '40001';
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
    p_action_id, p_entry_id, btrim(p_actor_clerk_id), p_request_id, 'field_roles_set',
    jsonb_build_object('forecastCoorganizer', v_before, 'revision', p_expected_revision),
    jsonb_build_object('forecastCoorganizer', v_after, 'revision', v_entry.revision)
  );
  return jsonb_build_object('entryId', p_entry_id, 'revision', v_entry.revision,
    'roleCodes', v_after, 'forecastOnly', true);
end;
$$;

revoke all on function public.set_action_attendance_entry_forecast_coorganizer(uuid, text, uuid, uuid, boolean, integer)
  from public, anon, authenticated;
grant execute on function public.set_action_attendance_entry_forecast_coorganizer(uuid, text, uuid, uuid, boolean, integer)
  to service_role;
