-- PURPOSE: record a confirmed participant's own action-local structure choice.
-- No organization membership, management right or environmental allocation is created.
create table public.action_participation_structure_choices (
  participant_id uuid not null references public.action_participants(id) on delete cascade,
  revision integer not null check (revision>0),
  structure_key uuid,
  chosen_at timestamptz not null default now(),
  primary key(participant_id,revision)
);
alter table public.action_participation_structure_choices enable row level security;
revoke all on table public.action_participation_structure_choices from public,anon,authenticated,service_role;
create function private.action_participation_structure_options(p_action public.actions)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('key',key,'name',name)),'[]'::jsonb) from (
    select '00000000-0000-4000-8000-000000000001'::text as key,(p_action).organizer_name as name
      where (p_action).organizer_type<>'spontaneous' and nullif(btrim((p_action).organizer_name),'') is not null
    union all
    select c->>'structureKey',c->>'name' from jsonb_array_elements(case
      when jsonb_typeof((p_action).preparation_data #> '{organizationalRelations,coorganizers}')='array'
      then (p_action).preparation_data #> '{organizationalRelations,coorganizers}' else '[]'::jsonb end) c
      where nullif(btrim(c->>'name'),'') is not null
    union all
    select p->>'structureKey',p->>'name' from jsonb_array_elements(case
      when jsonb_typeof((p_action).preparation_data #> '{organizationalRelations,partners}')='array'
      then (p_action).preparation_data #> '{organizationalRelations,partners}' else '[]'::jsonb end) p
      join public.partner_annuaire_entries e on e.id=p->>'directoryEntryId' and e.publication_status='accepted'
      where nullif(p->>'structureKey','') is not null and nullif(btrim(p->>'name'),'') is not null
  ) s where key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
$$;
revoke all on function private.action_participation_structure_options(public.actions) from public,anon,authenticated,service_role;
create function public.action_participation_structure_choice(p_action_id uuid,p_actor text,p_set boolean,p_key uuid,p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare
  v_action public.actions%rowtype;
  v_participant public.action_participants%rowtype;
  v_choice public.action_participation_structure_choices%rowtype;
  v_options jsonb;
  v_revision integer:=0;
begin
  if nullif(btrim(p_actor),'') is null then raise exception 'participant_required' using errcode='42501'; end if;
  select * into v_action from public.actions where id=p_action_id for update;
  if not found or v_action.action_phase<>'post_action_complete' or v_action.status<>'approved' then
    raise exception 'participation_unavailable' using errcode='P0002';
  end if;
  select * into v_participant from public.action_participants where action_id=p_action_id and user_id=p_actor
    and participation_status='confirmed' for update;
  if not found then raise exception 'participation_unavailable' using errcode='P0002'; end if;
  v_options:=private.action_participation_structure_options(v_action);
  select * into v_choice from public.action_participation_structure_choices where participant_id=v_participant.id order by revision desc limit 1;
  if found then v_revision:=v_choice.revision; end if;
  if p_set then
    if p_expected_revision is distinct from v_revision then raise exception 'revision_conflict' using errcode='PT409'; end if;
    if p_key is not null and not exists(select 1 from jsonb_array_elements(v_options) o where o->>'key'=p_key::text) then
      raise exception 'structure_not_declared' using errcode='22023';
    end if;
    if v_revision=0 or v_choice.structure_key is distinct from p_key then
      v_revision:=v_revision+1;
      insert into public.action_participation_structure_choices(participant_id,revision,structure_key)
        values(v_participant.id,v_revision,p_key);
      v_choice.structure_key:=p_key;
    end if;
  end if;
  return jsonb_build_object('options',v_options,'revision',v_revision,'key',v_choice.structure_key);
end;
$$;
revoke all on function public.action_participation_structure_choice(uuid,text,boolean,uuid,integer) from public,anon,authenticated;
grant execute on function public.action_participation_structure_choice(uuid,text,boolean,uuid,integer) to service_role;
