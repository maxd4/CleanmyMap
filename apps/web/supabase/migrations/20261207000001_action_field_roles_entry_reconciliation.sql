-- PURPOSE: keep operational assignments on attendance entries without letting
-- role replacement mutate separately owned coorganizer assignments.
-- CALLER: service-role attendance registry RPC and account-link trigger.
-- AUTHORIZATION_BOUNDARY: registry RPC stays service_role-only; legacy account
-- replacement RPC is removed after its application writer is retired.
-- IDEMPOTENCY: existing action-scoped audit request IDs and entry revisions.
-- ATOMICITY: role changes, assignment reconciliation and audit share one RPC;
-- account linking and assignment ownership share the entry trigger transaction.
-- FAILURE_BEHAVIOR: invalid roles/lifecycle/revisions abort without partial data.
-- SEARCH_PATH: fixed to pg_catalog, public. GRANTS: service_role only.

alter table public.action_field_role_assignments
  drop constraint if exists action_field_role_assignments_action_id_user_id_role_code_key;

create unique index if not exists action_field_role_assignments_unlinked_user_role_uidx
  on public.action_field_role_assignments(action_id, user_id, role_code)
  where attendance_entry_id is null and user_id is not null;

update public.action_field_role_assignments legacy
   set assignment_status = 'revoked', updated_at = timezone('utc', now())
  from public.action_attendance_entries entry
 where legacy.action_id = entry.action_id and legacy.user_id = entry.clerk_user_id
   and entry.deleted_at is null and legacy.attendance_entry_id is null
   and legacy.assignment_status = 'active'
   and legacy.role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead')
   and exists (select 1 from public.action_field_role_assignments canonical
     where canonical.action_id = entry.action_id and canonical.attendance_entry_id = entry.id
       and canonical.role_code = legacy.role_code and canonical.assignment_status = 'active');

update public.action_field_role_assignments legacy
   set attendance_entry_id = entry.id, updated_at = timezone('utc', now())
  from public.action_attendance_entries entry
 where legacy.action_id = entry.action_id and legacy.user_id = entry.clerk_user_id
   and entry.deleted_at is null and legacy.attendance_entry_id is null
   and legacy.role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead')
   and not exists (select 1 from public.action_field_role_assignments canonical
     where canonical.action_id = entry.action_id and canonical.attendance_entry_id = entry.id
       and canonical.role_code = legacy.role_code and canonical.assignment_status = 'active');

update public.action_field_role_assignments assignment
   set user_id = entry.clerk_user_id, updated_at = timezone('utc', now())
  from public.action_attendance_entries entry
 where assignment.action_id = entry.action_id and assignment.attendance_entry_id = entry.id
   and entry.deleted_at is null and assignment.user_id is distinct from entry.clerk_user_id
   and assignment.role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead');

create or replace function public.reconcile_action_field_roles_for_entry()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.clerk_user_id is not null
     and (tg_op = 'INSERT' or old.clerk_user_id is distinct from new.clerk_user_id) then
    -- Move pre-registry account assignments onto this entry when no active
    -- entry assignment exists; otherwise keep history and revoke only the
    -- duplicate active account-level row.
    update public.action_field_role_assignments legacy
       set assignment_status = 'revoked', updated_at = timezone('utc', now())
     where legacy.action_id = new.action_id and legacy.user_id = new.clerk_user_id
       and legacy.attendance_entry_id is null
       and legacy.role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead')
       and legacy.assignment_status = 'active'
       and exists (select 1 from public.action_field_role_assignments canonical
         where canonical.action_id = new.action_id and canonical.attendance_entry_id = new.id
           and canonical.role_code = legacy.role_code and canonical.assignment_status = 'active');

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
  p_action_id uuid, p_entry_id uuid, p_expected_revision integer, p_role_codes text[],
  p_actor_clerk_id text, p_request_id uuid
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_action public.actions;
  v_entry public.action_attendance_entries;
  v_codes text[] := coalesce(p_role_codes, '{}'::text[]);
  v_prior public.action_attendance_entry_audit;
  v_before jsonb;
  v_after jsonb;
begin
  if nullif(btrim(p_actor_clerk_id), '') is null or p_request_id is null then
    raise exception 'action_field_role_actor_required' using errcode = '22023';
  end if;
  select * into v_action from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_field_role_lifecycle_closed' using errcode = 'P0001'; end if;
  select * into v_prior from public.action_attendance_entry_audit where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_prior.actor_id <> p_actor_clerk_id or v_prior.operation <> 'field_roles_set' or v_prior.entry_id <> p_entry_id then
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
  if v_entry.revision <> p_expected_revision then raise exception 'action_attendance_entry_revision_conflict' using errcode = '40001'; end if;
  if exists (select 1 from unnest(v_codes) requested(code)
    where requested.code not in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead')
       or not exists (select 1 from public.action_field_role_catalog c where c.code = requested.code)) then
    raise exception 'action_field_role_code_invalid' using errcode = '22023';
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
  update public.action_field_role_assignments
     set assignment_status = 'active', assigned_by_clerk_id = btrim(p_actor_clerk_id), updated_at = timezone('utc', now())
   where action_id = p_action_id and attendance_entry_id = p_entry_id and role_code = any(v_codes);

  update public.action_field_role_assignments legacy
     set assignment_status = 'revoked', updated_at = timezone('utc', now())
   where legacy.action_id = p_action_id and legacy.user_id = v_entry.clerk_user_id
     and legacy.attendance_entry_id is null and legacy.role_code = any(v_codes)
     and exists (select 1 from public.action_field_role_assignments canonical
       where canonical.action_id = p_action_id and canonical.attendance_entry_id = p_entry_id
         and canonical.role_code = legacy.role_code);
  update public.action_field_role_assignments legacy
     set attendance_entry_id = p_entry_id, assignment_status = 'active',
         assigned_by_clerk_id = btrim(p_actor_clerk_id), updated_at = timezone('utc', now())
   where legacy.action_id = p_action_id and legacy.user_id = v_entry.clerk_user_id
     and legacy.attendance_entry_id is null and legacy.role_code = any(v_codes)
     and not exists (select 1 from public.action_field_role_assignments canonical
       where canonical.action_id = p_action_id and canonical.attendance_entry_id = p_entry_id
         and canonical.role_code = legacy.role_code);
  insert into public.action_field_role_assignments(action_id, user_id, attendance_entry_id, role_code, assignment_status, assigned_by_clerk_id)
  select p_action_id, v_entry.clerk_user_id, p_entry_id, requested.code, 'active', btrim(p_actor_clerk_id)
    from unnest(v_codes) requested(code)
   where not exists (select 1 from public.action_field_role_assignments existing
     where existing.action_id = p_action_id and existing.role_code = requested.code
       and (existing.attendance_entry_id = p_entry_id or (v_entry.clerk_user_id is not null and existing.user_id = v_entry.clerk_user_id and existing.attendance_entry_id is null)));

  update public.action_attendance_entries set revision = revision + 1, updated_at = timezone('utc', now()), updated_by = btrim(p_actor_clerk_id)
   where id = p_entry_id returning * into v_entry;
  select coalesce(jsonb_agg(role_code order by role_code), '[]'::jsonb) into v_after
    from public.action_field_role_assignments
   where action_id = p_action_id and attendance_entry_id = p_entry_id and assignment_status = 'active'
     and role_code in ('cigarette_bag_lead', 'recyclable_bag_lead', 'household_waste_bag_lead', 'glass_bag_lead', 'equipment_lead', 'weighing_lead');
  insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
  values (p_action_id, p_entry_id, btrim(p_actor_clerk_id), p_request_id, 'field_roles_set',
    jsonb_build_object('roles', v_before, 'revision', p_expected_revision),
    jsonb_build_object('roles', v_after, 'revision', v_entry.revision));
  return jsonb_build_object('entryId', p_entry_id, 'revision', v_entry.revision, 'roleCodes', v_after);
end;
$$;

revoke all on function public.set_action_attendance_entry_field_roles(uuid, uuid, integer, text[], text, uuid) from public, anon, authenticated;
grant execute on function public.set_action_attendance_entry_field_roles(uuid, uuid, integer, text[], text, uuid) to service_role;

revoke all on function public.assign_action_field_roles(uuid, text, text[], text) from public, anon, authenticated, service_role;
drop function if exists public.assign_action_field_roles(uuid, text, text[], text);
