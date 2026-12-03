-- PURPOSE: resolve participant demographic categories atomically from explicit action input, holder-authorized account preference, then organizer type.
-- CALLER: private account preference APIs and authorized action attendance RPCs.
-- AUTHORIZATION_BOUNDARY: private settings and action share consent are service_role only; organizers cannot grant consent.
-- IDEMPOTENCY: attendance writes retain action-scoped request IDs; preference writes are owner-scoped upserts/deletes.
-- ATOMICITY: add/link and category provenance commit in the existing action attendance transaction.
-- FAILURE_BEHAVIOR: invalid categories, missing actions, or stale revisions abort the mutation; consent revocation masks linked account categories.
-- SEARCH_PATH: SECURITY DEFINER RPC pins pg_catalog, public; grants remain server-only.
-- GRANTS: private tables and mutation RPCs are service_role only; trigger functions are not directly executable by client roles.

create table public.private_profile_demographic_preferences (
  user_id text primary key references public.profiles(id) on delete cascade,
  demographic_category text check (demographic_category is null or demographic_category in ('child','adult','retired')),
  updated_at timestamptz not null default now()
);
alter table public.private_profile_demographic_preferences enable row level security;
alter table public.private_profile_demographic_preferences force row level security;
revoke all on public.private_profile_demographic_preferences from public, anon, authenticated;
grant select, insert, update, delete on public.private_profile_demographic_preferences to service_role;

create table public.action_attendance_demographic_share_consents (
  action_id uuid not null references public.actions(id) on delete cascade,
  user_id text not null references public.profiles(id) on delete cascade,
  consent_version text not null,
  consented_at timestamptz,
  revoked_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (action_id,user_id),
  check ((consented_at is null and revoked_at is null) or consented_at is not null)
);
alter table public.action_attendance_demographic_share_consents enable row level security;
alter table public.action_attendance_demographic_share_consents force row level security;
revoke all on public.action_attendance_demographic_share_consents from public, anon, authenticated;
grant select, insert, update, delete on public.action_attendance_demographic_share_consents to service_role;

alter table public.action_attendance_entries drop constraint if exists action_attendance_entries_demographic_category_source_check;
alter table public.action_attendance_entries add constraint action_attendance_entries_demographic_category_source_check
 check (demographic_category_source is null or demographic_category_source in ('forecast_default','organizer','account_preference'));

create or replace function public.default_action_attendance_demographic_category()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
declare v_organizer_type text;
begin
  if new.demographic_category is null then
    select organizer_type into v_organizer_type from public.actions where id=new.action_id;
    new.demographic_category := case when v_organizer_type='school' then 'child' else 'adult' end;
    new.demographic_category_source := 'forecast_default';
  end if;
  return new;
end;
$$;
revoke all on function public.default_action_attendance_demographic_category() from public,anon,authenticated,service_role;
create or replace function public.mutate_action_attendance_entry(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_request_id uuid,
  p_operation text,
  p_entry_id uuid,
  p_expected_revision integer,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_entry public.action_attendance_entries%rowtype;
  v_before jsonb;
  v_result jsonb;
  v_start_at timestamptz;
  v_label text;
  v_clerk text;
  v_existing_actor text;
  v_existing_operation text;
  v_category text;
  v_category_source text;
  v_organizer_type text;
begin
  if p_actor_clerk_id is null or btrim(p_actor_clerk_id) = '' or p_request_id is null then
    raise exception 'input_invalid' using errcode = '22023';
  end if;
  select a.event_start_at, a.organizer_type into v_start_at, v_organizer_type from public.actions a where a.id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;

  select after_value, actor_id, operation into v_result, v_existing_actor, v_existing_operation
    from public.action_attendance_entry_audit where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_existing_actor <> p_actor_clerk_id or v_existing_operation <> p_operation then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_result;
  end if;

  if p_operation = 'add' then
    v_label := btrim(regexp_replace(normalize(coalesce(p_payload->>'display_label', ''), NFC), '[[:space:]]+', ' ', 'g'));
    v_clerk := nullif(btrim(p_payload->>'clerk_user_id'), '');
    if coalesce(p_payload->>'attendance_status', 'unknown') not in ('unknown', 'present') then
      raise exception 'input_invalid' using errcode = '22023';
    end if;
    if p_payload->>'attendance_status' = 'present' and (v_start_at is null or now() < v_start_at) then
      raise exception 'attendance_before_start' using errcode = 'P0001';
    end if;
    if length(v_label) not between 1 and 160 then raise exception 'input_invalid' using errcode = '22023'; end if;
    v_category := nullif(p_payload->>'demographic_category', '');
    if v_category is not null and v_category not in ('child','adult','retired') then raise exception 'input_invalid' using errcode = '22023'; end if;
    v_category_source := case when v_category is null then 'forecast_default' else 'organizer' end;
    if v_category is null and v_clerk is not null and exists (
      select 1 from public.action_attendance_demographic_share_consents c
      where c.action_id=p_action_id and c.user_id=v_clerk and c.consented_at is not null and c.revoked_at is null
    ) then
      select p.demographic_category into v_category from public.private_profile_demographic_preferences p where p.user_id=v_clerk;
      if v_category is not null then v_category_source := 'account_preference'; end if;
    end if;
    v_category := coalesce(v_category, case when v_organizer_type='school' then 'child' else 'adult' end);
    if v_clerk is not null then
      select * into v_entry from public.action_attendance_entries
       where action_id = p_action_id and clerk_user_id = v_clerk for update;
      if found then
        if v_entry.deleted_at is null then raise exception 'entry_already_linked' using errcode = '23505'; end if;
        v_before := to_jsonb(v_entry);
        update public.action_attendance_entries set display_label = v_label, provenance = 'organizer_link',
          attendance_status = 'unknown', observed_at = null, deleted_at = null, deleted_by = null,
          demographic_category = case when v_entry.demographic_category_source = 'organizer' and v_entry.demographic_category is not null then v_entry.demographic_category else v_category end,
          demographic_category_source = case when v_entry.demographic_category_source = 'organizer' and v_entry.demographic_category is not null then 'organizer' else v_category_source end,
          revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
         where id = v_entry.id returning * into v_entry;
      else
        insert into public.action_attendance_entries(action_id, display_label, clerk_user_id, provenance, attendance_status, observed_at, created_by, updated_by, demographic_category, demographic_category_source)
        values (p_action_id, v_label, v_clerk, 'organizer_link', coalesce(p_payload->>'attendance_status', 'unknown'),
          case when p_payload->>'attendance_status' = 'present' then now() else null end, p_actor_clerk_id, p_actor_clerk_id, v_category, v_category_source)
        returning * into v_entry;
      end if;
    else
      insert into public.action_attendance_entries(action_id, display_label, provenance, attendance_status, observed_at, created_by, updated_by, demographic_category, demographic_category_source)
      values (p_action_id, v_label, 'organizer_entry', coalesce(p_payload->>'attendance_status', 'unknown'),
        case when p_payload->>'attendance_status' = 'present' then now() else null end, p_actor_clerk_id, p_actor_clerk_id, v_category, v_category_source)
      returning * into v_entry;
    end if;
  else
    select * into v_entry from public.action_attendance_entries
     where id = p_entry_id and action_id = p_action_id for update;
    if not found or v_entry.deleted_at is not null then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
    v_before := to_jsonb(v_entry);
    if v_entry.revision <> p_expected_revision then raise exception 'revision_conflict' using errcode = '40001'; end if;
    if p_operation = 'rename' then
      v_label := btrim(regexp_replace(normalize(coalesce(p_payload->>'display_label', ''), NFC), '[[:space:]]+', ' ', 'g'));
      if length(v_label) not between 1 and 160 then raise exception 'input_invalid' using errcode = '22023'; end if;
      update public.action_attendance_entries set display_label = v_label, revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id returning * into v_entry;
    elsif p_operation = 'link' then
      v_clerk := nullif(btrim(p_payload->>'clerk_user_id'), '');
      if v_clerk is null then raise exception 'input_invalid' using errcode = '22023'; end if;
      v_category := case when v_organizer_type='school' then 'child' else 'adult' end;
      v_category_source := 'forecast_default';
      if exists (select 1 from public.action_attendance_demographic_share_consents c where c.action_id=p_action_id and c.user_id=v_clerk and c.consented_at is not null and c.revoked_at is null) then
        select p.demographic_category into v_category from public.private_profile_demographic_preferences p where p.user_id=v_clerk;
        if v_category is not null then v_category_source := 'account_preference'; end if;
      end if;
      update public.action_attendance_entries set clerk_user_id = v_clerk, provenance = 'organizer_link',
        demographic_category = case when demographic_category_source='organizer' and demographic_category is not null then demographic_category else v_category end,
        demographic_category_source = case when demographic_category_source='organizer' and demographic_category is not null then 'organizer' else v_category_source end,
        revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id and clerk_user_id is null returning * into v_entry;
      if not found then raise exception 'entry_already_linked' using errcode = '23505'; end if;
    elsif p_operation = 'delete' then
      update public.action_attendance_entries set deleted_at = coalesce(deleted_at, now()), deleted_by = coalesce(deleted_by, p_actor_clerk_id), revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id returning * into v_entry;
    elsif p_operation = 'mark' then
      if p_payload->>'attendance_status' not in ('present', 'absent', 'unknown') then raise exception 'input_invalid' using errcode = '22023'; end if;
      if p_payload->>'attendance_status' <> 'unknown' and (v_start_at is null or now() < v_start_at) then
        raise exception 'attendance_before_start' using errcode = 'P0001';
      end if;
      update public.action_attendance_entries set attendance_status = p_payload->>'attendance_status',
        observed_at = case when p_payload->>'attendance_status' = 'unknown' then null else now() end,
        revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id returning * into v_entry;
    elsif p_operation = 'category_set' then
      v_category := p_payload->>'demographic_category';
      if coalesce(v_category, '') not in ('child', 'adult', 'retired') then raise exception 'input_invalid' using errcode = '22023'; end if;
      update public.action_attendance_entries set demographic_category = v_category, demographic_category_source = 'organizer',
        revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id returning * into v_entry;
    else
      raise exception 'operation_invalid' using errcode = '22023';
    end if;
  end if;

  v_result := to_jsonb(v_entry);
  insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
  values (p_action_id, v_entry.id, p_actor_clerk_id, p_request_id, p_operation, v_before, v_result);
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
  v_category text;
  v_category_source text;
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
    v_category:=nullif(p_payload->>'demographicCategory','');
    if v_category is not null and v_category not in ('child','adult','retired') then raise exception 'input_invalid' using errcode='22023'; end if;
    v_category_source:=case when v_category is null then 'forecast_default' else 'organizer' end;
    if v_category is null and nullif(p_payload->>'clerkUserId','') is not null and exists(
      select 1 from public.action_attendance_demographic_share_consents c
      where c.action_id=p_action_id and c.user_id=p_payload->>'clerkUserId' and c.consented_at is not null and c.revoked_at is null
    ) then
      select p.demographic_category into v_category from public.private_profile_demographic_preferences p where p.user_id=p_payload->>'clerkUserId';
      if v_category is not null then v_category_source:='account_preference'; end if;
    end if;
    v_category:=coalesce(v_category,v_slot.demographic_category,case when v_action.organizer_type='school' then 'child' else 'adult' end);
    v_before_entry:=to_jsonb(v_slot);
    update public.action_attendance_entries set display_label=v_name,clerk_user_id=nullif(p_payload->>'clerkUserId',''),provenance=case when nullif(p_payload->>'clerkUserId','') is null then 'organizer_entry' else 'organizer_link' end,demographic_category=v_category,demographic_category_source=v_category_source,revision=revision+1,updated_at=now(),updated_by=p_actor_clerk_id where id=v_slot.id returning * into v_slot;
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

revoke all on function public.mutate_action_attendance_team_composition(uuid,text,uuid,text,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.mutate_action_attendance_team_composition(uuid,text,uuid,text,uuid,jsonb,jsonb) to service_role;

revoke all on function public.mutate_action_attendance_entry(uuid,text,uuid,text,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.mutate_action_attendance_entry(uuid,text,uuid,text,uuid,integer,jsonb) to service_role;

create or replace function public.sync_action_attendance_default_categories_from_action()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_entry public.action_attendance_entries%rowtype; v_before jsonb; v_category text;
begin
  if new.organizer_type is not distinct from old.organizer_type then return new; end if;
  v_category := case when new.organizer_type='school' then 'child' else 'adult' end;
  for v_entry in select * from public.action_attendance_entries
    where action_id=new.id and is_planned_slot and deleted_at is null
      and demographic_category_source='forecast_default' and attendance_status='unknown'
    order by id for update
  loop
    v_before:=to_jsonb(v_entry);
    update public.action_attendance_entries set demographic_category=v_category,revision=revision+1,
      updated_at=now(),updated_by='system:demographic-default'
      where id=v_entry.id returning * into v_entry;
    insert into public.action_attendance_entry_audit(action_id,entry_id,actor_id,request_id,operation,before_value,after_value)
      values(new.id,v_entry.id,'system:demographic-default',gen_random_uuid(),'planned_slots_sync',v_before,to_jsonb(v_entry));
  end loop;
  return new;
end;
$$;
revoke all on function public.sync_action_attendance_default_categories_from_action() from public,anon,authenticated,service_role;
create trigger actions_attendance_demographic_default_recalc
  after update of organizer_type on public.actions
  for each row execute function public.sync_action_attendance_default_categories_from_action();

-- Repair only editable forecast placeholders; named, categorized, or observed history stays untouched.
do $$
declare
  v_entry public.action_attendance_entries%rowtype;
  v_before jsonb;
  v_category text;
begin
  for v_entry in
    select e.* from public.action_attendance_entries e
    join public.actions a on a.id=e.action_id
    where e.is_planned_slot and e.deleted_at is null and e.attendance_status='unknown'
      and e.demographic_category_source='forecast_default'
      and e.demographic_category is distinct from case when a.organizer_type='school' then 'child' else 'adult' end
    order by e.action_id,e.id for update of e
  loop
    select case when a.organizer_type='school' then 'child' else 'adult' end into v_category
      from public.actions a where a.id=v_entry.action_id;
    v_before:=to_jsonb(v_entry);
    update public.action_attendance_entries set demographic_category=v_category,revision=revision+1,
      updated_at=now(),updated_by='system:demographic-default'
      where id=v_entry.id returning * into v_entry;
    insert into public.action_attendance_entry_audit(action_id,entry_id,actor_id,request_id,operation,before_value,after_value)
      values(v_entry.action_id,v_entry.id,'system:demographic-default',gen_random_uuid(),'planned_slots_sync',v_before,to_jsonb(v_entry));
  end loop;
end;
$$;
