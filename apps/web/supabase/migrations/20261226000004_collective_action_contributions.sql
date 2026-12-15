-- Voluntary report engagement is independent of organization membership.
alter table public.organization_environmental_reports
  add column contributions_open boolean not null default false;

create table public.environmental_report_invites (
  report_id uuid not null references public.organization_environmental_reports(id) on delete cascade,
  actor text not null check (length(btrim(actor)) > 0),
  primary key (report_id, actor)
);
create table public.environmental_report_engagements (
  report_id uuid not null references public.organization_environmental_reports(id) on delete cascade,
  actor text not null check (length(btrim(actor)) > 0),
  active boolean not null,
  primary key (report_id, actor)
);
create table public.environmental_report_action_links (
  action_id uuid primary key references public.actions(id) on delete cascade,
  report_id uuid not null references public.organization_environmental_reports(id) on delete restrict,
  actor text not null,
  publish_aggregate boolean not null default false
);
create index on public.environmental_report_action_links(report_id);
alter table public.environmental_report_invites enable row level security;
alter table public.environmental_report_engagements enable row level security;
alter table public.environmental_report_action_links enable row level security;
revoke all on public.environmental_report_invites, public.environmental_report_engagements,
  public.environmental_report_action_links from public, anon, authenticated, service_role;

create function public.is_public_environmental_report(p_report uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select exists(select 1 from public.organization_environmental_reports r
    join public.organizations o on o.id=r.organization_id and o.disabled_at is null
    join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    join public.partner_onboarding_requests p on p.id=e.source_request_id
    where r.id=p_report and r.published_version is not null
      and e.publication_status='accepted' and p.status='accepted')
$$;
revoke all on function public.is_public_environmental_report(uuid) from public,anon,authenticated;
grant execute on function public.is_public_environmental_report(uuid) to service_role;

-- Lock the report first in every mutation, including publication changes.
create function public.configure_environmental_engagement(
  p_org uuid, p_report uuid, p_actor text, p_open boolean, p_invitee text, p_allow boolean
) returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  perform public.organization_lock_enabled(p_org);
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager') then
    raise exception 'access denied' using errcode='42501'; end if;
  perform 1 from public.organization_environmental_reports where id=p_report and organization_id=p_org for update;
  if not found then raise exception 'report unavailable' using errcode='42501'; end if;
  if p_open is null or (p_invitee is not null and
    (length(btrim(p_invitee)) not between 1 and 255 or p_allow is null)) then
    raise exception 'invalid engagement settings' using errcode='22023'; end if;
  update public.organization_environmental_reports set contributions_open=p_open where id=p_report;
  if p_invitee is not null then
    if p_allow then
      insert into public.environmental_report_invites values(p_report,p_invitee) on conflict do nothing;
    else
      delete from public.environmental_report_invites where report_id=p_report and actor=p_invitee;
      update public.environmental_report_engagements set active=false where report_id=p_report and actor=p_invitee;
      update public.environmental_report_action_links set publish_aggregate=false where report_id=p_report and actor=p_invitee;
    end if;
  end if;
end $$;

create function public.set_environmental_engagement(p_report uuid,p_actor text,p_active boolean)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare r public.organization_environmental_reports%rowtype;
begin
  select * into r from public.organization_environmental_reports where id=p_report for update;
  if not found or p_actor is null or length(btrim(p_actor))=0 or p_active is null then
    raise exception 'report unavailable' using errcode='42501'; end if;
  if p_active and (not r.contributions_open or not exists(
    select 1 from public.organizations o where o.id=r.organization_id and o.disabled_at is null
  ) or (not public.is_public_environmental_report(r.id) and not exists(
    select 1 from public.environmental_report_invites i where i.report_id=r.id and i.actor=p_actor
  ))) then raise exception 'engagement denied' using errcode='42501'; end if;
  if not p_active and not exists(select 1 from public.environmental_report_engagements
    where report_id=p_report and actor=p_actor) then return; end if;
  insert into public.environmental_report_engagements values(p_report,p_actor,p_active)
    on conflict(report_id,actor) do update set active=excluded.active;
  if not p_active then
    update public.environmental_report_action_links set publish_aggregate=false where report_id=p_report and actor=p_actor;
  end if;
end $$;

create function public.list_environmental_engagements(p_actor text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'organizationName',p.organization_name,
    'active',coalesce(g.active,false),'open',r.contributions_open,'public',public.is_public_environmental_report(r.id))
    order by p.organization_name,r.title),'[]'::jsonb)
  from public.organization_environmental_reports r
  left join public.environmental_report_engagements g on g.report_id=r.id and g.actor=p_actor
  join public.organizations o on o.id=r.organization_id and o.disabled_at is null
  join public.partner_annuaire_entries e on e.id=o.partner_entry_id
  join public.partner_onboarding_requests p on p.id=e.source_request_id
  where (r.contributions_open or g.active) and (g.active or exists(select 1 from public.environmental_report_invites i
    where i.report_id=r.id and i.actor=p_actor)) and
    (public.is_public_environmental_report(r.id)
      or exists(select 1 from public.environmental_report_invites i where i.report_id=r.id and i.actor=p_actor))
$$;

-- Only aggregate-consented, currently public actions can enter public projections.
-- The server projects these IDs through the canonical Actions / Reports contracts.
create function public.environmental_report_contribution_ids(p_reports uuid[],p_public boolean)
returns table(report_id uuid,action_id uuid,phase text)
language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select l.report_id,a.id,a.action_phase::text
  from public.environmental_report_action_links l join public.actions a on a.id=l.action_id
  join public.organization_environmental_reports r on r.id=l.report_id
  join public.environmental_report_engagements g on g.report_id=l.report_id and g.actor=l.actor and g.active
  where l.report_id=any(p_reports) and (not p_public or (l.publish_aggregate and public.is_public_environmental_report(r.id)))
    and a.access_mode='public' and a.cancelled_at is null and a.status='approved'
    and a.published_at is not null and a.moderation_visibility='visible'
    and coalesce(a.review_state,'not_required') in ('not_required','approved')
    and a.data_provenance='real' and a.action_phase in ('pre_action','post_action_complete')
  order by l.report_id,a.id limit 501
$$;

revoke all on function public.configure_environmental_engagement(uuid,uuid,text,boolean,text,boolean),
  public.set_environmental_engagement(uuid,text,boolean), public.list_environmental_engagements(text),
  public.environmental_report_contribution_ids(uuid[],boolean) from public,anon,authenticated;
grant execute on function public.configure_environmental_engagement(uuid,uuid,text,boolean,text,boolean),
  public.set_environmental_engagement(uuid,text,boolean), public.list_environmental_engagements(text),
  public.environmental_report_contribution_ids(uuid[],boolean) to service_role;

create or replace function public.create_action_with_relations(
  p_action jsonb,
  p_organizers jsonb,
  p_registrations jsonb,
  p_creator_id text,
  p_client_request_id text default null,
  p_client_request_fingerprint text default null,
  p_organizer_required boolean default true
)
returns table (action_id uuid, replayed boolean)
language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  v_action_id uuid;
  v_replayed boolean;
  v_link jsonb := p_action -> '_enterprise_organization_link';
  v_ai jsonb := p_action -> '_personal_ai_link';
  v_declaration uuid;
  v_collective jsonb := p_action -> '_collective_environmental_link';
  v_report uuid;
begin
  if v_collective is not null then
    if v_ai is not null or jsonb_typeof(v_collective) <> 'object'
      or jsonb_typeof(v_collective -> 'report_id') <> 'string'
      or jsonb_typeof(v_collective -> 'publish_aggregate') <> 'boolean'
      or p_client_request_id is null or coalesce(p_action ->> 'action_phase','') <> 'pre_action'
    then raise exception 'invalid collective action link' using errcode='22023'; end if;
    v_report := (v_collective ->> 'report_id')::uuid;
    perform 1 from public.organization_environmental_reports r
      join public.organizations o on o.id=r.organization_id and o.disabled_at is null
      where r.id=v_report and r.contributions_open
        and (public.is_public_environmental_report(r.id) or exists(select 1 from public.environmental_report_invites i
          where i.report_id=r.id and i.actor=p_creator_id))
        and exists(select 1 from public.environmental_report_engagements g
          where g.report_id=r.id and g.actor=p_creator_id and g.active)
        and (not public.is_public_environmental_report(r.id) or (v_collective ->> 'publish_aggregate')::boolean)
      for share of r;
    if not found then raise exception 'collective engagement unavailable' using errcode='42501'; end if;
  end if;
  perform set_config('cleanmymap.action_creation_provenance', 'real', true);

  select result.action_id, result.replayed
  into v_action_id, v_replayed
  from public.create_action_with_relations_legacy(
    p_action, p_organizers, p_registrations, p_creator_id,
    p_client_request_id, p_client_request_fingerprint, p_organizer_required
  ) result;

  if not coalesce(v_replayed, false) then
    update public.actions
    set action_timezone = coalesce(
      nullif(btrim(p_action ->> 'action_timezone'), ''),
      action_timezone,
      'Europe/Paris'
    )
    where id = v_action_id;
  end if;

  if v_link is not null then
    if jsonb_typeof(v_link) <> 'object'
      or jsonb_typeof(v_link -> 'organization_id') <> 'string'
      or jsonb_typeof(v_link -> 'request_id') <> 'string'
      or (v_link ? 'site_id' and jsonb_typeof(v_link -> 'site_id') not in ('string', 'null'))
    then
      raise exception using errcode = '22023', message = 'invalid organization action link';
    end if;

    perform public.link_organization_action(
      (v_link ->> 'organization_id')::uuid,
      p_creator_id,
      v_action_id,
      nullif(v_link ->> 'site_id', '')::uuid,
      (v_link ->> 'request_id')::uuid
    );
  end if;

  if v_ai is not null then
    if jsonb_typeof(v_ai) <> 'object' or jsonb_typeof(v_ai -> 'projection') <> 'object'
      or coalesce(v_ai -> 'projection' ->> 'version', '') <> 'personal-ai-cleanwalk-link-v1'
      or p_client_request_id is null or coalesce(p_action ->> 'action_phase', '') <> 'pre_action'
    then raise exception 'invalid AI action link' using errcode = '22023'; end if;
    v_declaration := (v_ai ->> 'declaration_id')::uuid;
    perform 1 from public.personal_ai_declarations where id = v_declaration
      and owner_clerk_id = p_creator_id and status = 'ACTIVE' for share;
    if not found then raise exception 'AI declaration access denied' using errcode = '42501'; end if;
    if coalesce(v_replayed, false) then
      if not exists (select 1 from public.personal_ai_action_links where action_id = v_action_id
        and declaration_id = v_declaration and owner_clerk_id = p_creator_id
        and projection = v_ai -> 'projection')
      then raise exception 'AI action replay conflict' using errcode = '23505'; end if;
    else
      update public.personal_ai_declarations set scoped_snapshot = true where id = v_declaration;
      insert into public.personal_ai_action_links(action_id, declaration_id, owner_clerk_id, projection)
        values (v_action_id, v_declaration, p_creator_id, v_ai -> 'projection');
    end if;
  end if;
  if v_collective is not null then
    if coalesce(v_replayed,false) then
      if not exists(select 1 from public.environmental_report_action_links where action_id=v_action_id
        and report_id=v_report and actor=p_creator_id
        and publish_aggregate=(v_collective ->> 'publish_aggregate')::boolean)
      then raise exception 'collective action replay conflict' using errcode='23505'; end if;
    else
      if exists(select 1 from public.personal_ai_action_links where action_id=v_action_id)
      then raise exception 'action already linked' using errcode='23505'; end if;
      insert into public.environmental_report_action_links(action_id,report_id,actor,publish_aggregate)
        values(v_action_id,v_report,p_creator_id,(v_collective ->> 'publish_aggregate')::boolean);
    end if;
  end if;
  return query select v_action_id, v_replayed;
end;
$$;
revoke all on function public.create_action_with_relations(jsonb,jsonb,jsonb,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.create_action_with_relations(jsonb,jsonb,jsonb,text,text,text,boolean) to service_role;

create or replace function public.read_organization_environmental_reports(p_org uuid,p_actor text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager') then
    raise exception 'organization access denied' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(x order by x->>'createdAt' desc) from (
    select jsonb_build_object('id',r.id,'title',r.title,'version',v.version,'aggregate',v.aggregate,
      'open',r.contributions_open,'published',r.published_version=v.version,'createdAt',v.created_at) x
    from public.organization_environmental_reports r join public.organization_environmental_report_versions v on v.report_id=r.id
    where r.organization_id=p_org order by v.created_at desc limit 100) q),'[]'::jsonb);
end $$;

create or replace function public.public_organization_environmental_reports(p_org uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('open',r.contributions_open,'id',r.id,'title',r.title,'version',v.version,'aggregate',v.aggregate)
    order by r.created_at desc),'[]'::jsonb)
  from public.organization_environmental_reports r
  join public.organization_environmental_report_versions v on v.report_id=r.id and v.version=r.published_version
  join public.organizations o on o.id=r.organization_id
  join public.partner_annuaire_entries e on e.id=o.partner_entry_id
  join public.partner_onboarding_requests p on p.id=e.source_request_id
  where r.organization_id=p_org and o.disabled_at is null and e.publication_status='accepted' and p.status='accepted'
$$;

create or replace function public.list_public_organization_environmental_reports()
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select coalesce(jsonb_agg(x),'[]'::jsonb) from (
    select jsonb_build_object('organizationId',o.id,'organizationName',p.organization_name,
      'open',r.contributions_open,'id',r.id,'title',r.title,'version',v.version,'aggregate',v.aggregate) x
    from public.organization_environmental_reports r
    join public.organization_environmental_report_versions v on v.report_id=r.id and v.version=r.published_version
    join public.organizations o on o.id=r.organization_id
    join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    join public.partner_onboarding_requests p on p.id=e.source_request_id
    where o.disabled_at is null and e.publication_status='accepted' and p.status='accepted'
    order by r.created_at desc limit 100
  ) q
$$;
