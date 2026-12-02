-- PURPOSE: apply multi-person and balanced team assignment as one revision-checked mutation.
-- CALLER: authorized action managers use the private attendance API.
-- AUTHORIZATION_BOUNDARY: application AuthN/AuthZ remains authoritative; SQL grants the RPC only to service_role and revalidates every action, team and entry reference.
-- IDEMPOTENCY: action-scoped request UUID is bound to the actor and operation in team audit.
-- ATOMICITY: all member moves, leader release, team revisions and before/after audit commit together.
-- FAILURE_BEHAVIOR: invalid members/teams fail; any stale affected team revision aborts the whole batch with SQLSTATE 40001.
-- SEARCH_PATH: SECURITY DEFINER pins search_path to pg_catalog, public.
-- GRANTS: service_role only; no browser role may invoke the function or access registry tables.

alter table public.action_attendance_team_audit drop constraint action_attendance_team_audit_operation_check;
alter table public.action_attendance_team_audit add constraint action_attendance_team_audit_operation_check
  check (operation in ('team_create', 'team_rename', 'team_delete', 'member_assign', 'member_assign_many', 'leader_set', 'member_removed_with_entry'));

create or replace function public.mutate_action_attendance_team_batch(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_request_id uuid,
  p_assignments jsonb,
  p_expected_revisions jsonb
)
returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  v_actor text;
  v_operation text;
  v_result jsonb;
  v_before jsonb;
  v_after jsonb;
  v_team_ids uuid[] := '{}'::uuid[];
  v_changed_team_ids uuid[] := '{}'::uuid[];
  v_entry public.action_attendance_entries%rowtype;
  v_source_team_id uuid;
  v_target_team_id uuid;
  v_item record;
  v_team record;
  v_expected_revisions jsonb:=coalesce(p_expected_revisions,'[]'::jsonb);
begin
  if p_actor_clerk_id is null or btrim(p_actor_clerk_id)='' or p_request_id is null or p_assignments is null
    or jsonb_typeof(p_assignments)<>'array' or jsonb_array_length(p_assignments) not between 1 and 500
    or jsonb_typeof(v_expected_revisions)<>'array' or jsonb_array_length(v_expected_revisions)>1000 then
    raise exception 'input_invalid' using errcode='22023';
  end if;
  perform 1 from public.actions a where a.id=p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode='P0002'; end if;

  select after_value,actor_id,operation into v_result,v_actor,v_operation
  from public.action_attendance_team_audit where action_id=p_action_id and request_id=p_request_id;
  if found then
    if v_actor<>p_actor_clerk_id or v_operation<>'member_assign_many' then raise exception 'idempotency_key_reused' using errcode='22023'; end if;
    return v_result;
  end if;

  if (select count(distinct value->>'entryId') from jsonb_array_elements(p_assignments))<>jsonb_array_length(p_assignments)
     or exists(select 1 from jsonb_array_elements(p_assignments) x
       where coalesce(x->>'entryId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
         or (x ? 'targetTeamId' and x->>'targetTeamId' is not null and x->>'targetTeamId' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')) then
    raise exception 'input_invalid' using errcode='22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_assignments) order by value->>'entryId' loop
    select * into v_entry from public.action_attendance_entries e
    where e.action_id=p_action_id and e.id=(v_item.value->>'entryId')::uuid for update;
    if not found or v_entry.deleted_at is not null then raise exception 'entry_not_found' using errcode='P0002'; end if;
    v_target_team_id:=nullif(v_item.value->>'targetTeamId','')::uuid;
    if v_target_team_id is not null and not exists(select 1 from public.action_attendance_teams t where t.action_id=p_action_id and t.id=v_target_team_id) then
      raise exception 'team_not_found' using errcode='P0002';
    end if;
    select m.team_id into v_source_team_id from public.action_attendance_team_members m
      where m.action_id=p_action_id and m.entry_id=v_entry.id for update;
    if v_source_team_id is distinct from v_target_team_id then
      v_changed_team_ids:=array(select distinct x from unnest(v_changed_team_ids || array_remove(array[v_source_team_id,v_target_team_id],null)) as x order by x);
    end if;
  end loop;

  v_team_ids:=array(select distinct x from unnest(v_changed_team_ids) as x order by x);
  for v_team in select t.id,t.revision from public.action_attendance_teams t
    where t.action_id=p_action_id and t.id=any(v_team_ids) order by t.id for update
  loop
    if not exists(select 1 from jsonb_array_elements(v_expected_revisions) r
      where r->>'teamId'=v_team.id::text and r->>'revision' ~ '^[0-9]+$'
        and (r->>'revision')::integer=v_team.revision) then
      raise exception 'revision_conflict' using errcode='40001';
    end if;
  end loop;

  v_before:=public.action_attendance_team_snapshot(p_action_id,v_team_ids);
  for v_item in select value from jsonb_array_elements(p_assignments) order by value->>'entryId' loop
    v_target_team_id:=nullif(v_item.value->>'targetTeamId','')::uuid;
    select m.team_id into v_source_team_id from public.action_attendance_team_members m
      where m.action_id=p_action_id and m.entry_id=(v_item.value->>'entryId')::uuid;
    if v_source_team_id is distinct from v_target_team_id then
      if v_source_team_id is not null then
        delete from public.action_attendance_team_members where action_id=p_action_id and entry_id=(v_item.value->>'entryId')::uuid;
      end if;
      if v_target_team_id is not null then
        insert into public.action_attendance_team_members(action_id,entry_id,team_id,created_by,updated_by)
          values(p_action_id,(v_item.value->>'entryId')::uuid,v_target_team_id,p_actor_clerk_id,p_actor_clerk_id);
      end if;
    end if;
  end loop;

  update public.action_attendance_teams t set
    leader_entry_id=case when exists(select 1 from jsonb_array_elements(p_assignments) x
      where x->>'entryId'=t.leader_entry_id::text
        and nullif(x->>'targetTeamId','') is distinct from t.id::text) then null else t.leader_entry_id end,
    revision=revision+1,updated_by=p_actor_clerk_id,updated_at=now()
  where t.action_id=p_action_id and t.id=any(v_team_ids);

  v_after:=public.action_attendance_team_snapshot(p_action_id,v_team_ids);
  v_result:=jsonb_build_object('actionId',p_action_id,'teams',v_after,'alreadyProcessed',false);
  insert into public.action_attendance_team_audit(action_id,team_id,actor_id,request_id,operation,before_value,after_value)
    values(p_action_id,null,p_actor_clerk_id,p_request_id,'member_assign_many',v_before,v_result);
  return v_result;
end;
$$;

revoke all on function public.mutate_action_attendance_team_batch(uuid,text,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.mutate_action_attendance_team_batch(uuid,text,uuid,jsonb,jsonb) to service_role;
