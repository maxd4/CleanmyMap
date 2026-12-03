-- PURPOSE: make participant coorganizer mutation and account linking atomic.
-- CALLER: private attendance-registry server routes using service_role RPCs.
-- AUTHORIZATION_BOUNDARY: creator/coorganizer/global action admin only.
-- IDEMPOTENCY: request records bind participant, revision and requested state.
-- ATOMICITY: participant, organizer relation, forecast role and audits share a transaction.
-- FAILURE_BEHAVIOR: stale revisions and reused request IDs abort without partial state.
-- SEARCH_PATH: SECURITY DEFINER functions pin pg_catalog, public.
-- GRANTS: service_role only; no direct table grants are added.

alter table public.action_attendance_entry_audit
  drop constraint if exists action_attendance_entry_audit_operation_check;
alter table public.action_attendance_entry_audit
  add constraint action_attendance_entry_audit_operation_check
  check (operation in ('add', 'rename', 'delete', 'link', 'mark', 'planned_slots_sync', 'structure_assign', 'category_set', 'category_set_many', 'field_roles_set', 'forecast_coorganizer_set', 'organizer_set'));

alter table public.action_organizer_mutation_audit
  add column if not exists attendance_entry_id uuid references public.action_attendance_entries(id) on delete set null,
  add column if not exists expected_revision integer,
  add column if not exists requested_is_organizer boolean;

create or replace function public.mutate_action_organizer(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_active_role text,
  p_target_clerk_id text,
  p_target_label text,
  p_request_id uuid,
  p_operation text
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_creator_clerk_id text;
  v_prior public.action_organizer_mutation_audit;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_before_organizer jsonb := '{}'::jsonb;
  v_after_organizer jsonb := '{}'::jsonb;
  v_before_forecast_entries jsonb := '[]'::jsonb;
  v_row public.action_organizers;
begin
  if p_action_id is null or nullif(btrim(p_actor_clerk_id), '') is null
     or nullif(btrim(p_target_clerk_id), '') is null or p_request_id is null
     or p_operation is null or p_operation not in ('grant', 'revoke')
     or (p_operation = 'grant' and nullif(btrim(p_target_label), '') is null) then
    raise exception 'input_invalid' using errcode = '22023';
  end if;

  select created_by_clerk_id into v_creator_clerk_id
    from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;
  if coalesce(p_active_role, '') not in ('admin', 'max')
     and v_creator_clerk_id is distinct from btrim(p_actor_clerk_id)
     and not exists (select 1 from public.action_organizers
       where action_id = p_action_id and organizer_clerk_id = btrim(p_actor_clerk_id)) then
    raise exception 'action_organizer_mutation_forbidden' using errcode = '42501';
  end if;

  select * into v_prior from public.action_organizer_mutation_audit
   where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_prior.actor_clerk_id <> btrim(p_actor_clerk_id)
       or v_prior.target_clerk_id <> btrim(p_target_clerk_id)
       or v_prior.operation <> p_operation then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return jsonb_build_object('actionId', p_action_id, 'organizerId', btrim(p_target_clerk_id),
      'isOrganizer', coalesce(v_prior.after_value->'organizer', '{}'::jsonb) <> '{}'::jsonb, 'alreadyProcessed', true);
  end if;

  select coalesce(to_jsonb(o), '{}'::jsonb) into v_before_organizer from public.action_organizers o
   where o.action_id = p_action_id and o.organizer_clerk_id = btrim(p_target_clerk_id);
  select coalesce(jsonb_agg(e.id order by e.id), '[]'::jsonb) into v_before_forecast_entries
    from public.action_field_role_assignments r
    join public.action_attendance_entries e on e.id = r.attendance_entry_id and e.action_id = r.action_id
   where r.action_id = p_action_id and e.clerk_user_id = btrim(p_target_clerk_id)
     and r.role_code = 'coorganizer' and r.assignment_status = 'active';

  if p_operation = 'grant' then
    insert into public.action_organizers(action_id, organizer_clerk_id, organizer_label, is_primary)
      values (p_action_id, btrim(p_target_clerk_id), btrim(p_target_label), false)
      on conflict (action_id, organizer_clerk_id) do nothing;
    select * into v_row from public.action_organizers
     where action_id = p_action_id and organizer_clerk_id = btrim(p_target_clerk_id);
    v_after_organizer := to_jsonb(v_row);
  else
    delete from public.action_organizers
     where action_id = p_action_id and organizer_clerk_id = btrim(p_target_clerk_id);
    v_after_organizer := '{}'::jsonb;
  end if;

  update public.action_field_role_assignments r
     set assignment_status = 'revoked', assigned_by_clerk_id = btrim(p_actor_clerk_id),
         updated_at = timezone('utc', now())
   where r.action_id = p_action_id and r.role_code = 'coorganizer' and r.assignment_status = 'active'
     and exists (select 1 from public.action_attendance_entries e
       where e.id = r.attendance_entry_id and e.action_id = r.action_id
         and e.clerk_user_id = btrim(p_target_clerk_id));

  v_before := jsonb_build_object('organizer', coalesce(v_before_organizer, '{}'::jsonb),
    'forecastEntryIds', v_before_forecast_entries);
  v_after := jsonb_build_object('organizer', v_after_organizer, 'forecastEntryIds', '[]'::jsonb);
  insert into public.action_organizer_mutation_audit(
    action_id, request_id, actor_clerk_id, target_clerk_id, operation, before_value, after_value
  ) values (p_action_id, p_request_id, btrim(p_actor_clerk_id), btrim(p_target_clerk_id), p_operation, v_before, v_after);
  return jsonb_build_object('actionId', p_action_id, 'organizerId', btrim(p_target_clerk_id),
    'isOrganizer', v_after_organizer <> '{}'::jsonb, 'alreadyProcessed', false);
end;
$$;

revoke all on function public.mutate_action_organizer(uuid, text, text, text, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.mutate_action_organizer(uuid, text, text, text, text, uuid, text)
  to service_role;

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
    if v_prior.actor_id <> btrim(p_actor_clerk_id) or v_prior.entry_id <> p_entry_id
       or v_prior.operation not in ('organizer_set', 'forecast_coorganizer_set')
       or v_prior.before_value->>'expectedRevision' <> p_expected_revision::text
       or v_prior.after_value->'request'->>'isCoorganizer' <> p_is_coorganizer::text then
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

create or replace function public.link_action_attendance_entry_and_reconcile_coorganizer(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_active_role text,
  p_request_id uuid,
  p_entry_id uuid,
  p_clerk_user_id text,
  p_expected_revision integer
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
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
    raise exception 'action_attendance_entry_revision_conflict' using errcode = '40001';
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
$$;

revoke all on function public.link_action_attendance_entry_and_reconcile_coorganizer(uuid, text, text, uuid, uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.link_action_attendance_entry_and_reconcile_coorganizer(uuid, text, text, uuid, uuid, text, integer)
  to service_role;
