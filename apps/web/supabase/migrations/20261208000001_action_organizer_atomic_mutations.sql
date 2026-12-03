-- PURPOSE: make participant coorganizer changes additive, atomic and auditable.
-- AUTHORIZATION: service-only RPCs recheck creator/coorganizer/global-manager scope under the action lock.
-- CONCURRENCY: one organizer row changes per request; concurrent grants cannot replace each other's state.
-- HISTORY: new individual organizer relations are never primary; existing is_primary evidence is preserved.

create table if not exists public.action_organizer_mutation_audit (
  action_id uuid not null references public.actions(id) on delete cascade,
  request_id uuid not null,
  actor_clerk_id text not null,
  target_clerk_id text not null,
  operation text not null check (operation in ('grant', 'revoke')),
  before_value jsonb not null,
  after_value jsonb not null,
  created_at timestamptz not null default timezone('utc', now()),
  primary key (action_id, request_id)
);

alter table public.action_organizer_mutation_audit enable row level security;
revoke all on public.action_organizer_mutation_audit from public, anon, authenticated, service_role;
grant select, insert on public.action_organizer_mutation_audit to service_role;

alter table public.action_attendance_entry_audit
  drop constraint if exists action_attendance_entry_audit_operation_check;
alter table public.action_attendance_entry_audit
  add constraint action_attendance_entry_audit_operation_check
  check (operation in ('add', 'rename', 'delete', 'link', 'mark', 'planned_slots_sync', 'structure_assign', 'category_set', 'category_set_many', 'field_roles_set', 'forecast_coorganizer_set'));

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
  v_result jsonb;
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
     and not exists (
       select 1 from public.action_organizers
        where action_id = p_action_id and organizer_clerk_id = btrim(p_actor_clerk_id)
     ) then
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
     where action_id = p_action_id and organizer_clerk_id = btrim(p_target_clerk_id)
     returning to_jsonb(action_organizers.*) into v_after_organizer;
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
  v_after := jsonb_build_object('organizer', coalesce(v_after_organizer, '{}'::jsonb),
    'forecastEntryIds', '[]'::jsonb);

  insert into public.action_organizer_mutation_audit(
    action_id, request_id, actor_clerk_id, target_clerk_id, operation, before_value, after_value
  ) values (
    p_action_id, p_request_id, btrim(p_actor_clerk_id), btrim(p_target_clerk_id), p_operation,
    coalesce(v_before, '{}'::jsonb), coalesce(v_after, '{}'::jsonb)
  );
  v_result := jsonb_build_object('actionId', p_action_id, 'organizerId', btrim(p_target_clerk_id),
    'isOrganizer', coalesce(v_after->'organizer', '{}'::jsonb) <> '{}'::jsonb, 'alreadyProcessed', false);
  return v_result;
end;
$$;

revoke all on function public.mutate_action_organizer(uuid, text, text, text, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.mutate_action_organizer(uuid, text, text, text, text, uuid, text)
  to service_role;

drop function public.set_action_attendance_entry_forecast_coorganizer(uuid, text, uuid, uuid, boolean, integer);

create function public.set_action_attendance_entry_forecast_coorganizer(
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
    p_action_id, p_entry_id, btrim(p_actor_clerk_id), p_request_id, 'forecast_coorganizer_set',
    jsonb_build_object('forecastCoorganizer', v_before, 'revision', p_expected_revision),
    jsonb_build_object('forecastCoorganizer', v_after, 'revision', v_entry.revision)
  );
  return jsonb_build_object('entryId', p_entry_id, 'revision', v_entry.revision,
    'roleCodes', v_after, 'forecastOnly', true);
end;
$$;

revoke all on function public.set_action_attendance_entry_forecast_coorganizer(uuid, text, text, uuid, uuid, boolean, integer)
  from public, anon, authenticated;
grant execute on function public.set_action_attendance_entry_forecast_coorganizer(uuid, text, text, uuid, uuid, boolean, integer)
  to service_role;
