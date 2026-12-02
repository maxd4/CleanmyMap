-- PURPOSE: represent forecast participants as stable, private, unknown attendance slots scoped to an organizing structure.
-- CALLER: action preparation_data changes synchronize slots in PostgreSQL; authorized application servers may move an entry between declared structures.
-- AUTHORIZATION_BOUNDARY: action managers are checked by the HTTP route; the assignment RPC is service_role-only and validates the declared structure key.
-- IDEMPOTENCY: slot keys are unique per action/structure/ordinal; sync is an upsert that reactivates only untouched forecast placeholders.
-- ATOMICITY: form write, forecast slots, assignment, revision and audit are transactional.
-- FAILURE_BEHAVIOR: invalid keys and stale revisions fail without changing entries; reductions only retire untouched placeholders.
-- SEARCH_PATH: SECURITY DEFINER functions pin search_path to pg_catalog, public.
-- GRANTS: no browser role may read/write registry tables or call RPCs; only service_role calls assignment RPC.

alter table public.action_attendance_entries
  add column planning_structure_key uuid,
  add column planning_slot_ordinal integer,
  add column is_planned_slot boolean not null default false,
  add constraint action_attendance_entries_planned_slot_check check (
    (planning_slot_ordinal is null or planning_slot_ordinal > 0)
    and (planning_slot_ordinal is null or planning_structure_key is not null)
  );

create unique index action_attendance_entries_planned_slot_unique
  on public.action_attendance_entries(action_id, planning_structure_key, planning_slot_ordinal)
  where planning_slot_ordinal is not null;

create or replace function public.preserve_identified_action_attendance_slot()
returns trigger
language plpgsql set search_path=pg_catalog,public as $$
begin
  if old.is_planned_slot and (
    (new.display_label is distinct from old.display_label)
    or (new.clerk_user_id is not null and old.clerk_user_id is null)
    or new.attendance_status is distinct from 'unknown'
    or new.planning_structure_key is distinct from old.planning_structure_key
  ) then
    new.is_planned_slot:=false;
  end if;
  return new;
end;
$$;

drop trigger if exists action_attendance_preserve_identified_slot on public.action_attendance_entries;
create trigger action_attendance_preserve_identified_slot
before update of display_label, clerk_user_id, attendance_status, planning_structure_key on public.action_attendance_entries
for each row execute function public.preserve_identified_action_attendance_slot();
revoke all on function public.preserve_identified_action_attendance_slot() from public,anon,authenticated,service_role;

alter table public.action_attendance_entries drop constraint action_attendance_entries_provenance_check;
alter table public.action_attendance_entries add constraint action_attendance_entries_provenance_check
  check (provenance in ('confirmed_registration', 'organizer_entry', 'organizer_link', 'planned_slot'));
alter table public.action_attendance_entry_audit drop constraint action_attendance_entry_audit_operation_check;
alter table public.action_attendance_entry_audit add constraint action_attendance_entry_audit_operation_check
  check (operation in ('add', 'rename', 'delete', 'link', 'mark', 'planned_slots_sync', 'structure_assign'));

create or replace function public.sync_action_attendance_planned_slot_group(
  p_action_id uuid,
  p_structure_key uuid,
  p_expected integer
)
returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  v_ordinal integer;
  v_entry public.action_attendance_entries%rowtype;
  v_before jsonb;
begin
  if p_expected is null or p_expected < 0 or p_expected > 10000 then
    raise exception 'planned_count_invalid' using errcode='22023';
  end if;
  for v_ordinal in 1..p_expected loop
    select * into v_entry from public.action_attendance_entries
    where action_id=p_action_id and planning_structure_key=p_structure_key and planning_slot_ordinal=v_ordinal
    for update;
    if not found then
      insert into public.action_attendance_entries(
        action_id, display_label, provenance, attendance_status, created_by, updated_by,
        planning_structure_key, planning_slot_ordinal, is_planned_slot
      ) values (
        p_action_id, 'Participant prévu '||v_ordinal, 'planned_slot', 'unknown',
        'system:planned-slots', 'system:planned-slots', p_structure_key, v_ordinal, true
      ) returning * into v_entry;
      insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
        values(p_action_id,v_entry.id,'system:planned-slots',gen_random_uuid(),'planned_slots_sync',null,to_jsonb(v_entry));
    elsif v_entry.deleted_at is not null and v_entry.is_planned_slot then
      v_before:=to_jsonb(v_entry);
      update public.action_attendance_entries set deleted_at=null, deleted_by=null,
        revision=revision+1, updated_at=now(), updated_by='system:planned-slots'
      where id=v_entry.id returning * into v_entry;
      insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
        values(p_action_id,v_entry.id,'system:planned-slots',gen_random_uuid(),'planned_slots_sync',v_before,to_jsonb(v_entry));
    end if;
  end loop;

  for v_entry in
    select * from public.action_attendance_entries
    where action_id=p_action_id and planning_structure_key=p_structure_key
      and planning_slot_ordinal>p_expected and is_planned_slot and deleted_at is null
    order by planning_slot_ordinal for update
  loop
    v_before:=to_jsonb(v_entry);
    update public.action_attendance_entries set deleted_at=now(), deleted_by='system:planned-slots',
      revision=revision+1, updated_at=now(), updated_by='system:planned-slots'
    where id=v_entry.id returning * into v_entry;
    insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
      values(p_action_id,v_entry.id,'system:planned-slots',gen_random_uuid(),'planned_slots_sync',v_before,to_jsonb(v_entry));
  end loop;
end;
$$;

create or replace function public.sync_action_attendance_planned_slots_from_action()
returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  v_relations jsonb;
  v_coorganizer jsonb;
  v_entry public.action_attendance_entries%rowtype;
  v_before jsonb;
  v_key uuid;
  v_expected integer;
  v_desired_keys uuid[] := array[
    '00000000-0000-4000-8000-000000000001'::uuid,
    '00000000-0000-4000-8000-000000000002'::uuid
  ];
begin
  v_relations:=coalesce(new.preparation_data->'organizationalRelations','{}'::jsonb);
  perform public.sync_action_attendance_planned_slot_group(
    new.id,
    '00000000-0000-4000-8000-000000000001'::uuid,
      case when v_relations->>'primaryExpectedParticipants' ~ '^[0-9]+$' and length(v_relations->>'primaryExpectedParticipants')<=5 then least((v_relations->>'primaryExpectedParticipants')::integer,10000) else 0 end
  );
  perform public.sync_action_attendance_planned_slot_group(
    new.id,
    '00000000-0000-4000-8000-000000000002'::uuid,
      case when v_relations->>'independentExpectedParticipants' ~ '^[0-9]+$' and length(v_relations->>'independentExpectedParticipants')<=5 then least((v_relations->>'independentExpectedParticipants')::integer,10000) else 0 end
  );
  if jsonb_typeof(v_relations->'coorganizers')='array' then
    for v_coorganizer in select value from jsonb_array_elements(v_relations->'coorganizers') loop
      if coalesce(v_coorganizer->>'structureKey','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
        continue;
      end if;
      v_key:=(v_coorganizer->>'structureKey')::uuid;
      if v_key=any(v_desired_keys) then continue; end if;
      v_desired_keys:=array_append(v_desired_keys,v_key);
      v_expected:=case when v_coorganizer->>'expectedParticipants' ~ '^[0-9]+$' and length(v_coorganizer->>'expectedParticipants')<=5 then least((v_coorganizer->>'expectedParticipants')::integer,10000) else 0 end;
      perform public.sync_action_attendance_planned_slot_group(new.id,v_key,v_expected);
    end loop;
  end if;

  for v_entry in
    select * from public.action_attendance_entries e
    where e.action_id=new.id and e.is_planned_slot and e.deleted_at is null
      and not (e.planning_structure_key=any(v_desired_keys))
    order by e.id for update
  loop
    v_before:=to_jsonb(v_entry);
    update public.action_attendance_entries set deleted_at=now(),deleted_by='system:planned-slots',
      revision=revision+1,updated_at=now(),updated_by='system:planned-slots'
    where id=v_entry.id returning * into v_entry;
    insert into public.action_attendance_entry_audit(action_id,entry_id,actor_id,request_id,operation,before_value,after_value)
      values(new.id,v_entry.id,'system:planned-slots',gen_random_uuid(),'planned_slots_sync',v_before,to_jsonb(v_entry));
  end loop;
  return new;
end;
$$;

revoke all on function public.sync_action_attendance_planned_slot_group(uuid,uuid,integer) from public,anon,authenticated,service_role;
revoke all on function public.sync_action_attendance_planned_slots_from_action() from public,anon,authenticated,service_role;
drop trigger if exists actions_sync_attendance_planned_slots on public.actions;
create trigger actions_sync_attendance_planned_slots
after insert or update of preparation_data on public.actions
for each row execute function public.sync_action_attendance_planned_slots_from_action();

create or replace function public.assign_action_attendance_structure(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_request_id uuid,
  p_entry_id uuid,
  p_expected_revision integer,
  p_structure_key uuid
)
returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  v_action public.actions%rowtype;
  v_entry public.action_attendance_entries%rowtype;
  v_before jsonb;
  v_result jsonb;
  v_existing_actor text;
  v_existing_operation text;
  v_is_valid boolean;
begin
  if p_actor_clerk_id is null or btrim(p_actor_clerk_id)='' or p_request_id is null or p_expected_revision is null then
    raise exception 'input_invalid' using errcode='22023';
  end if;
  select * into v_action from public.actions where id=p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode='P0002'; end if;
  select after_value,actor_id,operation into v_result,v_existing_actor,v_existing_operation
  from public.action_attendance_entry_audit where action_id=p_action_id and request_id=p_request_id;
  if found then
    if v_existing_actor<>p_actor_clerk_id or v_existing_operation<>'structure_assign' then raise exception 'idempotency_key_reused' using errcode='22023'; end if;
    return v_result;
  end if;
  select * into v_entry from public.action_attendance_entries where action_id=p_action_id and id=p_entry_id for update;
  if not found or v_entry.deleted_at is not null then raise exception 'entry_not_found' using errcode='P0002'; end if;
  if v_entry.revision<>p_expected_revision then raise exception 'revision_conflict' using errcode='40001'; end if;
  if p_structure_key is not null then
    v_is_valid:=p_structure_key in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000002'::uuid)
      or exists(select 1 from jsonb_array_elements(case
        when jsonb_typeof(v_action.preparation_data #> '{organizationalRelations,coorganizers}')='array'
          then v_action.preparation_data #> '{organizationalRelations,coorganizers}'
        else '[]'::jsonb end) s
        where s->>'structureKey'=p_structure_key::text and nullif(btrim(s->>'name'),'') is not null);
    if not coalesce(v_is_valid,false) then raise exception 'structure_not_declared' using errcode='22023'; end if;
  end if;
  v_before:=to_jsonb(v_entry);
  update public.action_attendance_entries set planning_structure_key=p_structure_key,
    planning_slot_ordinal=null,is_planned_slot=false,revision=revision+1,updated_at=now(),updated_by=p_actor_clerk_id
  where id=p_entry_id returning * into v_entry;
  v_result:=to_jsonb(v_entry);
  insert into public.action_attendance_entry_audit(action_id,entry_id,actor_id,request_id,operation,before_value,after_value)
    values(p_action_id,p_entry_id,p_actor_clerk_id,p_request_id,'structure_assign',v_before,v_result);
  return v_result;
end;
$$;

revoke all on function public.assign_action_attendance_structure(uuid,text,uuid,uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.assign_action_attendance_structure(uuid,text,uuid,uuid,integer,uuid) to service_role;
