-- PURPOSE: allow a confirmed zero-team plan while retaining action attendance entries.
-- CALLER: authorized server attendance-registry flow after preview confirmation.
-- AUTHORIZATION_BOUNDARY: SECURITY DEFINER RPC remains service_role-only.
-- IDEMPOTENCY: the action/request audit key returns the original result on retry.
-- ATOMICITY: action lock, revision checks, team changes and audit share one transaction.
-- FAILURE_BEHAVIOR: invalid counts and stale revisions abort without partial state.
-- SEARCH_PATH: fixed to pg_catalog, public. GRANTS: service_role only.

create or replace function public.mutate_action_attendance_team_composition(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_request_id uuid,
  p_operation text,
  p_team_id uuid,
  p_expected_revisions jsonb,
  p_payload jsonb
)
returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  v_action public.actions%rowtype;
  v_relations jsonb;
  v_expected_revisions jsonb:=coalesce(p_expected_revisions,'[]'::jsonb);
  v_existing_actor text;
  v_existing_operation text;
  v_result jsonb;
  v_before jsonb;
  v_after jsonb;
  v_structure_key uuid;
  v_count integer;
  v_team_count integer;
  v_entry_count integer;
  v_index integer;
  v_team_ordinal integer;
  v_team_id uuid;
  v_team_ids uuid[]:='{}'::uuid[];
  v_touched_team_ids uuid[]:='{}'::uuid[];
  v_changed_team_ids uuid[]:='{}'::uuid[];
  v_entry public.action_attendance_entries%rowtype;
  v_before_entry jsonb;
  v_name text;
  v_base_name text;
  v_total integer;
  v_assigned integer:=0;
  v_remainder integer;
  v_first_group integer;
  v_target_team uuid;
  v_current_team uuid;
  v_item record;
  v_team record;
  v_slot public.action_attendance_entries%rowtype;
begin
  if nullif(btrim(p_actor_clerk_id),'') is null or p_request_id is null
    or p_operation not in ('member_add','auto_distribute')
    or jsonb_typeof(coalesce(p_payload,'{}'::jsonb))<>'object'
    or jsonb_typeof(v_expected_revisions)<>'array' or jsonb_array_length(v_expected_revisions)>1000 then
    raise exception 'input_invalid' using errcode='22023';
  end if;
  select * into v_action from public.actions where id=p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode='P0002'; end if;
  select after_value,actor_id,operation into v_result,v_existing_actor,v_existing_operation from public.action_attendance_team_audit where action_id=p_action_id and request_id=p_request_id;
  if found then
    if v_existing_actor<>p_actor_clerk_id or v_existing_operation<>p_operation then raise exception 'idempotency_key_reused' using errcode='22023'; end if;
    return v_result;
  end if;
  v_relations:=public.ensure_action_primary_expected_participants(coalesce(v_action.preparation_data->'organizationalRelations','{}'::jsonb),v_action.volunteers_count);
  v_structure_key:=nullif(p_payload->>'structureKey','')::uuid;

  if p_operation='member_add' then
    v_name:=btrim(regexp_replace(normalize(coalesce(p_payload->>'displayLabel',''),NFC),'[[:space:]]+',' ','g'));
    if length(v_name) not between 1 and 160 or v_structure_key is null then raise exception 'input_invalid' using errcode='22023'; end if;
    if p_team_id is not null then
      perform 1 from public.action_attendance_teams t where t.action_id=p_action_id and t.id=p_team_id for update;
      if not found then raise exception 'team_not_found' using errcode='P0002'; end if;
    end if;
    if v_structure_key not in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000002'::uuid)
      and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(v_relations->'coorganizers')='array' then v_relations->'coorganizers' else '[]'::jsonb end) c where c->>'structureKey'=v_structure_key::text and nullif(btrim(c->>'name'),'') is not null) then
      raise exception 'structure_not_declared' using errcode='22023';
    end if;
    v_count:=case when v_structure_key='00000000-0000-4000-8000-000000000001'::uuid then (v_relations->>'primaryExpectedParticipants')::integer
      when v_structure_key='00000000-0000-4000-8000-000000000002'::uuid then coalesce((v_relations->>'independentExpectedParticipants')::integer,0)
      else (select (c->>'expectedParticipants')::integer from jsonb_array_elements(v_relations->'coorganizers') c where c->>'structureKey'=v_structure_key::text) end;
    if v_count>=10000 then raise exception 'participant_count_invalid' using errcode='22023'; end if;
    v_relations:=public.adjust_action_expected_participant_count(v_relations,v_structure_key,1);
    v_total:=public.action_organizational_participant_total(v_relations);
    update public.actions set preparation_data=jsonb_set(coalesce(preparation_data,'{}'::jsonb),'{organizationalRelations}',v_relations,true),volunteers_count=v_total where id=p_action_id;
    select * into v_slot from public.action_attendance_entries where action_id=p_action_id and planning_structure_key=v_structure_key and planning_slot_ordinal=v_count+1 and is_planned_slot and deleted_at is null for update;
    if not found then raise exception 'planned_slot_missing' using errcode='P0001'; end if;
    v_before_entry:=to_jsonb(v_slot);
    update public.action_attendance_entries set display_label=v_name,clerk_user_id=nullif(p_payload->>'clerkUserId',''),provenance=case when nullif(p_payload->>'clerkUserId','') is null then 'organizer_entry' else 'organizer_link' end,revision=revision+1,updated_at=now(),updated_by=p_actor_clerk_id where id=v_slot.id returning * into v_slot;
    insert into public.action_attendance_entry_audit(action_id,entry_id,actor_id,request_id,operation,before_value,after_value)
      values(p_action_id,v_slot.id,p_actor_clerk_id,p_request_id,'add',v_before_entry,to_jsonb(v_slot));
    if p_team_id is not null then
      insert into public.action_attendance_team_members(action_id,entry_id,team_id,created_by,updated_by)
        values(p_action_id,v_slot.id,p_team_id,p_actor_clerk_id,p_actor_clerk_id);
      update public.action_attendance_teams set revision=revision+1,updated_by=p_actor_clerk_id,updated_at=now() where action_id=p_action_id and id=p_team_id;
    end if;
    v_result:=jsonb_build_object('actionId',p_action_id,'entry',to_jsonb(v_slot),'teams',public.action_attendance_team_snapshot(p_action_id,case when p_team_id is null then '{}'::uuid[] else array[p_team_id] end),'alreadyProcessed',false);
    insert into public.action_attendance_team_audit(action_id,team_id,actor_id,request_id,operation,before_value,after_value)
      values(p_action_id,p_team_id,p_actor_clerk_id,p_request_id,'member_add','[]'::jsonb,v_result);
    return v_result;
  end if;

  if coalesce(p_payload->>'teamCount','') !~ '^[0-9]{1,5}$' then raise exception 'team_count_invalid' using errcode='22023'; end if;
  v_team_count:=(p_payload->>'teamCount')::integer;
  v_relations:=public.set_action_expected_team_count(v_relations,v_team_count);
  v_total:=public.action_organizational_participant_total(v_relations);
  update public.actions set preparation_data=jsonb_set(coalesce(preparation_data,'{}'::jsonb),'{organizationalRelations}',v_relations,true),volunteers_count=v_total where id=p_action_id;

  select count(*)::integer into v_entry_count from public.action_attendance_entries where action_id=p_action_id and deleted_at is null;
  if (v_entry_count=0 and v_team_count<>0) or (v_entry_count>0 and v_team_count>v_entry_count) then
    raise exception 'team_count_out_of_range' using errcode='22023';
  end if;
  select coalesce(array_agg(t.id order by t.id),'{}'::uuid[]) into v_touched_team_ids from public.action_attendance_teams t where t.action_id=p_action_id;
  for v_team in select id,revision from public.action_attendance_teams where action_id=p_action_id and id=any(v_touched_team_ids) order by id for update loop
    if not exists(select 1 from jsonb_array_elements(v_expected_revisions) r where r->>'teamId'=v_team.id::text and r->>'revision' ~ '^[0-9]+$' and (r->>'revision')::integer=v_team.revision) then
      raise exception 'revision_conflict' using errcode='40001';
    end if;
  end loop;
  v_before:=public.action_attendance_team_snapshot(p_action_id,v_touched_team_ids);
  if v_team_count=0 then
    delete from public.action_attendance_teams where action_id=p_action_id;
    v_result:=jsonb_build_object('actionId',p_action_id,'teams','[]'::jsonb,'alreadyProcessed',false);
    insert into public.action_attendance_team_audit(action_id,team_id,actor_id,request_id,operation,before_value,after_value)
      values(p_action_id,null,p_actor_clerk_id,p_request_id,'auto_distribute',v_before,v_result);
    return v_result;
  end if;
  -- The confirmed global plan absorbs teams created by the former per-origin model.
  update public.action_attendance_teams
    set planning_structure_key=null,planning_team_ordinal=null,revision=revision+1,updated_by=p_actor_clerk_id,updated_at=now()
    where action_id=p_action_id and (planning_structure_key is not null or planning_team_ordinal is not null);
  v_team_ids:='{}'::uuid[];
  v_base_name:='Équipe';
  for v_team_ordinal in 1..v_team_count loop
    select id into v_team_id from public.action_attendance_teams where action_id=p_action_id and planning_structure_key is null and planning_team_ordinal=v_team_ordinal for update;
    if not found then
      select id into v_team_id from public.action_attendance_teams where action_id=p_action_id and planning_structure_key is null and planning_team_ordinal is null and not (id=any(v_team_ids)) order by created_at,id limit 1 for update;
      if found then
        update public.action_attendance_teams set planning_team_ordinal=v_team_ordinal where action_id=p_action_id and id=v_team_id;
      else
        v_name:=v_base_name||' '||v_team_ordinal;
        if exists(select 1 from public.action_attendance_teams where action_id=p_action_id and normalized_name=lower(btrim(regexp_replace(normalize(v_name,NFC),'[[:space:]]+',' ','g')))) then
          v_name:=left(v_base_name,45)||' '||v_team_ordinal||' ('||substr(md5(p_action_id::text||v_team_ordinal::text),1,6)||')';
        end if;
        insert into public.action_attendance_teams(action_id,name,planning_structure_key,planning_team_ordinal,created_by,updated_by)
          values(p_action_id,v_name,null,v_team_ordinal,p_actor_clerk_id,p_actor_clerk_id) returning id into v_team_id;
      end if;
    end if;
    v_team_ids:=array_append(v_team_ids,v_team_id);
  end loop;
  v_touched_team_ids:=array(select distinct x from unnest(v_touched_team_ids||v_team_ids) x order by x);

  v_remainder:=v_entry_count%v_team_count;
  v_first_group:=(v_entry_count/v_team_count+1)*v_remainder;
  v_index:=0;
  for v_entry in
    with ordered_entries as (
      select id,
        row_number() over (partition by coalesce(planning_structure_key,'00000000-0000-4000-8000-000000000002'::uuid) order by planning_slot_ordinal nulls last,created_at,id) as origin_ordinal,
        coalesce(planning_structure_key,'00000000-0000-4000-8000-000000000002'::uuid) as origin_key
      from public.action_attendance_entries where action_id=p_action_id and deleted_at is null
    )
    select e.* from public.action_attendance_entries e join ordered_entries o on o.id=e.id
      where e.action_id=p_action_id and e.deleted_at is null order by o.origin_ordinal,o.origin_key,e.created_at,e.id for update of e
  loop
    v_index:=v_index+1;
    if v_index<=v_first_group then v_team_ordinal:=ceil(v_index::numeric/(v_entry_count/v_team_count+1))::integer;
    else v_team_ordinal:=v_remainder+ceil((v_index-v_first_group)::numeric/(v_entry_count/v_team_count))::integer;
    end if;
    v_target_team:=v_team_ids[v_team_ordinal];
    select team_id into v_current_team from public.action_attendance_team_members where action_id=p_action_id and entry_id=v_entry.id for update;
    if v_current_team is distinct from v_target_team then
      if v_current_team is not null then
        delete from public.action_attendance_team_members where action_id=p_action_id and entry_id=v_entry.id;
        v_changed_team_ids:=array_append(v_changed_team_ids,v_current_team);
        update public.action_attendance_teams set leader_entry_id=case when leader_entry_id=v_entry.id then null else leader_entry_id end where action_id=p_action_id and id=v_current_team;
      end if;
      insert into public.action_attendance_team_members(action_id,entry_id,team_id,created_by,updated_by)
        values(p_action_id,v_entry.id,v_target_team,p_actor_clerk_id,p_actor_clerk_id);
      v_changed_team_ids:=array_append(v_changed_team_ids,v_target_team);
    end if;
  end loop;
  v_changed_team_ids:=array(select distinct x from unnest(v_changed_team_ids) x order by x);
  update public.action_attendance_teams set revision=revision+1,updated_by=p_actor_clerk_id,updated_at=now()
    where action_id=p_action_id and id=any(v_changed_team_ids);
  for v_team in select id from public.action_attendance_teams where action_id=p_action_id and planning_structure_key is null and (planning_team_ordinal>v_team_count or planning_team_ordinal is null) for update loop
    if not exists(select 1 from public.action_attendance_team_members where action_id=p_action_id and team_id=v_team.id) then
      delete from public.action_attendance_teams where action_id=p_action_id and id=v_team.id;
    end if;
  end loop;
  select coalesce(array_agg(t.id order by t.id),'{}'::uuid[]) into v_touched_team_ids
     from public.action_attendance_teams t where t.action_id=p_action_id and (t.id=any(v_touched_team_ids) or (t.planning_structure_key is null and t.planning_team_ordinal is not null));
  v_after:=public.action_attendance_team_snapshot(p_action_id,v_touched_team_ids);
  v_result:=jsonb_build_object('actionId',p_action_id,'teams',v_after,'alreadyProcessed',false);
  insert into public.action_attendance_team_audit(action_id,team_id,actor_id,request_id,operation,before_value,after_value)
    values(p_action_id,null,p_actor_clerk_id,p_request_id,'auto_distribute',v_before,v_result);
  return v_result;
end;
$$;

revoke all on function public.mutate_action_attendance_team_composition(uuid,text,uuid,text,uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.mutate_action_attendance_team_composition(uuid,text,uuid,text,uuid,jsonb,jsonb) to service_role;
