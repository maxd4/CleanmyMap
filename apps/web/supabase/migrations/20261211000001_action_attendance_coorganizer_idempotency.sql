-- PURPOSE: reject incompatible attendance coorganizer retries when audit payloads are absent or incomplete.
-- CALLER: service-role attendance-registry server routes.
-- AUTHORIZATION_BOUNDARY: retain the action lock and creator/coorganizer/admin check from the canonical RPC.
-- IDEMPOTENCY: bind the key to actor, entry, operation, expected revision, and a typed requested state.
-- ATOMICITY: attendance, role, organizer, and audit updates remain in the caller's transaction.
-- FAILURE_BEHAVIOR: incomplete historical audit payloads and mismatched retries raise SQLSTATE 22023.
-- SEARCH_PATH: SECURITY DEFINER function pins pg_catalog, public.
-- GRANTS: service_role only; no privilege changes.

create or replace function public.mutate_action_attendance_entry_coorganizer(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_active_role text,
  p_request_id uuid,
  p_entry_id uuid,
  p_is_coorganizer boolean,
  p_expected_revision integer
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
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
    raise exception 'action_attendance_entry_revision_conflict' using errcode = '40001';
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
$$;

revoke all on function public.mutate_action_attendance_entry_coorganizer(uuid, text, text, uuid, uuid, boolean, integer)
  from public, anon, authenticated;
grant execute on function public.mutate_action_attendance_entry_coorganizer(uuid, text, text, uuid, uuid, boolean, integer)
  to service_role;
