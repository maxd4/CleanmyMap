-- PURPOSE: retain forecast slots after an organizer explicitly assigns a demographic category.
-- CALLER: the existing action preparation_data trigger; no new client or RPC entry point.
-- AUTHORIZATION_BOUNDARY: SECURITY DEFINER trigger functions remain non-executable by API roles.
-- IDEMPOTENCY: repeated action updates keep stable slot IDs and use existing revision/audit behavior.
-- ATOMICITY: a preparation_data update, slot reconciliation, and audit records share the action transaction.
-- FAILURE_BEHAVIOR: invalid forecasts abort the originating action update as before.
-- SEARCH_PATH: pinned to pg_catalog, public.
-- GRANTS: trigger-only functions stay revoked from public, anon, authenticated, and service_role.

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
      and demographic_category_source is distinct from 'organizer'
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
      and e.demographic_category_source is distinct from 'organizer'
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
