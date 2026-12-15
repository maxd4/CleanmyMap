-- PURPOSE: exclusive collection-part decisions, with quantities projected from canonical sources.
-- CALLER: authenticated server APIs only; no client or service-role table access.
-- AUTHORIZATION_BOUNDARY: verified actor supplied by server, checked again under transaction.
-- IDEMPOTENCY: actor request identifiers bind to the exact command and source revision.
-- ATOMICITY: lock action and participants before comparing source and decision revisions.
-- FAILURE_BEHAVIOR: reject stale, unauthorized and conflicting requests without mutation.
-- SEARCH_PATH: pinned on every security definer function.
-- GRANTS: public RPCs service_role only; internal functions and tables private.
-- WEB_COMPATIBILITY_REQUIRED: pt409-v1

alter table public.organizations add column accepts_external_collection_parts boolean not null default false;

create table public.action_collection_part_decisions (
  participant_id uuid not null references public.action_participants(id) on delete cascade,
  revision integer not null check (revision>0),
  request_id uuid not null,
  actor text not null,
  decision text not null check (decision in ('collective','personal','organization')),
  organization_id uuid references public.organizations(id) on delete restrict,
  source_revision text not null,
  contribution_origin text check (contribution_origin in ('internal','external')),
  reason text,
  created_at timestamptz not null default now(),
  primary key(participant_id,revision),
  unique(actor,request_id),
  check ((decision='organization')=(organization_id is not null))
);
create index on public.action_collection_part_decisions(organization_id,participant_id);
alter table public.action_collection_part_decisions enable row level security;
revoke all on public.action_collection_part_decisions from public,anon,authenticated,service_role;

create function private.collection_distribution_structures(a public.actions)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  with selected as (
    select jsonb_array_elements_text(case when jsonb_typeof((a).preparation_data #> '{organizationalRelations,collectionContributorKeys}')='array'
      then (a).preparation_data #> '{organizationalRelations,collectionContributorKeys}' else '[]'::jsonb end) as key
  ), candidates as (
    select '00000000-0000-4000-8000-000000000001'::text as key,(a).organizer_id::text as ref,null::text as entry
      where (a).organizer_type<>'spontaneous'
    union all
    select c->>'structureKey',c->>'organizerId',null from jsonb_array_elements(case
      when jsonb_typeof((a).preparation_data #> '{organizationalRelations,coorganizers}')='array'
      then (a).preparation_data #> '{organizationalRelations,coorganizers}' else '[]'::jsonb end) c
    union all
    select p->>'structureKey',null,p->>'directoryEntryId' from jsonb_array_elements(case
      when jsonb_typeof((a).preparation_data #> '{organizationalRelations,partners}')='array'
      then (a).preparation_data #> '{organizationalRelations,partners}' else '[]'::jsonb end) p
  ), resolved as (
    select c.key,coalesce(e.id,'action:'||(a).id::text||':'||c.key) as entry_id,o.id as org_id
    from candidates c join selected s on s.key=c.key
    left join lateral (select d.id from public.partner_annuaire_entries d
      where d.publication_status='accepted' and
        (d.id=c.entry or (c.entry is null and c.ref is not null and d.public_data->>'organizerDirectoryId'=c.ref))
      order by d.id limit 1) e on true
    left join public.organizations o on o.partner_entry_id=e.id and o.disabled_at is null
  ), unique_entries as (select distinct on(entry_id) * from resolved where key is not null order by entry_id,key)
  select coalesce(jsonb_agg(jsonb_build_object('key',key,'entryId',entry_id,'organizationId',org_id) order by key),'[]'::jsonb)
  from unique_entries
$$;

create function private.collection_distribution_source(p_action uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare a public.actions; participants jsonb; structures jsonb; source jsonb;
begin
  select * into a from public.actions where id=p_action;
  if not found or a.data_provenance is distinct from 'real' or a.status<>'approved' or a.action_phase<>'post_action_complete' or a.published_at is null
    or a.moderation_visibility='hidden' then raise exception 'action_unavailable' using errcode='P0002'; end if;
  if (select count(*) from public.action_participants where action_id=p_action)>1000 then
    raise exception 'participant_limit' using errcode='22023'; end if;
  select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]'::jsonb) into participants
    from public.action_participants p where p.action_id=p_action;
  structures:=private.collection_distribution_structures(a);
  source:=jsonb_build_object('action',to_jsonb(a),'participants',participants,'structures',structures);
  return jsonb_build_object('revision',md5(source::text),'action',to_jsonb(a),'participants',participants,'structures',structures);
end $$;

create function private.collection_part_destination_allowed(p_org uuid,p_participant text)
returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select exists(select 1 from public.organizations o join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    join public.partner_onboarding_requests r on r.id=e.source_request_id
    where o.id=p_org and o.disabled_at is null and e.publication_status='accepted' and r.status='accepted'
      and r.organization_type in ('entreprise','commerce','association')
      and (o.accepts_external_collection_parts or public.organization_actor_role(o.id,p_participant) is not null))
$$;

create function private.collection_part_action_destination_allowed(p_action uuid,p_org uuid,p_participant text)
returns boolean language sql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
  select private.collection_part_destination_allowed(p_org,p_participant) or exists(
    select 1 from public.actions a join public.organizations o on o.id=p_org
    join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    join public.partner_onboarding_requests r on r.id=e.source_request_id
    where a.id=p_action and o.disabled_at is null and e.publication_status='accepted' and r.status='accepted'
      and r.organization_type in ('entreprise','commerce','association') and (
        a.organizer_id::text=o.organizer_ref or
        a.preparation_data #> '{organizationalRelations,coorganizers}' @> jsonb_build_array(jsonb_build_object('organizerId',o.organizer_ref))
      )
  )
$$;
create function public.read_collection_distribution(p_action uuid,p_actor text,p_org uuid default null,p_summary boolean default false)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare s jsonb; choices jsonb; options jsonb; org_role text;
begin
  if nullif(btrim(p_actor),'') is null then raise exception 'actor_required' using errcode='42501'; end if;
  if p_org is not null then
    if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager') or not exists(
      select 1 from public.actions a join public.organizations o on o.id=p_org where a.id=p_action and (
        a.organizer_id::text=o.organizer_ref or
        a.preparation_data #> '{organizationalRelations,coorganizers}' @> jsonb_build_array(jsonb_build_object('organizerId',o.organizer_ref)) or
        a.preparation_data #> '{organizationalRelations,partners}' @> jsonb_build_array(jsonb_build_object('directoryEntryId',o.partner_entry_id)) or
        exists(select 1 from public.action_collection_part_decisions d join public.action_participants p on p.id=d.participant_id where p.action_id=p_action and d.organization_id=p_org)
      )) then raise exception 'organization_forbidden' using errcode='42501'; end if;
  elsif not exists(select 1 from public.action_participants where action_id=p_action and user_id=p_actor and participation_status='confirmed')
    and not exists(select 1 from public.user_roles where user_id=p_actor and role in ('admin','godmode')) then
    raise exception 'participant_required' using errcode='42501';
  end if;
  s:=private.collection_distribution_source(p_action);
  if p_org is not null then
    select case when a.organizer_id::text=o.organizer_ref then 'organizer'
      when a.preparation_data #> '{organizationalRelations,coorganizers}' @> jsonb_build_array(jsonb_build_object('organizerId',o.organizer_ref)) then 'coorganizer'
      else null end into org_role from public.actions a join public.organizations o on o.id=p_org where a.id=p_action;
  end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by d.participant_id),'[]'::jsonb) into choices from (
    select distinct on (d.participant_id) d.* from public.action_collection_part_decisions d
      join public.action_participants p on p.id=d.participant_id where p.action_id=p_action
      order by d.participant_id,d.revision desc
  ) d;
  if p_org is null and not p_summary and (select count(*) from (
    select o.id from public.organizations o where private.collection_part_action_destination_allowed(p_action,o.id,p_actor) limit 1001
  ) bounded)>1000 then raise exception 'organization_options_limit' using errcode='22023'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',e.public_data->>'name') order by o.id),'[]'::jsonb) into options
    from public.organizations o join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    where p_org is null and not p_summary and private.collection_part_action_destination_allowed(p_action,o.id,p_actor);
  return s||jsonb_build_object('decisions',choices,'options',options,'organizationRole',org_role);
end $$;

create function public.set_collection_part_decision(
  p_action uuid,p_actor text,p_participant uuid,p_request uuid,p_source text,p_expected integer,
  p_decision text,p_org uuid,p_reason text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare p public.action_participants; old public.action_collection_part_decisions; replay public.action_collection_part_decisions;
  s jsonb; admin boolean; manager boolean; next_revision integer;
begin
  if nullif(btrim(p_actor),'') is null or p_request is null or p_decision not in ('collective','personal','organization')
     or (p_decision='organization') is distinct from (p_org is not null) then
    raise exception 'invalid_decision' using errcode='22023'; end if;
  perform 1 from public.actions where id=p_action for update;
  if not found then raise exception 'action_unavailable' using errcode='P0002'; end if;
  perform 1 from public.action_participants where action_id=p_action order by id for update;
  select * into p from public.action_participants where id=p_participant and action_id=p_action and participation_status='confirmed';
  if not found then raise exception 'participation_unavailable' using errcode='P0002'; end if;
  select * into replay from public.action_collection_part_decisions where actor=p_actor and request_id=p_request;
  if found then
    if replay.participant_id<>p_participant or replay.decision<>p_decision or replay.organization_id is distinct from p_org
      or replay.source_revision is distinct from p_source or replay.reason is distinct from p_reason
      or replay.revision<>p_expected+1 then raise exception 'request_reused' using errcode='22023'; end if;
    return jsonb_build_object('revision',replay.revision);
  end if;
  select * into old from public.action_collection_part_decisions where participant_id=p.id order by revision desc limit 1;
  perform 1 from public.organizations where id in (p_org,old.organization_id) order by id for update;
  select exists(select 1 from public.user_roles where user_id=p_actor and role in ('admin','godmode')) into admin;
  manager:=old.organization_id is not null and coalesce(public.organization_actor_role(old.organization_id,p_actor),'') in ('owner','manager');
  if p.user_id<>p_actor and not (admin or manager) then raise exception 'decision_forbidden' using errcode='42501'; end if;
  if p.user_id<>p_actor and nullif(btrim(p_reason),'') is null then raise exception 'reason_required' using errcode='22023'; end if;
  if p.user_id<>p_actor and manager and not admin and p_decision<>'collective' and p_org is distinct from old.organization_id then
    raise exception 'manager_scope_forbidden' using errcode='42501'; end if;
  if p_decision='organization' and not private.collection_part_action_destination_allowed(p_action,p_org,p.user_id) then
    raise exception 'destination_forbidden' using errcode='42501'; end if;
  s:=private.collection_distribution_source(p_action);
  if s->>'revision' is distinct from p_source or coalesce(old.revision,0) is distinct from p_expected then
    raise exception 'revision_conflict' using errcode='PT409'; end if;
  if p.collection_status='not_collected' or (p.collection_status is distinct from 'collected' and
    p.individual_waste_kg is null and p.individual_cigarette_butts_count is null and p.individual_cigarette_butts_mass_kg is null) then
    raise exception 'collection_evidence_required' using errcode='22023'; end if;
  next_revision:=coalesce(old.revision,0)+1;
  insert into public.action_collection_part_decisions(participant_id,revision,request_id,actor,decision,organization_id,source_revision,reason,contribution_origin)
    values(p.id,next_revision,p_request,p_actor,p_decision,p_org,p_source,p_reason,
      case when p_org is null then null when public.organization_actor_role(p_org,p.user_id) is null then 'external' else 'internal' end);
  return jsonb_build_object('revision',next_revision);
end $$;

create function public.read_collection_part_audit(p_action uuid,p_actor text,p_participant uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare p public.action_participants; d public.action_collection_part_decisions; is_admin boolean;
begin
  select * into p from public.action_participants where id=p_participant and action_id=p_action;
  if not found then raise exception 'participation_unavailable' using errcode='P0002'; end if;
  select * into d from public.action_collection_part_decisions where participant_id=p.id order by revision desc limit 1;
  select exists(select 1 from public.user_roles where user_id=p_actor and role in ('admin','godmode')) into is_admin;
  if p.user_id is distinct from p_actor and not is_admin and
     (d.organization_id is null or coalesce(public.organization_actor_role(d.organization_id,p_actor),'') not in ('owner','manager')) then
    raise exception 'audit_forbidden' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('revision',x.revision,'decision',x.decision,
    'organizationId',x.organization_id,'createdAt',x.created_at,'reason',x.reason,'actor',case when is_admin then x.actor else null end)
    order by x.revision) from public.action_collection_part_decisions x where x.participant_id=p.id
    and (is_admin or p.user_id=p_actor or x.organization_id=d.organization_id)),'[]'::jsonb);
end $$;

create function public.set_external_collection_parts(p_org uuid,p_actor text,p_open boolean,p_request uuid default null)
returns boolean language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  perform public.organization_lock_enabled(p_org);
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager') then
    raise exception 'organization_forbidden' using errcode='42501'; end if;
  if p_open is not null then
    if p_request is null then raise exception 'request_required' using errcode='22023'; end if;
    if not public.organization_audit_replay(p_request,p_org,p_actor,'collection_external_setting',jsonb_build_object('open',p_open)) then
      update public.organizations set accepts_external_collection_parts=p_open where id=p_org;
      insert into public.organization_audit(request_id,organization_id,actor_clerk_id,operation,payload)
        values(p_request,p_org,p_actor,'collection_external_setting',jsonb_build_object('open',p_open));
    end if;
  end if;
  return (select accepts_external_collection_parts from public.organizations where id=p_org);
end $$;

create function public.list_collection_distribution_actions(p_actor text,p_org uuid)
returns uuid[] language plpgsql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare ids uuid[];
begin
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager') then
    raise exception 'organization_forbidden' using errcode='42501'; end if;
  select array_agg(id order by id) into ids from (
    select a.id from public.actions a join public.organizations o on o.id=p_org
    join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    where a.data_provenance='real' and a.status='approved' and a.action_phase='post_action_complete' and a.published_at is not null
      and a.moderation_visibility is distinct from 'hidden' and (
       a.organizer_id::text=o.organizer_ref or
       a.preparation_data #> '{organizationalRelations,coorganizers}' @> jsonb_build_array(jsonb_build_object('organizerId',o.organizer_ref)) or
       a.preparation_data #> '{organizationalRelations,partners}' @> jsonb_build_array(jsonb_build_object('directoryEntryId',e.id)) or
       exists(select 1 from public.action_collection_part_decisions d join public.action_participants p on p.id=d.participant_id
         where p.action_id=a.id and d.organization_id=p_org)
      ) order by a.id limit 501
  ) q;
  if coalesce(cardinality(ids),0)>500 then raise exception 'action_limit' using errcode='22023'; end if;
  return coalesce(ids,'{}'::uuid[]);
end $$;

create function public.list_my_collection_distribution_actions(p_actor text)
returns uuid[] language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
declare ids uuid[];
begin
  if nullif(btrim(p_actor),'') is null then raise exception 'actor_required' using errcode='42501'; end if;
  select array_agg(id order by id) into ids from (
    select a.id from public.actions a join public.action_participants p on p.action_id=a.id
    where p.user_id=p_actor and p.participation_status='confirmed' and a.data_provenance='real' and a.status='approved'
      and a.action_phase='post_action_complete' and a.published_at is not null
      and a.moderation_visibility is distinct from 'hidden' order by a.id limit 501
  ) q;
  if coalesce(cardinality(ids),0)>500 then raise exception 'action_limit' using errcode='22023'; end if;
  return coalesce(ids,'{}'::uuid[]);
end $$;

revoke all on function private.collection_distribution_structures(public.actions),private.collection_distribution_source(uuid),
  private.collection_part_destination_allowed(uuid,text),private.collection_part_action_destination_allowed(uuid,uuid,text) from public,anon,authenticated,service_role;
revoke all on function public.read_collection_distribution(uuid,text,uuid,boolean),
  public.set_collection_part_decision(uuid,text,uuid,uuid,text,integer,text,uuid,text),
  public.list_my_collection_distribution_actions(text),public.read_collection_part_audit(uuid,text,uuid),public.set_external_collection_parts(uuid,text,boolean,uuid),public.list_collection_distribution_actions(text,uuid)
  from public,anon,authenticated;
grant execute on function public.read_collection_distribution(uuid,text,uuid,boolean),
  public.set_collection_part_decision(uuid,text,uuid,uuid,text,integer,text,uuid,text),
  public.list_my_collection_distribution_actions(text),public.read_collection_part_audit(uuid,text,uuid),
  public.set_external_collection_parts(uuid,text,boolean,uuid),public.list_collection_distribution_actions(text,uuid) to service_role;