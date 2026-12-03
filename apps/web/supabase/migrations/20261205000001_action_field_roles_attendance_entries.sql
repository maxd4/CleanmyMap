-- PURPOSE: attach operational action roles to the canonical private attendance entry.
-- AUTHORIZATION: callable only through the authenticated server route / service role.
-- IDEMPOTENCY: action-scoped audit request IDs; entry revision guards concurrent edits.
-- ATOMICITY: a single service-role RPC locks the action and entry, mutates assignments and audit together.
-- FAILURE_BEHAVIOR: invalid lifecycle, target, role, or revision aborts without partial writes.
-- SEARCH_PATH: fixed to public, pg_catalog. GRANTS: browser roles denied; service_role only.
-- Organizer roles and group_lead remain owned by action_organizers and leader_entry_id.

insert into public.action_field_role_catalog(code, label, description, sort_order)
values
  ('equipment_lead', 'Référent matériel', 'Préparation et suivi du matériel de l’action.', 60),
  ('weighing_lead', 'Référent pesée', 'Organisation et suivi de la pesée.', 70)
on conflict (code) do nothing;

alter table public.action_field_role_assignments
  alter column user_id drop not null,
  add column if not exists attendance_entry_id uuid references public.action_attendance_entries(id) on delete cascade;
alter table public.action_field_role_assignments drop constraint if exists action_field_role_assignments_target_check;
alter table public.action_field_role_assignments add constraint action_field_role_assignments_target_check
  check (user_id is not null or attendance_entry_id is not null);
create unique index if not exists action_field_role_assignments_entry_role_active_uidx
  on public.action_field_role_assignments(action_id, attendance_entry_id, role_code)
  where attendance_entry_id is not null and assignment_status = 'active';

update public.action_field_role_assignments legacy
   set assignment_status = 'revoked', updated_at = timezone('utc', now())
  from public.action_attendance_entries e
 where legacy.action_id = e.action_id and legacy.user_id = e.clerk_user_id
   and e.deleted_at is null and legacy.attendance_entry_id is null
   and exists (select 1 from public.action_field_role_assignments canonical
     where canonical.action_id = legacy.action_id and canonical.attendance_entry_id = e.id
       and canonical.role_code = legacy.role_code and canonical.assignment_status = 'active');

update public.action_field_role_assignments r set attendance_entry_id = e.id
  from public.action_attendance_entries e
 where r.action_id = e.action_id and r.user_id = e.clerk_user_id
   and e.deleted_at is null and r.attendance_entry_id is null;

-- Convert any previously planned leader assignments into the single team
-- leader relation before retiring the legacy duplicate role rows.
with promoted as (
  update public.action_attendance_teams t
     set leader_entry_id = candidate.entry_id, revision = revision + 1,
         updated_at = timezone('utc', now()), updated_by = 'system:field-role-convergence'
    from (
      select distinct on (m.team_id) m.team_id, m.entry_id
        from public.action_field_role_assignments r
        join public.action_attendance_entries e on e.action_id = r.action_id and e.clerk_user_id = r.user_id and e.deleted_at is null
        join public.action_attendance_team_members m on m.action_id = e.action_id and m.entry_id = e.id
        join public.action_attendance_teams current_team on current_team.id = m.team_id and current_team.leader_entry_id is null
       where r.role_code = 'group_lead' and r.assignment_status = 'active'
       order by m.team_id, r.created_at, m.entry_id
    ) candidate
   where t.id = candidate.team_id and t.leader_entry_id is null
  returning t.action_id, t.id, t.leader_entry_id
)
insert into public.action_attendance_team_audit(action_id, team_id, actor_id, request_id, operation, before_value, after_value)
select action_id, id, 'system:field-role-convergence', gen_random_uuid(), 'leader_set',
       jsonb_build_object('leader_entry_id', null), jsonb_build_object('leader_entry_id', leader_entry_id)
  from promoted;

update public.action_field_role_assignments
   set assignment_status = 'revoked', updated_at = timezone('utc', now())
 where role_code = 'group_lead' and assignment_status = 'active';

alter table public.action_attendance_entry_audit drop constraint if exists action_attendance_entry_audit_operation_check;
alter table public.action_attendance_entry_audit add constraint action_attendance_entry_audit_operation_check
  check (operation in ('add', 'rename', 'delete', 'link', 'mark', 'planned_slots_sync', 'structure_assign', 'category_set', 'category_set_many', 'field_roles_set'));

create or replace function public.reconcile_action_field_roles_for_entry()
returns trigger language plpgsql security definer set search_path = public, pg_catalog as $$
begin
  if new.clerk_user_id is not null and (tg_op = 'INSERT' or old.clerk_user_id is distinct from new.clerk_user_id) then
    update public.action_field_role_assignments legacy
       set assignment_status = 'revoked', updated_at = timezone('utc', now())
     where legacy.action_id = new.action_id and legacy.user_id = new.clerk_user_id
       and legacy.attendance_entry_id is null
       and exists (select 1 from public.action_field_role_assignments canonical
         where canonical.action_id = new.action_id and canonical.attendance_entry_id = new.id
           and canonical.role_code = legacy.role_code and canonical.assignment_status = 'active');
    update public.action_field_role_assignments set attendance_entry_id = new.id
     where action_id = new.action_id and user_id = new.clerk_user_id and attendance_entry_id is null;
  end if;
  return new;
end;
$$;
drop trigger if exists action_attendance_entries_reconcile_field_roles on public.action_attendance_entries;
create trigger action_attendance_entries_reconcile_field_roles after insert or update of clerk_user_id
  on public.action_attendance_entries for each row execute function public.reconcile_action_field_roles_for_entry();

create or replace function public.revoke_action_field_roles_for_deleted_entry()
returns trigger language plpgsql security definer set search_path = public, pg_catalog as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    update public.action_field_role_assignments
       set assignment_status = 'revoked', updated_at = timezone('utc', now())
     where action_id = new.action_id and attendance_entry_id = new.id and assignment_status = 'active';
  end if;
  return new;
end;
$$;
drop trigger if exists action_attendance_entries_revoke_field_roles on public.action_attendance_entries;
create trigger action_attendance_entries_revoke_field_roles after update of deleted_at
  on public.action_attendance_entries for each row execute function public.revoke_action_field_roles_for_deleted_entry();

create or replace function public.set_action_attendance_entry_field_roles(
  p_action_id uuid, p_entry_id uuid, p_expected_revision integer, p_role_codes text[],
  p_actor_clerk_id text, p_request_id uuid
) returns jsonb language plpgsql security definer set search_path = public, pg_catalog as $$
declare
  v_action public.actions;
  v_entry public.action_attendance_entries;
  v_codes text[] := coalesce(p_role_codes, '{}'::text[]);
  v_prior public.action_attendance_entry_audit;
  v_before jsonb;
  v_after jsonb;
begin
  if nullif(trim(p_actor_clerk_id), '') is null or p_request_id is null then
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
    where requested.code in ('group_lead', 'coorganizer', 'organizer_primary')
       or not exists (select 1 from public.action_field_role_catalog c where c.code = requested.code)) then
    raise exception 'action_field_role_code_invalid' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(role_code order by role_code), '[]'::jsonb) into v_before
    from public.action_field_role_assignments
   where action_id = p_action_id and attendance_entry_id = p_entry_id and assignment_status = 'active';
  update public.action_field_role_assignments
     set assignment_status = 'revoked', assigned_by_clerk_id = trim(p_actor_clerk_id), updated_at = timezone('utc', now())
   where action_id = p_action_id and attendance_entry_id = p_entry_id and not (role_code = any(v_codes));
  update public.action_field_role_assignments
     set assignment_status = 'active', assigned_by_clerk_id = trim(p_actor_clerk_id), updated_at = timezone('utc', now())
   where action_id = p_action_id and attendance_entry_id = p_entry_id and role_code = any(v_codes);
  -- Merge a prior account assignment into the canonical entry row only when an
  -- entry assignment for that role does not already exist. Keep one active row.
  update public.action_field_role_assignments legacy
     set assignment_status = 'revoked', updated_at = timezone('utc', now())
   where legacy.action_id = p_action_id and legacy.user_id = v_entry.clerk_user_id
     and legacy.attendance_entry_id is null and legacy.role_code = any(v_codes)
     and exists (select 1 from public.action_field_role_assignments canonical
       where canonical.action_id = p_action_id and canonical.attendance_entry_id = p_entry_id
         and canonical.role_code = legacy.role_code);
  update public.action_field_role_assignments legacy
     set attendance_entry_id = p_entry_id, assignment_status = 'active',
         assigned_by_clerk_id = trim(p_actor_clerk_id), updated_at = timezone('utc', now())
   where legacy.action_id = p_action_id and legacy.user_id = v_entry.clerk_user_id
     and legacy.attendance_entry_id is null and legacy.role_code = any(v_codes)
     and not exists (select 1 from public.action_field_role_assignments canonical
       where canonical.action_id = p_action_id and canonical.attendance_entry_id = p_entry_id
         and canonical.role_code = legacy.role_code);
  insert into public.action_field_role_assignments(action_id, user_id, attendance_entry_id, role_code, assignment_status, assigned_by_clerk_id)
  select p_action_id, v_entry.clerk_user_id, p_entry_id, requested.code, 'active', trim(p_actor_clerk_id)
    from unnest(v_codes) requested(code)
   where not exists (select 1 from public.action_field_role_assignments existing
     where existing.action_id = p_action_id and existing.role_code = requested.code
       and (existing.attendance_entry_id = p_entry_id or (v_entry.clerk_user_id is not null and existing.user_id = v_entry.clerk_user_id)));
  update public.action_attendance_entries set revision = revision + 1, updated_at = timezone('utc', now()), updated_by = trim(p_actor_clerk_id)
   where id = p_entry_id returning * into v_entry;
  select coalesce(jsonb_agg(role_code order by role_code), '[]'::jsonb) into v_after
    from public.action_field_role_assignments
   where action_id = p_action_id and attendance_entry_id = p_entry_id and assignment_status = 'active';
  insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
  values (p_action_id, p_entry_id, trim(p_actor_clerk_id), p_request_id, 'field_roles_set',
    jsonb_build_object('roles', v_before, 'revision', p_expected_revision),
    jsonb_build_object('roles', v_after, 'revision', v_entry.revision));
  return jsonb_build_object('entryId', p_entry_id, 'revision', v_entry.revision, 'roleCodes', v_after);
end;
$$;
revoke all on function public.set_action_attendance_entry_field_roles(uuid, uuid, integer, text[], text, uuid) from public, anon, authenticated;
grant execute on function public.set_action_attendance_entry_field_roles(uuid, uuid, integer, text[], text, uuid) to service_role;
revoke all on function public.reconcile_action_field_roles_for_entry() from public, anon, authenticated;
revoke all on function public.revoke_action_field_roles_for_deleted_entry() from public, anon, authenticated;
