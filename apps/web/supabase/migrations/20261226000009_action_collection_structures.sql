-- PURPOSE: explicit equal collection shares and independent global team planning.
-- WEB_COMPATIBILITY_REQUIRED: pt409-v1
-- AUTHORIZATION_BOUNDARY: service-role RPCs recheck action management under lock.
-- Existing actions without an explicit selection retain their historical state.
create table public.action_collection_planning_audit (
  id bigint generated always as identity primary key,
  action_id uuid not null references public.actions(id) on delete cascade,
  actor_id text not null,
  request_id uuid not null,
  operation text not null check (operation in ('contributors','team_structure')),
  revision integer not null check (revision > 0),
  before_value jsonb not null,
  after_value jsonb not null,
  created_at timestamptz not null default now(),
  unique(action_id, request_id),
  unique(action_id, revision)
);
alter table public.action_collection_planning_audit enable row level security;
revoke all on table public.action_collection_planning_audit from public, anon, authenticated, service_role;

create function private.action_collection_keys_valid(p_action public.actions, p_keys jsonb)
returns boolean language plpgsql security definer
set search_path=pg_catalog,public,private,pg_temp as $$
declare
  v_rel jsonb:=coalesce(p_action.preparation_data->'organizationalRelations','{}'::jsonb);
  v_key text;
  v_partner jsonb;
  v_seen text[]:='{}';
begin
  if jsonb_typeof(p_keys) is distinct from 'array' or jsonb_array_length(p_keys)>20 then return false; end if;
  for v_key in select jsonb_array_elements_text(p_keys) loop
    if v_key is null or v_key=any(v_seen) or v_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then return false; end if;
    v_seen:=array_append(v_seen,v_key);
    if p_action.organizer_type<>'spontaneous' and v_key='00000000-0000-4000-8000-000000000001'
      and nullif(btrim(p_action.organizer_name),'') is not null then continue; end if;
    if p_action.organizer_type<>'spontaneous' and exists(
      select 1 from jsonb_array_elements(case when jsonb_typeof(v_rel->'coorganizers')='array' then v_rel->'coorganizers' else '[]'::jsonb end) c
      where c->>'structureKey'=v_key and nullif(btrim(c->>'name'),'') is not null
    ) then continue; end if;
    select p into v_partner from jsonb_array_elements(case when jsonb_typeof(v_rel->'partners')='array' then v_rel->'partners' else '[]'::jsonb end) p
      where p->>'structureKey'=v_key and nullif(p->>'directoryEntryId','') is not null limit 1;
    if found and exists(select 1 from public.partner_annuaire_entries e where e.id=v_partner->>'directoryEntryId' and e.publication_status='accepted'
      and (nullif(e.public_data->>'organizerDirectoryId','') is null or (
        e.public_data->>'organizerDirectoryId' is distinct from p_action.organizer_id::text
        and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(v_rel->'coorganizers')='array' then v_rel->'coorganizers' else '[]'::jsonb end) c
          where c->>'organizerId'=e.public_data->>'organizerDirectoryId')
      ))) then
      if exists(select 1 from jsonb_array_elements(case when jsonb_typeof(v_rel->'partners')='array' then v_rel->'partners' else '[]'::jsonb end) p
        where p->>'directoryEntryId'=v_partner->>'directoryEntryId' and p->>'structureKey'<>v_key) then return false; end if;
      continue;
    end if;
    return false;
  end loop;
  return true;
end;
$$;
revoke all on function private.action_collection_keys_valid(public.actions,jsonb) from public,anon,authenticated,service_role;

create function private.action_collection_identity(p_action public.actions,p_keys jsonb)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_key text; v_value jsonb; v_result jsonb:='{}'::jsonb;
begin
  if jsonb_typeof(p_keys) is distinct from 'array' then return v_result; end if;
  for v_key in select jsonb_array_elements_text(p_keys) loop
    if v_key='00000000-0000-4000-8000-000000000001' then
      v_value:=jsonb_build_array(p_action.organizer_type,p_action.organizer_id,p_action.organizer_name);
    else
      select jsonb_build_array(c->>'organizerType',c->>'organizerId',c->>'name') into v_value
        from jsonb_array_elements(case when jsonb_typeof(p_action.preparation_data #> '{organizationalRelations,coorganizers}')='array'
          then p_action.preparation_data #> '{organizationalRelations,coorganizers}' else '[]'::jsonb end) c where c->>'structureKey'=v_key limit 1;
      if not found then
        select jsonb_build_array(p->>'directoryEntryId',p->>'name') into v_value
          from jsonb_array_elements(case when jsonb_typeof(p_action.preparation_data #> '{organizationalRelations,partners}')='array'
            then p_action.preparation_data #> '{organizationalRelations,partners}' else '[]'::jsonb end) p where p->>'structureKey'=v_key limit 1;
      end if;
    end if;
    v_result:=v_result||jsonb_build_object(v_key,v_value);
  end loop;
  return v_result;
end;
$$;
revoke all on function private.action_collection_identity(public.actions,jsonb) from public,anon,authenticated,service_role;

create function private.guard_action_collection_keys()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,private,pg_temp as $$
declare
  v_old jsonb;
  v_new jsonb:=new.preparation_data #> '{organizationalRelations,collectionContributorKeys}';
  v_validate boolean:=true;
begin
  if tg_op='UPDATE' then
    v_old:=old.preparation_data #> '{organizationalRelations,collectionContributorKeys}';
    v_validate:=v_new is distinct from v_old or
      private.action_collection_identity(old,v_old) is distinct from private.action_collection_identity(new,v_new);
    if old.published_at is not null and (v_old is distinct from v_new or
      private.action_collection_identity(old,v_old) is distinct from private.action_collection_identity(new,v_new))
      and current_setting('cleanmymap.collection_change',true) is distinct from new.id::text then
      raise exception 'collection_change_requires_explicit_revision' using errcode='PT409';
    end if;
  end if;
  if v_new is not null and v_validate and not private.action_collection_keys_valid(new,v_new) then
    raise exception 'collection_contributors_invalid' using errcode='22023';
  end if;
  return new;
end;
$$;
create trigger actions_guard_collection_keys before insert or update of preparation_data,organizer_type,organizer_id,organizer_name on public.actions
for each row execute function private.guard_action_collection_keys();
revoke all on function private.guard_action_collection_keys() from public,anon,authenticated,service_role;

create function public.set_action_collection_contributors(p_action_id uuid,p_actor text,p_request_id uuid,p_keys jsonb,p_expected jsonb)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,private,pg_temp as $$
declare
  v_action public.actions%rowtype;
  v_old jsonb;
  v_revision integer;
  v_audit public.action_collection_planning_audit%rowtype;
  v_keys jsonb;
begin
  select * into v_action from public.actions where id=p_action_id for update;
  if not found or not private.can_manage_action_equipment(p_action_id,p_actor) then raise exception 'action_forbidden' using errcode='42501'; end if;
  if p_request_id is null or not private.action_collection_keys_valid(v_action,p_keys) then raise exception 'collection_contributors_invalid' using errcode='22023'; end if;
  select * into v_audit from public.action_collection_planning_audit where action_id=p_action_id and request_id=p_request_id;
  if found then
    if v_audit.actor_id<>p_actor or v_audit.operation<>'contributors' or v_audit.after_value<>p_keys then raise exception 'request_reused' using errcode='22023'; end if;
    return jsonb_build_object('revision',v_audit.revision,'keys',v_audit.after_value);
  end if;
  v_old:=v_action.preparation_data #> '{organizationalRelations,collectionContributorKeys}';
  if v_old is distinct from nullif(p_expected,'null'::jsonb) then raise exception 'revision_conflict' using errcode='PT409'; end if;
  v_keys:=coalesce(v_old,'[]'::jsonb);
  if v_old is not distinct from p_keys then return jsonb_build_object('keys',p_keys); end if;
  perform set_config('cleanmymap.collection_change',p_action_id::text,true);
  update public.actions set preparation_data=jsonb_set(coalesce(preparation_data,'{}'::jsonb),
    '{organizationalRelations}',coalesce(preparation_data->'organizationalRelations','{}'::jsonb)||jsonb_build_object('collectionContributorKeys',p_keys),true)
    where id=p_action_id;
  perform set_config('cleanmymap.collection_change','',true);
  select coalesce(max(revision),0)+1 into v_revision from public.action_collection_planning_audit where action_id=p_action_id;
  insert into public.action_collection_planning_audit(action_id,actor_id,request_id,operation,revision,before_value,after_value)
    values(p_action_id,p_actor,p_request_id,'contributors',v_revision,coalesce(v_old,'null'::jsonb),p_keys);
  update public.action_attendance_teams set planning_team_ordinal=null,planning_structure_key=case
    when jsonb_array_length(p_keys)=1 then (p_keys->>0)::uuid
    when planning_structure_key::text in (select jsonb_array_elements_text(p_keys)) then planning_structure_key else null end,
    revision=revision+1,updated_by=p_actor,updated_at=now()
    where action_id=p_action_id and planning_structure_key is distinct from case
      when jsonb_array_length(p_keys)=1 then (p_keys->>0)::uuid
      when planning_structure_key::text in (select jsonb_array_elements_text(p_keys)) then planning_structure_key else null end;
  return jsonb_build_object('revision',v_revision,'keys',p_keys);
end;
$$;

create function public.set_action_attendance_team_structure(p_action_id uuid,p_actor text,p_request_id uuid,p_team_id uuid,p_revision integer,p_key uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,private,pg_temp as $$
declare
  v_action public.actions%rowtype;
  v_team public.action_attendance_teams%rowtype;
  v_keys jsonb;
  v_revision integer;
  v_audit public.action_collection_planning_audit%rowtype;
  v_after jsonb:=jsonb_build_object('teamId',p_team_id,'key',p_key);
begin
  select * into v_action from public.actions where id=p_action_id for update;
  if not found or not private.can_manage_action_equipment(p_action_id,p_actor) then raise exception 'action_forbidden' using errcode='42501'; end if;
  if p_request_id is null then raise exception 'input_invalid' using errcode='22023'; end if;
  select * into v_audit from public.action_collection_planning_audit where action_id=p_action_id and request_id=p_request_id;
  if found then
    if v_audit.actor_id<>p_actor or v_audit.operation<>'team_structure' or v_audit.after_value<>v_after then raise exception 'request_reused' using errcode='22023'; end if;
    return v_after;
  end if;
  v_keys:=v_action.preparation_data #> '{organizationalRelations,collectionContributorKeys}';
  if jsonb_typeof(v_keys) is distinct from 'array' or
    (p_key is not null and not exists(select 1 from jsonb_array_elements_text(v_keys) k where k=p_key::text)) or
    (jsonb_array_length(v_keys)=1 and p_key is null) then raise exception 'structure_not_contributor' using errcode='22023'; end if;
  select * into v_team from public.action_attendance_teams where action_id=p_action_id and id=p_team_id for update;
  if not found then raise exception 'team_not_found' using errcode='P0002'; end if;
  if v_team.revision<>p_revision then raise exception 'revision_conflict' using errcode='PT409'; end if;
  update public.action_attendance_teams set planning_structure_key=p_key,planning_team_ordinal=null,revision=revision+1,updated_by=p_actor,updated_at=now() where id=p_team_id;
  select coalesce(max(revision),0)+1 into v_revision from public.action_collection_planning_audit where action_id=p_action_id;
  insert into public.action_collection_planning_audit(action_id,actor_id,request_id,operation,revision,before_value,after_value)
    values(p_action_id,p_actor,p_request_id,'team_structure',v_revision,jsonb_build_object('teamId',p_team_id,'key',v_team.planning_structure_key),v_after);
  return v_after;
end;
$$;

-- Ordinary registry mutations must never bind a Clerk account. The dedicated
-- confirmation and administrative correction functions remain available.
alter function public.mutate_action_attendance_entry(uuid,text,uuid,text,uuid,integer,jsonb) rename to mutate_action_attendance_entry_legacy;
revoke all on function public.mutate_action_attendance_entry_legacy(uuid,text,uuid,text,uuid,integer,jsonb) from public,anon,authenticated,service_role;
create function public.mutate_action_attendance_entry(p_action_id uuid,p_actor_clerk_id text,p_request_id uuid,p_operation text,p_entry_id uuid,p_expected_revision integer,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if (p_operation='link' or coalesce(p_payload,'{}'::jsonb) ? 'clerk_user_id') and current_setting('cleanmymap.authorized_attendance_link',true) is distinct from p_action_id::text then raise exception 'manual_account_link_forbidden' using errcode='42501'; end if;
  return public.mutate_action_attendance_entry_legacy(p_action_id,p_actor_clerk_id,p_request_id,p_operation,p_entry_id,p_expected_revision,p_payload);
end;
$$;

-- Preserve the separately authorized administrative correction path.
CREATE OR REPLACE FUNCTION public.link_action_attendance_entry_and_reconcile_coorganizer(p_action_id uuid, p_actor_clerk_id text, p_active_role text, p_request_id uuid, p_entry_id uuid, p_clerk_user_id text, p_expected_revision integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
    raise exception 'action_attendance_entry_revision_conflict' using errcode = 'PT409';
  end if;

  select exists (select 1 from public.action_field_role_assignments
    where action_id = p_action_id and attendance_entry_id = p_entry_id
      and role_code = 'coorganizer' and assignment_status = 'active')
    into v_has_forecast_coorganizer;
  perform set_config('cleanmymap.authorized_attendance_link',p_action_id::text,true);
  v_entry_result := public.mutate_action_attendance_entry(
    p_action_id, btrim(p_actor_clerk_id), p_request_id, 'link', p_entry_id,
    p_expected_revision, jsonb_build_object('clerk_user_id', btrim(p_clerk_user_id)));
  perform set_config('cleanmymap.authorized_attendance_link','',true);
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
$function$;

alter function public.create_action_attendance_team_for_structure(uuid,text,uuid,text,uuid) rename to create_action_attendance_team_for_structure_legacy;
revoke all on function public.create_action_attendance_team_for_structure_legacy(uuid,text,uuid,text,uuid) from public,anon,authenticated,service_role;
create function public.create_action_attendance_team_for_structure(p_action_id uuid,p_actor_clerk_id text,p_request_id uuid,p_team_name text,p_structure_key uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  v_result jsonb;
  v_keys jsonb;
  v_id uuid;
  v_prior boolean;
begin
  select preparation_data #> '{organizationalRelations,collectionContributorKeys}' into v_keys
    from public.actions where id=p_action_id for update;
  select exists(select 1 from public.action_attendance_team_audit where action_id=p_action_id and request_id=p_request_id) into v_prior;
  if jsonb_typeof(v_keys)='array' then
    if p_structure_key is not null and not exists(select 1 from jsonb_array_elements_text(v_keys) k where k=p_structure_key::text) then
      raise exception 'structure_not_contributor' using errcode='22023';
    end if;
    v_result:=public.create_action_attendance_team_for_structure_legacy(p_action_id,p_actor_clerk_id,p_request_id,p_team_name,null);
    if v_prior then return v_result; end if;
    v_id:=(v_result #>> '{teams,0,team,id}')::uuid;
    if v_id is null then raise exception 'team_result_invalid' using errcode='22023'; end if;
    if jsonb_array_length(v_keys)=1 or p_structure_key is not null then
      update public.action_attendance_teams set planning_structure_key=coalesce(p_structure_key,(v_keys->>0)::uuid)
        where action_id=p_action_id and id=v_id and planning_structure_key is null;
    end if;
    v_result:=jsonb_set(v_result,'{teams}',public.action_attendance_team_snapshot(p_action_id,array[v_id]));
    update public.action_attendance_team_audit set after_value=v_result where action_id=p_action_id and request_id=p_request_id;
    return v_result;
  end if;
  return public.create_action_attendance_team_for_structure_legacy(p_action_id,p_actor_clerk_id,p_request_id,p_team_name,p_structure_key);
end;
$$;

alter function public.mutate_action_attendance_team_composition(uuid,text,uuid,text,uuid,jsonb,jsonb) rename to mutate_action_attendance_team_composition_legacy;
revoke all on function public.mutate_action_attendance_team_composition_legacy(uuid,text,uuid,text,uuid,jsonb,jsonb) from public,anon,authenticated,service_role;
create function public.mutate_action_attendance_team_composition(p_action_id uuid,p_actor_clerk_id text,p_request_id uuid,p_operation text,p_team_id uuid,p_expected_revisions jsonb,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  v_saved jsonb;
  v_keys jsonb;
  v_result jsonb;
  v_prior boolean;
begin
  if nullif(p_payload->>'clerkUserId','') is not null then raise exception 'manual_account_link_forbidden' using errcode='42501'; end if;
  select preparation_data #> '{organizationalRelations,collectionContributorKeys}' into v_keys from public.actions where id=p_action_id for update;
  select exists(select 1 from public.action_attendance_team_audit where action_id=p_action_id and request_id=p_request_id) into v_prior;
  if p_operation='auto_distribute' then
    select coalesce(jsonb_object_agg(id::text,planning_structure_key::text),'{}'::jsonb) into v_saved
      from public.action_attendance_teams where action_id=p_action_id;
  end if;
  v_result:=public.mutate_action_attendance_team_composition_legacy(p_action_id,p_actor_clerk_id,p_request_id,p_operation,p_team_id,p_expected_revisions,p_payload);
  if v_prior then return v_result; end if;
  if p_operation='auto_distribute' and jsonb_typeof(v_keys)='array' then
    update public.action_attendance_teams t set planning_structure_key=case
      when jsonb_array_length(v_keys)=1 then (v_keys->>0)::uuid
      when v_saved->>t.id::text in (select jsonb_array_elements_text(v_keys)) then (v_saved->>t.id::text)::uuid else null end
      where t.action_id=p_action_id;
    v_result:=jsonb_set(v_result,'{teams}',public.action_attendance_team_snapshot(p_action_id,
      array(select id from public.action_attendance_teams where action_id=p_action_id)));
    update public.action_attendance_team_audit set after_value=v_result where action_id=p_action_id and request_id=p_request_id;
  end if;
  return v_result;
end;
$$;
revoke all on function public.set_action_collection_contributors(uuid,text,uuid,jsonb,jsonb),
  public.set_action_attendance_team_structure(uuid,text,uuid,uuid,integer,uuid),
  public.create_action_attendance_team_for_structure(uuid,text,uuid,text,uuid),
  public.mutate_action_attendance_entry(uuid,text,uuid,text,uuid,integer,jsonb),
  public.mutate_action_attendance_team_composition(uuid,text,uuid,text,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.set_action_collection_contributors(uuid,text,uuid,jsonb,jsonb),
  public.set_action_attendance_team_structure(uuid,text,uuid,uuid,integer,uuid),
  public.create_action_attendance_team_for_structure(uuid,text,uuid,text,uuid),
  public.mutate_action_attendance_entry(uuid,text,uuid,text,uuid,integer,jsonb),
  public.mutate_action_attendance_team_composition(uuid,text,uuid,text,uuid,jsonb,jsonb) to service_role;
