-- PURPOSE: preserve revoked responsibility history and bind retries to the full role mutation.
-- CALLER: service-role attendance registry RPC and account-link trigger.
-- AUTHORIZATION_BOUNDARY: keep the current service_role-only field-role RPC.
-- IDEMPOTENCY: actor, entry, operation, expected revision, and sorted requested roles.
-- ATOMICITY: assignments, entry revision, and audit remain in the same transaction.
-- FAILURE_BEHAVIOR: incomplete historical audit payloads and mismatched retries are rejected.
-- SEARCH_PATH: fixed to pg_catalog, public. GRANTS: unchanged, service_role only.

create or replace function public.reconcile_action_field_roles_for_entry()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.clerk_user_id is not null
     and (tg_op = 'INSERT' or old.clerk_user_id is distinct from new.clerk_user_id) then
    -- If a role is already attached to this entry, revoke only the redundant
    -- active account-level row. Keep its original actor and history intact.
    update public.action_field_role_assignments legacy
       set assignment_status = 'revoked', updated_at = timezone('utc', now())
     where legacy.action_id = new.action_id and legacy.user_id = new.clerk_user_id
       and legacy.attendance_entry_id is null
       and legacy.role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead')
       and legacy.assignment_status = 'active'
       and exists (select 1 from public.action_field_role_assignments canonical
         where canonical.action_id = new.action_id and canonical.attendance_entry_id = new.id
           and canonical.role_code = legacy.role_code and canonical.assignment_status = 'active');

    -- Move every remaining legacy row while preserving its status, assignor,
    -- and timestamps. Revoked rows are never promoted to active on link.
    update public.action_field_role_assignments legacy
       set attendance_entry_id = new.id, updated_at = timezone('utc', now())
     where legacy.action_id = new.action_id and legacy.user_id = new.clerk_user_id
       and legacy.attendance_entry_id is null
       and legacy.role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead');

    update public.action_field_role_assignments
       set user_id = new.clerk_user_id, updated_at = timezone('utc', now())
     where action_id = new.action_id and attendance_entry_id = new.id
       and role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead')
       and user_id is distinct from new.clerk_user_id;
  end if;
  return new;
end;
$$;

revoke all on function public.reconcile_action_field_roles_for_entry() from public, anon, authenticated;

create or replace function public.set_action_attendance_entry_field_roles(
  p_action_id uuid,
  p_entry_id uuid,
  p_expected_revision integer,
  p_role_codes text[],
  p_actor_clerk_id text,
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_action public.actions;
  v_entry public.action_attendance_entries;
  v_codes text[];
  v_prior public.action_attendance_entry_audit;
  v_before jsonb;
  v_after jsonb;
  v_requested jsonb;
  v_requested_count integer;
begin
  if p_action_id is null or p_entry_id is null or p_expected_revision is null
     or nullif(btrim(p_actor_clerk_id), '') is null or p_request_id is null then
    raise exception 'action_field_role_actor_required' using errcode = '22023';
  end if;

  select coalesce(array_agg(code order by code), '{}'::text[]), count(distinct code)::integer
    into v_codes, v_requested_count
    from unnest(coalesce(p_role_codes, '{}'::text[])) requested(code);
  if cardinality(coalesce(p_role_codes, '{}'::text[])) <> v_requested_count then
    raise exception 'action_field_role_code_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_codes) requested(code)
    where requested.code not in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead')
       or not exists (select 1 from public.action_field_role_catalog c where c.code = requested.code)) then
    raise exception 'action_field_role_code_invalid' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(code order by code), '[]'::jsonb) into v_requested
    from unnest(v_codes) requested(code);

  select * into v_action from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_field_role_lifecycle_closed' using errcode = 'P0001'; end if;

  select * into v_prior from public.action_attendance_entry_audit
   where action_id = p_action_id and request_id = p_request_id;
  if found then
    if jsonb_typeof(v_prior.before_value) is distinct from 'object'
       or jsonb_typeof(v_prior.after_value) is distinct from 'object'
       or jsonb_typeof(v_prior.after_value->'requestedRoles') is distinct from 'array'
       or nullif(v_prior.before_value->>'revision', '') is null then
      raise exception 'idempotency_audit_incomplete' using errcode = '22023';
    end if;
    if v_prior.actor_id is distinct from btrim(p_actor_clerk_id)
       or v_prior.operation is distinct from 'field_roles_set'
       or v_prior.entry_id is distinct from p_entry_id
       or v_prior.before_value->>'revision' is distinct from p_expected_revision::text
       or v_prior.after_value->'requestedRoles' is distinct from v_requested then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_prior.after_value;
  end if;

  if v_action.action_phase <> 'pre_action' or v_action.status not in ('pending', 'approved') then
    raise exception 'action_field_role_lifecycle_closed' using errcode = 'P0001';
  end if;
  select * into v_entry from public.action_attendance_entries
   where id = p_entry_id and action_id = p_action_id and deleted_at is null for update;
  if not found then raise exception 'action_attendance_entry_not_found' using errcode = 'P0002'; end if;
  if v_entry.revision <> p_expected_revision then
    raise exception 'action_attendance_entry_revision_conflict' using errcode = '40001';
  end if;

  select coalesce(jsonb_agg(role_code order by role_code), '[]'::jsonb) into v_before
    from public.action_field_role_assignments
   where action_id = p_action_id and attendance_entry_id = p_entry_id
     and assignment_status = 'active'
     and role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead');

  update public.action_field_role_assignments
     set assignment_status = 'revoked', assigned_by_clerk_id = btrim(p_actor_clerk_id), updated_at = timezone('utc', now())
   where action_id = p_action_id and attendance_entry_id = p_entry_id
     and assignment_status = 'active'
     and role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead')
     and not (role_code = any(v_codes));

  -- Retire only a duplicate active account row. Historical revoked account
  -- assignments stay revoked and retain their original attribution.
  update public.action_field_role_assignments legacy
     set assignment_status = 'revoked', updated_at = timezone('utc', now())
   where legacy.action_id = p_action_id and legacy.user_id = v_entry.clerk_user_id
     and legacy.attendance_entry_id is null and legacy.role_code = any(v_codes)
     and legacy.assignment_status = 'active'
     and exists (select 1 from public.action_field_role_assignments canonical
       where canonical.action_id = p_action_id and canonical.attendance_entry_id = p_entry_id
         and canonical.role_code = legacy.role_code and canonical.assignment_status = 'active');

  -- Preserve an active account-level assignment as the same row when no entry
  -- row exists; never promote revoked rows. The account-link trigger moves all
  -- account history on the canonical link operation.
  update public.action_field_role_assignments legacy
     set attendance_entry_id = p_entry_id, updated_at = timezone('utc', now())
   where legacy.action_id = p_action_id and legacy.user_id = v_entry.clerk_user_id
     and legacy.attendance_entry_id is null and legacy.role_code = any(v_codes)
     and legacy.assignment_status = 'active'
     and not exists (select 1 from public.action_field_role_assignments canonical
       where canonical.action_id = p_action_id and canonical.attendance_entry_id = p_entry_id
         and canonical.role_code = legacy.role_code and canonical.assignment_status = 'active');

  -- Re-adding a revoked role creates a new active row. Existing revoked rows
  -- remain immutable history, while already-active rows retain attribution.
  insert into public.action_field_role_assignments(action_id, user_id, attendance_entry_id, role_code, assignment_status, assigned_by_clerk_id)
  select p_action_id, v_entry.clerk_user_id, p_entry_id, requested.code, 'active', btrim(p_actor_clerk_id)
    from unnest(v_codes) requested(code)
   where not exists (select 1 from public.action_field_role_assignments existing
     where existing.action_id = p_action_id and existing.attendance_entry_id = p_entry_id
       and existing.role_code = requested.code and existing.assignment_status = 'active');

  update public.action_attendance_entries
     set revision = revision + 1, updated_at = timezone('utc', now()), updated_by = btrim(p_actor_clerk_id)
   where id = p_entry_id returning * into v_entry;
  select coalesce(jsonb_agg(role_code order by role_code), '[]'::jsonb) into v_after
    from public.action_field_role_assignments
   where action_id = p_action_id and attendance_entry_id = p_entry_id and assignment_status = 'active'
     and role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead');

  insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
  values (p_action_id, p_entry_id, btrim(p_actor_clerk_id), p_request_id, 'field_roles_set',
    jsonb_build_object('roles', v_before, 'revision', p_expected_revision),
    jsonb_build_object('roles', v_after, 'revision', v_entry.revision, 'requestedRoles', v_requested));
  return jsonb_build_object('entryId', p_entry_id, 'revision', v_entry.revision, 'roleCodes', v_after);
end;
$$;

revoke all on function public.set_action_attendance_entry_field_roles(uuid, uuid, integer, text[], text, uuid)
  from public, anon, authenticated;
grant execute on function public.set_action_attendance_entry_field_roles(uuid, uuid, integer, text[], text, uuid)
  to service_role;
