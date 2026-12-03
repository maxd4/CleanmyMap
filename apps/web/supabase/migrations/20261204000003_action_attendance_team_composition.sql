-- PURPOSE: persist one global team plan and keep composition, forecast counts, and the private roster atomic.
-- CALLER: authorized action managers use the private attendance API; all mutation RPCs are service_role-only.
-- AUTHORIZATION_BOUNDARY: HTTP reuses action management authorization; RPCs lock and validate the action and all referenced rows.
-- IDEMPOTENCY: action-scoped request IDs are bound to actor and operation in existing private audit tables.
-- ATOMICITY: a participant addition, structure count update, planned-slot projection, team membership and audit share one transaction.
-- FAILURE_BEHAVIOR: invalid forecasts, cross-action references, stale revisions, or count overflow roll back without deleting people.
-- SEARCH_PATH: SECURITY DEFINER functions pin search_path to pg_catalog, public.
-- GRANTS: no browser role may inspect private tables or invoke these RPCs; only service_role may execute mutations.

alter table public.action_attendance_teams
  add column planning_structure_key uuid,
  add column planning_team_ordinal integer,
  drop constraint if exists action_attendance_teams_planned_ordinal_check;
alter table public.action_attendance_teams
  add constraint action_attendance_teams_planned_ordinal_check check (
    (planning_team_ordinal is null or planning_team_ordinal > 0)
  );

create unique index action_attendance_teams_planned_ordinal_unique
  on public.action_attendance_teams(action_id, coalesce(planning_structure_key,'00000000-0000-4000-8000-000000000003'::uuid), planning_team_ordinal)
  where planning_team_ordinal is not null;

alter table public.action_attendance_team_audit drop constraint action_attendance_team_audit_operation_check;
alter table public.action_attendance_team_audit add constraint action_attendance_team_audit_operation_check
  check (operation in ('team_create', 'team_rename', 'team_delete', 'member_assign', 'leader_set', 'member_removed_with_entry', 'member_assign_many', 'member_add', 'auto_distribute'));

create or replace function public.ensure_action_primary_expected_participants(
  p_relations jsonb,
  p_legacy_total integer
)
returns jsonb
language plpgsql immutable set search_path=pg_catalog,public as $$
declare
  v_relations jsonb:=coalesce(p_relations,'{}'::jsonb);
  v_independent integer:=0;
  v_coorganizer_total integer:=0;
  v_primary integer;
begin
  if v_relations->>'primaryExpectedParticipants' ~ '^[0-9]{1,5}$' then
    return v_relations;
  end if;
  if v_relations->>'independentExpectedParticipants' ~ '^[0-9]{1,5}$' then
    v_independent:=least((v_relations->>'independentExpectedParticipants')::integer,10000);
  end if;
  if jsonb_typeof(v_relations->'coorganizers')='array' then
    select coalesce(sum(case when x->>'expectedParticipants' ~ '^[0-9]{1,5}$' then least((x->>'expectedParticipants')::integer,10000) else 0 end),0)::integer
      into v_coorganizer_total from jsonb_array_elements(v_relations->'coorganizers') x;
  end if;
  v_primary:=greatest(0,coalesce(p_legacy_total,0)-v_independent-v_coorganizer_total);
  if v_primary>10000 then raise exception 'participant_count_overflow' using errcode='22023'; end if;
  return jsonb_set(v_relations,'{primaryExpectedParticipants}',to_jsonb(v_primary),true);
end;
$$;

create or replace function public.adjust_action_expected_participant_count(
  p_relations jsonb,
  p_structure_key uuid,
  p_delta integer
)
returns jsonb
language plpgsql immutable set search_path=pg_catalog,public as $$
declare
  v_relations jsonb:=coalesce(p_relations,'{}'::jsonb);
  v_current integer;
  v_next integer;
  v_index integer;
  v_item jsonb;
  v_key constant uuid:='00000000-0000-4000-8000-000000000001'::uuid;
  v_independent constant uuid:='00000000-0000-4000-8000-000000000002'::uuid;
begin
  if p_delta not in (-1,1) then raise exception 'participant_delta_invalid' using errcode='22023'; end if;
  if p_structure_key=v_key then
    v_current:=case when v_relations->>'primaryExpectedParticipants' ~ '^[0-9]{1,5}$' then (v_relations->>'primaryExpectedParticipants')::integer else 0 end;
    v_next:=v_current+p_delta;
    if v_next not between 0 and 10000 then raise exception 'participant_count_invalid' using errcode='22023'; end if;
    return jsonb_set(v_relations,'{primaryExpectedParticipants}',to_jsonb(v_next),true);
  elsif p_structure_key=v_independent then
    v_current:=case when v_relations->>'independentExpectedParticipants' ~ '^[0-9]{1,5}$' then (v_relations->>'independentExpectedParticipants')::integer else 0 end;
    v_next:=v_current+p_delta;
    if v_next not between 0 and 10000 then raise exception 'participant_count_invalid' using errcode='22023'; end if;
    return jsonb_set(v_relations,'{independentExpectedParticipants}',to_jsonb(v_next),true);
  end if;
  if jsonb_typeof(v_relations->'coorganizers')<>'array' then raise exception 'structure_not_declared' using errcode='22023'; end if;
  for v_index in 0..jsonb_array_length(v_relations->'coorganizers')-1 loop
    v_item:=v_relations->'coorganizers'->v_index;
    if v_item->>'structureKey'=p_structure_key::text and nullif(btrim(v_item->>'name'),'') is not null then
      v_current:=case when v_item->>'expectedParticipants' ~ '^[0-9]{1,5}$' then (v_item->>'expectedParticipants')::integer else 0 end;
      v_next:=v_current+p_delta;
      if v_next not between 0 and 10000 then raise exception 'participant_count_invalid' using errcode='22023'; end if;
      return jsonb_set(v_relations,array['coorganizers',v_index::text,'expectedParticipants'],to_jsonb(v_next),true);
    end if;
  end loop;
  raise exception 'structure_not_declared' using errcode='22023';
end;
$$;

create or replace function public.set_action_expected_team_count(
  p_relations jsonb,
  p_team_count integer
)
returns jsonb
language plpgsql immutable set search_path=pg_catalog,public as $$
declare
  v_relations jsonb:=coalesce(p_relations,'{}'::jsonb);
begin
  if p_team_count is null or p_team_count not between 0 and 10000 then raise exception 'team_count_invalid' using errcode='22023'; end if;
  return jsonb_set(v_relations,'{expectedTeamCount}',to_jsonb(p_team_count),true);
end;
$$;

create or replace function public.action_organizational_participant_total(p_relations jsonb)
returns integer
language plpgsql immutable set search_path=pg_catalog,public as $$
declare
  v_total integer:=0;
  v_item jsonb;
begin
  if coalesce(p_relations->>'primaryExpectedParticipants','') !~ '^[0-9]{1,5}$'
    or coalesce(p_relations->>'independentExpectedParticipants','0') !~ '^[0-9]{1,5}$' then
    raise exception 'participant_count_invalid' using errcode='22023';
  end if;
  v_total:=(p_relations->>'primaryExpectedParticipants')::integer+(p_relations->>'independentExpectedParticipants')::integer;
  if jsonb_typeof(p_relations->'coorganizers')='array' then
    for v_item in select value from jsonb_array_elements(p_relations->'coorganizers') loop
      if coalesce(v_item->>'expectedParticipants','') !~ '^[0-9]{1,5}$' then raise exception 'participant_count_invalid' using errcode='22023'; end if;
      v_total:=v_total+(v_item->>'expectedParticipants')::integer;
    end loop;
  end if;
  if v_total>10000 then raise exception 'participant_count_overflow' using errcode='22023'; end if;
  return v_total;
end;
$$;

create or replace function public.create_action_attendance_team_for_structure(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_request_id uuid,
  p_team_name text,
  p_structure_key uuid
)
returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  v_action public.actions%rowtype;
  v_name text;
  v_team_id uuid;
  v_existing_actor text;
  v_existing_operation text;
  v_result jsonb;
begin
  if nullif(btrim(p_actor_clerk_id),'') is null or p_request_id is null or p_team_name is null then raise exception 'input_invalid' using errcode='22023'; end if;
  select * into v_action from public.actions where id=p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode='P0002'; end if;
  select after_value,actor_id,operation into v_result,v_existing_actor,v_existing_operation from public.action_attendance_team_audit where action_id=p_action_id and request_id=p_request_id;
  if found then
    if v_existing_actor<>p_actor_clerk_id or v_existing_operation<>'team_create' then raise exception 'idempotency_key_reused' using errcode='22023'; end if;
    return v_result;
  end if;
  if p_structure_key is not null and p_structure_key not in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000002'::uuid)
    and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(v_action.preparation_data #> '{organizationalRelations,coorganizers}')='array' then v_action.preparation_data #> '{organizationalRelations,coorganizers}' else '[]'::jsonb end) c where c->>'structureKey'=p_structure_key::text and nullif(btrim(c->>'name'),'') is not null) then
    raise exception 'structure_not_declared' using errcode='22023';
  end if;
  v_name:=btrim(regexp_replace(normalize(p_team_name,NFC),'[[:space:]]+',' ','g'));
  if length(v_name) not between 1 and 80 then raise exception 'team_name_invalid' using errcode='22023'; end if;
  insert into public.action_attendance_teams(action_id,name,planning_structure_key,created_by,updated_by)
    values(p_action_id,v_name,p_structure_key,p_actor_clerk_id,p_actor_clerk_id) returning id into v_team_id;
  v_result:=jsonb_build_object('actionId',p_action_id,'teams',public.action_attendance_team_snapshot(p_action_id,array[v_team_id]),'alreadyProcessed',false);
  insert into public.action_attendance_team_audit(action_id,team_id,actor_id,request_id,operation,before_value,after_value)
    values(p_action_id,v_team_id,p_actor_clerk_id,p_request_id,'team_create','[]'::jsonb,v_result);
  return v_result;
end;
$$;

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
  if (v_entry_count=0 and v_team_count<>0) or (v_entry_count>0 and (v_team_count<1 or v_team_count>v_entry_count)) then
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

create or replace function public.assign_action_attendance_structure_with_count_sync(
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
  v_actor text;
  v_operation text;
  v_relations jsonb;
  v_source uuid;
  v_target uuid:=coalesce(p_structure_key,'00000000-0000-4000-8000-000000000002'::uuid);
  v_total integer;
  v_target_count integer;
  v_forecast public.action_attendance_entries%rowtype;
  v_forecast_before jsonb;
begin
  if nullif(btrim(p_actor_clerk_id),'') is null or p_request_id is null or p_expected_revision is null then raise exception 'input_invalid' using errcode='22023'; end if;
  select * into v_action from public.actions where id=p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode='P0002'; end if;
  select after_value,actor_id,operation into v_result,v_actor,v_operation from public.action_attendance_entry_audit where action_id=p_action_id and request_id=p_request_id;
  if found then
    if v_actor<>p_actor_clerk_id or v_operation<>'structure_assign' then raise exception 'idempotency_key_reused' using errcode='22023'; end if;
    return v_result;
  end if;
  select * into v_entry from public.action_attendance_entries where action_id=p_action_id and id=p_entry_id for update;
  if not found or v_entry.deleted_at is not null then raise exception 'entry_not_found' using errcode='P0002'; end if;
  if v_entry.revision<>p_expected_revision then raise exception 'revision_conflict' using errcode='40001'; end if;
  -- Legacy entries without a structure are counted with the primary organizer's forecast.
  v_source:=coalesce(v_entry.planning_structure_key,case when v_action.organizer_type='spontaneous' then '00000000-0000-4000-8000-000000000002'::uuid else '00000000-0000-4000-8000-000000000001'::uuid end);
  if v_target not in ('00000000-0000-4000-8000-000000000001'::uuid,'00000000-0000-4000-8000-000000000002'::uuid)
    and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(v_action.preparation_data #> '{organizationalRelations,coorganizers}')='array' then v_action.preparation_data #> '{organizationalRelations,coorganizers}' else '[]'::jsonb end) s where s->>'structureKey'=v_target::text and nullif(btrim(s->>'name'),'') is not null) then
    raise exception 'structure_not_declared' using errcode='22023';
  end if;
  v_before:=to_jsonb(v_entry);
  if v_source is distinct from v_target then
    v_relations:=public.ensure_action_primary_expected_participants(coalesce(v_action.preparation_data->'organizationalRelations','{}'::jsonb),v_action.volunteers_count);
    v_relations:=public.adjust_action_expected_participant_count(v_relations,v_source,-1);
    v_relations:=public.adjust_action_expected_participant_count(v_relations,v_target,1);
    v_target_count:=case when v_target='00000000-0000-4000-8000-000000000001'::uuid then (v_relations->>'primaryExpectedParticipants')::integer
      when v_target='00000000-0000-4000-8000-000000000002'::uuid then coalesce((v_relations->>'independentExpectedParticipants')::integer,0)
      else (select (s->>'expectedParticipants')::integer from jsonb_array_elements(v_relations->'coorganizers') s where s->>'structureKey'=v_target::text) end;
    v_total:=public.action_organizational_participant_total(v_relations);
    update public.action_attendance_entries set planning_structure_key=v_target,planning_slot_ordinal=null,is_planned_slot=false,revision=revision+1,updated_at=now(),updated_by=p_actor_clerk_id where id=p_entry_id returning * into v_entry;
    update public.actions set preparation_data=jsonb_set(coalesce(preparation_data,'{}'::jsonb),'{organizationalRelations}',v_relations,true),volunteers_count=v_total where id=p_action_id;
    select * into v_forecast from public.action_attendance_entries where action_id=p_action_id and planning_structure_key=v_target and planning_slot_ordinal=v_target_count and is_planned_slot and deleted_at is null for update;
    if found then
      v_forecast_before:=to_jsonb(v_forecast);
      update public.action_attendance_entries set deleted_at=now(),deleted_by='system:structure-assignment',revision=revision+1,updated_at=now(),updated_by='system:structure-assignment' where id=v_forecast.id returning * into v_forecast;
      insert into public.action_attendance_entry_audit(action_id,entry_id,actor_id,request_id,operation,before_value,after_value)
        values(p_action_id,v_forecast.id,'system:structure-assignment',gen_random_uuid(),'planned_slots_sync',v_forecast_before,to_jsonb(v_forecast));
    end if;
  end if;
  v_result:=to_jsonb(v_entry);
  insert into public.action_attendance_entry_audit(action_id,entry_id,actor_id,request_id,operation,before_value,after_value)
    values(p_action_id,p_entry_id,p_actor_clerk_id,p_request_id,'structure_assign',v_before,v_result);
  return v_result;
end;
$$;

revoke all on function public.ensure_action_primary_expected_participants(jsonb,integer) from public,anon,authenticated,service_role;
revoke all on function public.adjust_action_expected_participant_count(jsonb,uuid,integer) from public,anon,authenticated,service_role;
revoke all on function public.set_action_expected_team_count(jsonb,integer) from public,anon,authenticated,service_role;
revoke all on function public.action_organizational_participant_total(jsonb) from public,anon,authenticated,service_role;
revoke all on function public.create_action_attendance_team_for_structure(uuid,text,uuid,text,uuid) from public,anon,authenticated;
revoke all on function public.mutate_action_attendance_team_composition(uuid,text,uuid,text,uuid,jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.assign_action_attendance_structure_with_count_sync(uuid,text,uuid,uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.create_action_attendance_team_for_structure(uuid,text,uuid,text,uuid) to service_role;
grant execute on function public.mutate_action_attendance_team_composition(uuid,text,uuid,text,uuid,jsonb,jsonb) to service_role;
grant execute on function public.assign_action_attendance_structure_with_count_sync(uuid,text,uuid,uuid,integer,uuid) to service_role;
