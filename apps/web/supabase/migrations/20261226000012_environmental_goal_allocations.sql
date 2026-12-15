-- Voluntary allocations. Source quantities are derived by the canonical server
-- distribution projector; the database verifies its source revisions under lock.
-- No historical direct link grants an allocation.
-- WEB_COMPATIBILITY_REQUIRED: pt409-v1
alter function public.save_personal_ai_scoped(text,uuid,jsonb,jsonb,jsonb,jsonb,text,text,boolean,uuid[])
  rename to save_personal_ai_scoped_legacy;
revoke all on function public.save_personal_ai_scoped_legacy(text,uuid,jsonb,jsonb,jsonb,jsonb,text,text,boolean,uuid[])
  from public,anon,authenticated,service_role;
create function public.save_personal_ai_scoped(p_actor text,p_request_id uuid,p_request jsonb,
  p_declaration jsonb,p_quick jsonb,p_snapshot jsonb,p_method text,p_factor text,
  p_personal boolean,p_organizations uuid[])
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare result uuid; org uuid; previous uuid;
begin
  if p_personal is null or p_organizations is null or cardinality(p_organizations)>1
    or p_personal is distinct from (cardinality(p_organizations)=0) then
    raise exception 'exclusive_owner_required' using errcode='22023'; end if;
  if cardinality(p_organizations)=1 then
    org:=p_organizations[1];
    perform public.organization_lock_enabled(org);
    perform 1 from public.organization_memberships where organization_id=org and clerk_user_id=p_actor and state='active' for share;
    if not found or public.organization_actor_role(org,p_actor) is null or not exists(
      select 1 from public.organizations o join public.partner_annuaire_entries e on e.id=o.partner_entry_id
      join public.partner_onboarding_requests p on p.id=e.source_request_id where o.id=org
      and e.publication_status='accepted' and p.status='accepted' and p.organization_type in ('entreprise','commerce','association')) then
      raise exception 'organization_forbidden' using errcode='42501'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor,0));
  select declaration_id into previous from public.personal_ai_link_requests
    where owner_clerk_id=p_actor and request_id=p_request_id;
  -- The existing writer retains period, overlap, provenance and idempotency checks.
  result:=public.save_personal_ai_scoped_legacy(p_actor,p_request_id,p_request,p_declaration,
    p_quick,p_snapshot,p_method,p_factor,true,'{}'::uuid[]);
  -- A replay must never restore a link that was subsequently revoked.
  if previous is not null then return result; end if;
  if org is not null then
    update public.personal_ai_declarations set personal_visibility=false where id=result;
    insert into public.personal_ai_organization_links values(result,org,p_actor) on conflict do nothing;
  end if;
  return result;
end $$;
revoke all on function public.save_personal_ai_scoped(text,uuid,jsonb,jsonb,jsonb,jsonb,text,text,boolean,uuid[])
  from public,anon,authenticated;
grant execute on function public.save_personal_ai_scoped(text,uuid,jsonb,jsonb,jsonb,jsonb,text,text,boolean,uuid[]) to service_role;
create function public.list_personal_ai_destinations(p_actor text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',p.organization_name,'kind',p.organization_type,
    'canManage',public.organization_actor_role(o.id,p_actor) in ('owner','manager')) order by p.organization_name,o.id),'[]'::jsonb)
  from public.organizations o join public.partner_annuaire_entries e on e.id=o.partner_entry_id
  join public.partner_onboarding_requests p on p.id=e.source_request_id
  where o.disabled_at is null and e.publication_status='accepted' and p.status='accepted'
    and p.organization_type in ('entreprise','commerce','association')
    and public.organization_actor_role(o.id,p_actor) is not null
$$;
revoke all on function public.list_personal_ai_destinations(text) from public,anon,authenticated;
grant execute on function public.list_personal_ai_destinations(text) to service_role;

-- Existing multiple-owner declarations remain visible in their historical
-- records. They require explicit resolution before use in a new goal.
create function public.resolve_legacy_personal_ai_owner(p_actor text,p_declaration uuid,p_org uuid,p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare d public.personal_ai_declarations;
begin
  if nullif(btrim(p_reason),'') is null then raise exception 'reason_required' using errcode='22023'; end if;
  select * into d from public.personal_ai_declarations where id=p_declaration and owner_clerk_id=p_actor for update;
  if not found then raise exception 'declaration_forbidden' using errcode='42501'; end if;
  if p_org is not null and not exists(select 1 from public.personal_ai_organization_links where declaration_id=d.id and organization_id=p_org) then
    raise exception 'owner_forbidden' using errcode='42501'; end if;
  insert into public.personal_ai_owner_resolution_audit(declaration_id,actor,previous_links,chosen_org,reason)
    select d.id,p_actor,coalesce(jsonb_agg(organization_id),'[]'::jsonb),p_org,p_reason
    from public.personal_ai_organization_links where declaration_id=d.id;
  delete from public.personal_ai_organization_links where declaration_id=d.id and organization_id is distinct from p_org;
  update public.personal_ai_declarations set personal_visibility=(p_org is null) where id=d.id;
end $$;
create table public.personal_ai_owner_resolution_audit (
  id bigint generated always as identity primary key,
  declaration_id uuid not null references public.personal_ai_declarations(id) on delete restrict,
  actor text not null, previous_links jsonb not null, chosen_org uuid, reason text not null,
  created_at timestamptz not null default now()
);
alter table public.personal_ai_owner_resolution_audit enable row level security;
revoke all on public.personal_ai_owner_resolution_audit from public,anon,authenticated,service_role;
revoke all on function public.resolve_legacy_personal_ai_owner(text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.resolve_legacy_personal_ai_owner(text,uuid,uuid,text) to service_role;

-- A historical declaration with several accounting owners must be resolved
-- before a new organization aggregate can include it.
alter function public.write_organization_environmental_report(uuid,text,uuid,text,text,boolean,integer)
  rename to write_organization_environmental_report_legacy;
revoke all on function public.write_organization_environmental_report_legacy(uuid,text,uuid,text,text,boolean,integer)
  from public,anon,authenticated,service_role;
create function public.write_organization_environmental_report(
  p_org uuid,p_actor text,p_report uuid,p_title text,p_source text,p_publish boolean,p_expected integer)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  perform public.organization_lock_enabled(p_org);
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager') then
    raise exception 'organization_forbidden' using errcode='42501'; end if;
  if p_source='authorized_declarations' and exists(
    select 1 from public.personal_ai_organization_links l join public.personal_ai_declarations d on d.id=l.declaration_id
    where l.organization_id=p_org and d.status='ACTIVE' and (d.personal_visibility or
      (select count(*) from public.personal_ai_organization_links x where x.declaration_id=d.id)>1)
  ) then raise exception 'legacy_ownership_unresolved' using errcode='23514'; end if;
  return public.write_organization_environmental_report_legacy(p_org,p_actor,p_report,p_title,p_source,p_publish,p_expected);
end $$;
revoke all on function public.write_organization_environmental_report(uuid,text,uuid,text,text,boolean,integer)
  from public,anon,authenticated;
grant execute on function public.write_organization_environmental_report(uuid,text,uuid,text,text,boolean,integer) to service_role;
create table public.environmental_goals (
  id uuid primary key default gen_random_uuid(),
  owner_kind text not null check (owner_kind in ('personal','organization')),
  owner_key text not null,
  organization_id uuid references public.organizations(id) on delete restrict,
  current_version integer not null check (current_version>0),
  public_version integer,
  created_by text not null,
  created_at timestamptz not null default now(),
  check ((owner_kind='organization')=(organization_id is not null)),
  check (public_version is null or owner_kind='organization')
);
create table public.environmental_goal_versions (
  goal_id uuid not null references public.environmental_goals(id) on delete restrict,
  version integer not null,
  title text not null check (length(btrim(title)) between 1 and 120),
  targets jsonb not null,
  methodology jsonb not null,
  source_ref jsonb not null,
  actor text not null,
  reason text not null,
  created_at timestamptz not null default now(),
  primary key(goal_id,version)
);
alter table public.environmental_goals add foreign key(id,current_version)
  references public.environmental_goal_versions(goal_id,version) deferrable initially deferred;
alter table public.environmental_goals add foreign key(id,public_version)
  references public.environmental_goal_versions(goal_id,version) deferrable initially deferred;
create table public.environmental_goal_sources (
  owner_kind text not null,
  owner_key text not null,
  action_id uuid not null,
  metric text not null check(metric in ('wasteKg','butts')),
  quantity bigint check(quantity>=0),
  source_revision text not null,
  primary key(owner_kind,owner_key,action_id,metric)
);
create table public.environmental_goal_allocations (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.environmental_goals(id) on delete restrict,
  action_id uuid not null,
  metric text not null check(metric in ('wasteKg','butts')),
  quantity bigint not null check(quantity>=0),
  created_at timestamptz not null default now()
);
create index on public.environmental_goal_allocations(goal_id,metric);
create table public.environmental_goal_events (
  id bigint generated always as identity primary key,
  goal_id uuid not null references public.environmental_goals(id) on delete restrict,
  allocation_id uuid references public.environmental_goal_allocations(id) on delete restrict,
  actor text not null,
  request_id uuid,
  operation text not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
-- Preserve old direct links for history; new actions cannot credit a goal.
create function private.reject_direct_environmental_credit()
returns trigger language plpgsql set search_path=pg_catalog,pg_temp as $$
begin
  raise exception 'use_voluntary_goal_allocation' using errcode='22023';
end $$;
create trigger reject_new_personal_ai_action_credit before insert on public.personal_ai_action_links
  for each row execute function private.reject_direct_environmental_credit();
create trigger reject_new_collective_action_credit before insert on public.environmental_report_action_links
  for each row execute function private.reject_direct_environmental_credit();
revoke all on function private.reject_direct_environmental_credit() from public,anon,authenticated,service_role;
create unique index on public.environmental_goal_events(actor,request_id) where request_id is not null;
alter table public.environmental_goals enable row level security;
alter table public.environmental_goal_versions enable row level security;
alter table public.environmental_goal_sources enable row level security;
alter table public.environmental_goal_allocations enable row level security;
alter table public.environmental_goal_events enable row level security;
revoke all on public.environmental_goals,public.environmental_goal_versions,
  public.environmental_goal_sources,public.environmental_goal_allocations,public.environmental_goal_events
  from public,anon,authenticated,service_role;

create function private.environmental_goal_authorize(k text, owner_id text, actor text)
returns void language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if nullif(btrim(actor),'') is null or k not in ('personal','organization') or
    (k='personal' and owner_id is distinct from actor) then
    raise exception 'goal_forbidden' using errcode='42501'; end if;
  if k='organization' and (not exists(select 1 from public.organizations where id::text=owner_id and disabled_at is null)
    or coalesce(public.organization_actor_role(owner_id::uuid,actor),'') not in ('owner','manager')) then
    raise exception 'goal_forbidden' using errcode='42501'; end if;
end $$;

create function public.set_environmental_goal_publication(p_actor text,p_goal uuid,p_version integer)
returns void language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare g public.environmental_goals;
begin
  select * into g from public.environmental_goals where id=p_goal for update;
  if not found or g.owner_kind<>'organization' then raise exception 'goal_forbidden' using errcode='42501'; end if;
  perform private.environmental_goal_authorize(g.owner_kind,g.owner_key,p_actor);
  if p_version is not null and p_version<>g.current_version then raise exception 'revision_conflict' using errcode='PT409'; end if;
  update public.environmental_goals set public_version=p_version where id=g.id;
  insert into public.environmental_goal_events(goal_id,actor,operation,payload)
    values(g.id,p_actor,'publication',jsonb_build_object('version',p_version));
end $$;

-- A public projection never exposes sources or personal records. Suppress
-- progress if a source changed since its last canonical reconciliation.
create function private.environmental_goal_source_current(a uuid, p_revision text)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare s jsonb; d jsonb;
begin
  s:=private.collection_distribution_source(a);
  select coalesce(jsonb_object_agg(p.id::text,coalesce(x.revision,0)),'{}'::jsonb) into d
    from public.action_participants p left join lateral (
      select revision from public.action_collection_part_decisions where participant_id=p.id order by revision desc limit 1
    ) x on true where p.action_id=a;
  return md5((s->>'revision')||':'||d::text)=p_revision;
exception when no_data_found then return false;
end $$;

create function public.read_public_environmental_goals(p_org uuid default null,p_entry text default null)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
  select coalesce(jsonb_agg(x order by x->>'title'),'[]'::jsonb) from (
    select jsonb_build_object('id',g.id,'organizationId',g.organization_id,'version',g.public_version,
      'title',v.title,'targets',(v.targets-'carbonKg')||jsonb_build_object('carbonKg',null),
      'methodology',jsonb_build_object('collection',v.methodology->>'collection'),
      'progress',case when exists(
        select 1 from public.environmental_goal_allocations a
        left join public.environmental_goal_sources s on s.owner_kind=g.owner_kind and s.owner_key=g.owner_key
          and s.action_id=a.action_id and s.metric=a.metric
        where a.goal_id=g.id and a.quantity>0 and (s.source_revision is null or not private.environmental_goal_source_current(a.action_id,s.source_revision))
      ) then null else coalesce((select jsonb_object_agg(metric,total) from (
        select metric,sum(quantity) total from public.environmental_goal_allocations where goal_id=g.id group by metric
      ) totals),'{}'::jsonb) end) x
    from public.environmental_goals g join public.environmental_goal_versions v on v.goal_id=g.id and v.version=g.public_version
    join public.organizations o on o.id=g.organization_id and o.disabled_at is null
    join public.partner_annuaire_entries e on e.id=o.partner_entry_id and e.publication_status='accepted'
    join public.partner_onboarding_requests p on p.id=e.source_request_id and p.status='accepted'
    where (p_org is null or o.id=p_org) and (p_entry is null or e.id=p_entry)
    order by g.created_at desc limit 100
  ) q
$$;

-- Only server-verified scientific targets are accepted. Source references are
-- checked here again; an organization member cannot adopt a collective plan.
create function private.environmental_goal_source(k text, owner_id text, actor text, kind text, source_id uuid, p_version integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare result jsonb;
begin
  perform private.environmental_goal_authorize(k,owner_id,actor);
  if kind='declaration' then
    select jsonb_build_object('snapshot',d.snapshot,'method',d.methodology_version,'factor',d.factor_version,
      'start',d.period_start_utc,'end',d.period_end_utc,'declaration',d.declaration)
      into result from public.personal_ai_declarations d where d.id=source_id and d.status='ACTIVE' and
      ((k='personal' and d.owner_clerk_id=actor and d.personal_visibility and not exists(
        select 1 from public.personal_ai_organization_links l where l.declaration_id=d.id))
      or (k='organization' and exists(select 1 from public.personal_ai_organization_links l where l.declaration_id=d.id
        and l.organization_id::text=owner_id) and (select count(*) from public.personal_ai_organization_links l where l.declaration_id=d.id)=1));
  elsif kind='report' and k='organization' then
    select jsonb_build_object('aggregate',v.aggregate,'version',v.version,'source',v.source)
      into result from public.organization_environmental_reports r join public.organization_environmental_report_versions v on v.report_id=r.id
      where r.id=source_id and r.organization_id::text=owner_id and v.version=p_version;
  end if;
  if result is null then raise exception 'source_forbidden' using errcode='42501'; end if;
  return jsonb_build_object('data',result,'fingerprint',md5(result::text));
end $$;
create function public.read_environmental_goal_source(k text, owner_id text, actor text, kind text, source_id uuid, p_version integer)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
  select private.environmental_goal_source(k,owner_id,actor,kind,source_id,p_version)
$$;

create function public.adopt_environmental_goal(
  k text, owner_id text, actor text, request_id uuid, goal uuid, expected integer,
  title text, targets jsonb, methodology jsonb, source_ref jsonb, reason text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
#variable_conflict use_variable
declare g public.environmental_goals; v integer; e public.environmental_goal_events; result uuid;
  payload jsonb:=jsonb_build_object('goal',goal,'expected',expected,'title',title,'targets',targets,
    'methodology',methodology,'source',source_ref,'reason',reason,'owner',owner_id,'kind',k);
begin
  perform private.environmental_goal_authorize(k,owner_id,actor);
  if request_id is null or nullif(btrim(reason),'') is null or jsonb_typeof(targets) is distinct from 'object'
    or jsonb_typeof(methodology) is distinct from 'object' or jsonb_typeof(source_ref) is distinct from 'object'
    or length(btrim(title)) not between 1 and 120 then raise exception 'invalid_goal' using errcode='22023'; end if;
  if jsonb_typeof(targets->'wasteKg') is distinct from 'number' or jsonb_typeof(targets->'butts') is distinct from 'number'
    or (targets->>'wasteKg')::numeric<0 or (targets->>'butts')::numeric<0
    or (targets->>'wasteKg')::numeric<>trunc((targets->>'wasteKg')::numeric)
    or (targets->>'butts')::numeric<>trunc((targets->>'butts')::numeric) then
    raise exception 'invalid_targets' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('goal:'||k||':'||owner_id,0));
  select * into e from public.environmental_goal_events x where x.actor=adopt_environmental_goal.actor and x.request_id=adopt_environmental_goal.request_id;
  if found then
    if e.payload<>payload then raise exception 'request_reused' using errcode='23505'; end if;
    return e.goal_id;
  end if;
  if source_ref->>'kind'='declaration' then
    perform 1 from public.personal_ai_declarations where id=(source_ref->>'id')::uuid for share;
  elsif source_ref->>'kind'='report' then
    perform 1 from public.organization_environmental_reports where id=(source_ref->>'id')::uuid for share;
  end if;
  if source_ref->>'fingerprint' is distinct from (private.environmental_goal_source(k,owner_id,actor,
    source_ref->>'kind',(source_ref->>'id')::uuid,(source_ref->>'version')::integer)->>'fingerprint') then
    raise exception 'source_changed' using errcode='PT409'; end if;
  if exists(select 1 from public.environmental_goals z join public.environmental_goal_versions ver
    on ver.goal_id=z.id and ver.version=z.current_version where z.owner_kind=k and z.owner_key=owner_id
    and z.id is distinct from goal and ver.source_ref->>'kind'=source_ref->>'kind'
    and ver.source_ref->>'id'=source_ref->>'id') then
    raise exception 'plan_already_adopted' using errcode='23505'; end if;
  if source_ref->>'kind'='declaration' then
    if not exists(select 1 from public.personal_ai_declarations d where d.id=(source_ref->>'id')::uuid and d.status='ACTIVE'
      and ((k='personal' and d.owner_clerk_id=actor and d.personal_visibility and not exists(
        select 1 from public.personal_ai_organization_links l where l.declaration_id=d.id))
      or (k='organization' and exists(select 1 from public.personal_ai_organization_links l where l.declaration_id=d.id
        and l.organization_id::text=owner_id) and (select count(*) from public.personal_ai_organization_links l where l.declaration_id=d.id)=1)))
    then raise exception 'source_forbidden' using errcode='42501'; end if;
  elsif source_ref->>'kind'='report' then
    if k<>'organization' or not exists(select 1 from public.organization_environmental_reports r
      join public.organization_environmental_report_versions v on v.report_id=r.id
      where r.id=(source_ref->>'id')::uuid and r.organization_id::text=owner_id and v.version=(source_ref->>'version')::integer)
    then raise exception 'source_forbidden' using errcode='42501'; end if;
  else raise exception 'invalid_source' using errcode='22023'; end if;
  if goal is null then
    if expected is not null then raise exception 'invalid_revision' using errcode='22023'; end if;
    if (select count(*) from public.environmental_goals where owner_kind=k and owner_key=owner_id)>=100 then
      raise exception 'goal_limit' using errcode='22023'; end if;
    result:=gen_random_uuid(); v:=1;
    insert into public.environmental_goals values(result,k,owner_id,case when k='organization' then owner_id::uuid end,v,null,actor,now());
  else
    select * into g from public.environmental_goals x where x.id=goal and x.owner_kind=k and x.owner_key=owner_id for update;
    if not found then raise exception 'goal_forbidden' using errcode='42501'; end if;
    if g.current_version is distinct from expected then raise exception 'revision_conflict' using errcode='PT409'; end if;
    result:=goal; v:=g.current_version+1;
    update public.environmental_goals set current_version=v,public_version=null where id=goal;
  end if;
  insert into public.environmental_goal_versions(goal_id,version,title,targets,methodology,source_ref,actor,reason)
    values(result,v,title,targets,methodology,source_ref||jsonb_build_object('snapshot',
      private.environmental_goal_source(k,owner_id,actor,source_ref->>'kind',(source_ref->>'id')::uuid,
        (source_ref->>'version')::integer)->'data'),actor,reason);
  insert into public.environmental_goal_events(goal_id,actor,request_id,operation,payload)
    values(result,actor,request_id,'adopt',payload);
  return result;
end $$;

-- Reconcile only the deficit, newest allocations first. Deleted/ineligible
-- sources have zero admissible quantity. Events preserve the correction history.
create function private.reconcile_environmental_goal_source(k text, owner_id text, a uuid, m text, q bigint, rev text, actor text)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare deficit bigint; x record; cut bigint;
begin
  insert into public.environmental_goal_sources values(k,owner_id,a,m,q,rev)
    on conflict(owner_kind,owner_key,action_id,metric) do update set quantity=excluded.quantity,source_revision=excluded.source_revision;
  select coalesce(sum(t.quantity),0)-coalesce(q,0) into deficit
    from public.environmental_goal_allocations t join public.environmental_goals g on g.id=t.goal_id
    where g.owner_kind=k and g.owner_key=owner_id and t.action_id=a and t.metric=m;
  if deficit<=0 then return; end if;
  for x in select t.* from public.environmental_goal_allocations t join public.environmental_goals g on g.id=t.goal_id
    where g.owner_kind=k and g.owner_key=owner_id and t.action_id=a and t.metric=m and t.quantity>0
    order by t.created_at desc,t.id desc for update of t
  loop
    cut:=least(deficit,x.quantity);
    update public.environmental_goal_allocations set quantity=quantity-cut where id=x.id;
    insert into public.environmental_goal_events(goal_id,allocation_id,actor,operation,payload)
      values(x.goal_id,x.id,actor,'source_correction',jsonb_build_object('quantity',cut,'actionId',a,'metric',m,'revision',rev,'reason','source no longer admissible'));
    insert into public.app_notifications(user_id,type,title,content,payload)
      select recipient,'system','Affectation environnementale corrigée',
        'Une source a changé. Consultez le journal de votre objectif pour connaître la correction.',
        jsonb_build_object('goalId',x.goal_id,'eventType','environmental_goal_correction')
      from (
        select owner_key recipient from public.environmental_goals where id=x.goal_id and owner_kind='personal'
        union
        select m.clerk_user_id from public.environmental_goals g join public.organization_memberships m
          on m.organization_id=g.organization_id and m.state='active' and m.member_role in ('owner','manager')
        where g.id=x.goal_id and g.owner_kind='organization'
      ) recipients;
    deficit:=deficit-cut; exit when deficit=0;
  end loop;
end $$;

-- Synchronization and optional allocation are one transaction. The trusted
-- server supplies projections, never the browser. All source/decision revisions
-- and the complete canonical action set are checked before accepting them.
create function public.sync_environmental_goal_balance(
  k text, owner_id text, actor text, sources jsonb, command jsonb default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare ids uuid[]; supplied uuid[]; a uuid; s jsonb; current_source jsonb; decisions jsonb; m text; q bigint;
  g public.environmental_goals; e public.environmental_goal_events; prior record; amount bigint; remaining bigint;
  take bigint; alloc uuid; metric_name text; req uuid; payload jsonb; result jsonb;
begin
  perform private.environmental_goal_authorize(k,owner_id,actor);
  if jsonb_typeof(sources) is distinct from 'array' or jsonb_array_length(sources)>500 then
    raise exception 'invalid_sources' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('goal:'||k||':'||owner_id,0));
  if k='personal' then ids:=public.list_my_collection_distribution_actions(actor);
  else ids:=public.list_collection_distribution_actions(actor,owner_id::uuid); end if;
  select coalesce(array_agg((x->>'actionId')::uuid order by (x->>'actionId')::uuid),'{}'::uuid[]) into supplied from jsonb_array_elements(sources) x;
  if ids is distinct from supplied then raise exception 'source_set_changed' using errcode='PT409'; end if;
  perform 1 from public.actions where id=any(ids) or id in (
    select action_id from public.environmental_goal_sources where owner_kind=k and owner_key=owner_id)
    order by id for update;
  perform 1 from public.action_participants where action_id=any(ids) order by action_id,id for share;
  -- Recheck after locks, including a concurrent change to the set.
  if (case when k='personal' then public.list_my_collection_distribution_actions(actor)
    else public.list_collection_distribution_actions(actor,owner_id::uuid) end) is distinct from ids then
    raise exception 'source_set_changed' using errcode='PT409'; end if;
  for s in select value from jsonb_array_elements(sources) loop
    a:=(s->>'actionId')::uuid;
    current_source:=private.collection_distribution_source(a);
    select coalesce(jsonb_object_agg(p.id::text,coalesce(d.revision,0)),'{}'::jsonb) into decisions
      from public.action_participants p left join lateral (
        select revision from public.action_collection_part_decisions d where d.participant_id=p.id order by revision desc limit 1
      ) d on true where p.action_id=a;
    if current_source->>'revision' is distinct from s->>'revision' or decisions is distinct from s->'decisions' then
      raise exception 'source_changed' using errcode='PT409'; end if;
    foreach m in array array['wasteKg','butts'] loop
      q:=(s->>m)::bigint;
      if q<0 then raise exception 'invalid_quantity' using errcode='22023'; end if;
      perform private.reconcile_environmental_goal_source(k,owner_id,a,m,q,
        md5((s->>'revision')||':'||(s->'decisions')::text),actor);
    end loop;
  end loop;
  for prior in select * from public.environmental_goal_sources where owner_kind=k and owner_key=owner_id and not(action_id=any(ids)) loop
    perform private.reconcile_environmental_goal_source(k,owner_id,prior.action_id,prior.metric,0,'ineligible',actor);
  end loop;
  if command is not null then
    req:=(command->>'requestId')::uuid; metric_name:=command->>'metric';
    if req is null or metric_name not in ('wasteKg','butts') or nullif(btrim(command->>'reason'),'') is null then
      raise exception 'invalid_command' using errcode='22023'; end if;
    payload:=command||jsonb_build_object('owner',owner_id,'kind',k);
    select * into e from public.environmental_goal_events x where x.actor=sync_environmental_goal_balance.actor and x.request_id=req;
    if found then
      if e.payload<>payload then raise exception 'request_reused' using errcode='23505'; end if;
    else
      select * into g from public.environmental_goals where id=(command->>'goalId')::uuid and owner_kind=k and owner_key=owner_id for update;
      if not found then raise exception 'goal_forbidden' using errcode='42501'; end if;
      if command->>'operation'='revoke' then
        select t.* into prior from public.environmental_goal_allocations t where t.id=(command->>'allocationId')::uuid
          and t.goal_id=g.id and t.metric=metric_name for update;
        if not found then raise exception 'allocation_forbidden' using errcode='42501'; end if;
        amount:=(command->>'quantity')::bigint;
        if amount is null or amount<=0 or amount>prior.quantity then raise exception 'invalid_quantity' using errcode='22023'; end if;
        update public.environmental_goal_allocations set quantity=quantity-amount where id=prior.id;
        insert into public.environmental_goal_events(goal_id,allocation_id,actor,request_id,operation,payload)
          values(g.id,prior.id,actor,req,'revoke',payload);
      elsif command->>'operation'='allocate' then
        if (select count(*) from public.environmental_goal_allocations t join public.environmental_goals z on z.id=t.goal_id
          where z.owner_kind=k and z.owner_key=owner_id)>=1000 then raise exception 'allocation_limit' using errcode='22023'; end if;
        select coalesce(sum(coalesce(s.quantity,0)-coalesce(t.used,0)),0) into remaining
          from public.environmental_goal_sources s left join (
            select a.action_id,a.metric,sum(a.quantity) used from public.environmental_goal_allocations a
              join public.environmental_goals z on z.id=a.goal_id where z.owner_kind=k and z.owner_key=owner_id
              group by a.action_id,a.metric
          ) t on t.action_id=s.action_id and t.metric=s.metric
          where s.owner_kind=k and s.owner_key=owner_id and s.metric=metric_name and s.quantity is not null;
        amount:=case when command->>'quantity'='all' then remaining else (command->>'quantity')::bigint end;
        if amount is null or amount<=0 or amount>remaining then raise exception 'balance_conflict' using errcode='PT409'; end if;
        remaining:=amount;
        for prior in select s.action_id,s.quantity-coalesce(t.used,0) available from public.environmental_goal_sources s
          left join (select a.action_id,sum(a.quantity) used from public.environmental_goal_allocations a
            join public.environmental_goals z on z.id=a.goal_id where z.owner_kind=k and z.owner_key=owner_id and a.metric=metric_name
            group by a.action_id) t on t.action_id=s.action_id
          where s.owner_kind=k and s.owner_key=owner_id and s.metric=metric_name and s.quantity>coalesce(t.used,0)
          order by s.action_id
        loop
          if (select count(*) from public.environmental_goal_allocations t join public.environmental_goals z on z.id=t.goal_id
            where z.owner_kind=k and z.owner_key=owner_id)>=1000 then raise exception 'allocation_limit' using errcode='22023'; end if;
          take:=least(remaining,prior.available);
          insert into public.environmental_goal_allocations(goal_id,action_id,metric,quantity) values(g.id,prior.action_id,metric_name,take) returning id into alloc;
          insert into public.environmental_goal_events(goal_id,allocation_id,actor,operation,payload)
            values(g.id,alloc,actor,'allocate_part',jsonb_build_object('quantity',take,'actionId',prior.action_id,'metric',metric_name));
          remaining:=remaining-take; exit when remaining=0;
        end loop;
        insert into public.environmental_goal_events(goal_id,actor,request_id,operation,payload) values(g.id,actor,req,'allocate',payload);
      else raise exception 'invalid_operation' using errcode='22023'; end if;
    end if;
  end if;
  select jsonb_build_object('goals',coalesce((select jsonb_agg(jsonb_build_object(
    'id',z.id,'version',z.current_version,'title',v.title,'targets',v.targets,'methodology',v.methodology,
    'source',v.source_ref-'snapshot',
    'published',coalesce(z.public_version=z.current_version,false),'progress',coalesce((select jsonb_object_agg(metric,total) from
      (select metric,sum(quantity) total from public.environmental_goal_allocations where goal_id=z.id group by metric) t),'{}'::jsonb),
    'allocations',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'metric',a.metric,'quantity',a.quantity) order by a.created_at desc)
      from public.environmental_goal_allocations a where a.goal_id=z.id),'[]'::jsonb),
    'events',coalesce((select jsonb_agg(jsonb_build_object('operation',e.operation,'payload',e.payload,'at',e.created_at,
      'actor',case when e.operation<>'source_correction' then e.actor end) order by e.id desc)
      from (select * from public.environmental_goal_events where goal_id=z.id order by id desc limit 100) e),'[]'::jsonb)
    ) order by z.created_at desc) from public.environmental_goals z join public.environmental_goal_versions v
      on v.goal_id=z.id and v.version=z.current_version where z.owner_kind=k and z.owner_key=owner_id),'[]'::jsonb),
    'sources',coalesce((select jsonb_agg(jsonb_build_object('metric',metric,'quantity',quantity)) from public.environmental_goal_sources
      where owner_kind=k and owner_key=owner_id),'[]'::jsonb),
    'legacy',case when k='personal' then coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'organizations',
      (select jsonb_agg(l.organization_id order by l.organization_id) from public.personal_ai_organization_links l where l.declaration_id=d.id)))
      from public.personal_ai_declarations d where d.owner_clerk_id=actor and exists(
        select 1 from public.personal_ai_organization_links l where l.declaration_id=d.id)
      and (d.personal_visibility or (select count(*) from public.personal_ai_organization_links l where l.declaration_id=d.id)>1)),
      '[]'::jsonb) else '[]'::jsonb end) into result;
  return result;
end $$;

-- A participant may recover their share even if an organization has spent it.
-- Reproject that action after the decision, without requiring management rights
-- over its other beneficiaries. Only the server receives the source data.
create function public.refresh_environmental_goal_action(
  p_action uuid,p_actor text,p_org uuid,p_revision text,p_decisions jsonb,p_quantities jsonb)
returns void language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare s jsonb; d jsonb; x record; q bigint; m text; key text;
begin
  perform 1 from public.actions where id=p_action for update;
  perform 1 from public.action_participants where action_id=p_action order by id for share;
  perform public.read_collection_distribution(p_action,p_actor,p_org,true);
  s:=private.collection_distribution_source(p_action);
  select coalesce(jsonb_object_agg(p.id::text,coalesce(x.revision,0)),'{}'::jsonb) into d
    from public.action_participants p left join lateral (
      select revision from public.action_collection_part_decisions where participant_id=p.id order by revision desc limit 1
    ) x on true where p.action_id=p_action;
  if s->>'revision' is distinct from p_revision or d is distinct from p_decisions then
    raise exception 'source_changed' using errcode='PT409'; end if;
  for x in select owner_kind,owner_key,metric from public.environmental_goal_sources
    where action_id=p_action order by owner_kind,owner_key,metric loop
    key:=x.owner_kind||':'||x.owner_key; m:=x.metric;
    q:=case when coalesce((p_quantities->'known'->>m)::boolean,false)=false then null
      when p_quantities->'values'->key is null then 0 else (p_quantities->'values'->key->>m)::bigint end;
    if q<0 then raise exception 'invalid_quantity' using errcode='22023'; end if;
    perform private.reconcile_environmental_goal_source(x.owner_kind,x.owner_key,p_action,m,q,
      md5(p_revision||':'||d::text),p_actor);
  end loop;
end $$;

revoke all on function private.environmental_goal_authorize(text,text,text),
  private.environmental_goal_source(text,text,text,text,uuid,integer),
  private.environmental_goal_source_current(uuid,text),
  private.reconcile_environmental_goal_source(text,text,uuid,text,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function public.read_environmental_goal_source(text,text,text,text,uuid,integer),
  public.refresh_environmental_goal_action(uuid,text,uuid,text,jsonb,jsonb),
  public.set_environmental_goal_publication(text,uuid,integer),public.read_public_environmental_goals(uuid,text),
  public.adopt_environmental_goal(text,text,text,uuid,uuid,integer,text,jsonb,jsonb,jsonb,text),
  public.sync_environmental_goal_balance(text,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.read_environmental_goal_source(text,text,text,text,uuid,integer),
  public.refresh_environmental_goal_action(uuid,text,uuid,text,jsonb,jsonb),
  public.set_environmental_goal_publication(text,uuid,integer),public.read_public_environmental_goals(uuid,text),
  public.adopt_environmental_goal(text,text,text,uuid,uuid,integer,text,jsonb,jsonb,jsonb,text),
  public.sync_environmental_goal_balance(text,text,text,jsonb,jsonb) to service_role;

-- Administrative correction is limited to a named goal and can only reduce
-- an allocation. It never grants an administrator ownership of the balance.
create function public.admin_environmental_goal_audit(p_actor text,p_goal uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
declare result jsonb;
begin
  if not exists(select 1 from public.user_roles where user_id=p_actor and role in ('admin','godmode')) then
    raise exception 'admin_required' using errcode='42501'; end if;
  select jsonb_build_object('id',g.id,'title',v.title,'allocations',coalesce((
    select jsonb_agg(jsonb_build_object('id',a.id,'metric',a.metric,'quantity',a.quantity) order by a.created_at desc)
    from public.environmental_goal_allocations a where a.goal_id=g.id and a.quantity>0),'[]'::jsonb))
    into result from public.environmental_goals g join public.environmental_goal_versions v
      on v.goal_id=g.id and v.version=g.current_version where g.id=p_goal;
  if result is null then raise exception 'goal_missing' using errcode='P0002'; end if;
  return result;
end $$;
create function public.admin_revoke_environmental_allocation(p_actor text,p_goal uuid,p_allocation uuid,
  p_quantity bigint,p_request uuid,p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare g public.environmental_goals; a public.environmental_goal_allocations; e public.environmental_goal_events;
  payload jsonb:=jsonb_build_object('allocationId',p_allocation,'quantity',p_quantity,'reason',p_reason,'goalId',p_goal);
begin
  if not exists(select 1 from public.user_roles where user_id=p_actor and role in ('admin','godmode')) then
    raise exception 'admin_required' using errcode='42501'; end if;
  if p_request is null or p_quantity is null or p_quantity<=0 or nullif(btrim(p_reason),'') is null then
    raise exception 'invalid_correction' using errcode='22023'; end if;
  select * into g from public.environmental_goals where id=p_goal;
  if not found then raise exception 'goal_missing' using errcode='P0002'; end if;
  perform pg_advisory_xact_lock(hashtextextended('goal:'||g.owner_kind||':'||g.owner_key,0));
  select * into e from public.environmental_goal_events where actor=p_actor and request_id=p_request;
  if found then
    if e.operation<>'admin_revoke' or e.payload<>payload then raise exception 'request_reused' using errcode='23505'; end if;
    return;
  end if;
  select * into a from public.environmental_goal_allocations where id=p_allocation and goal_id=p_goal for update;
  if not found or p_quantity>a.quantity then raise exception 'allocation_conflict' using errcode='PT409'; end if;
  update public.environmental_goal_allocations set quantity=quantity-p_quantity where id=a.id;
  insert into public.environmental_goal_events(goal_id,allocation_id,actor,request_id,operation,payload)
    values(g.id,a.id,p_actor,p_request,'admin_revoke',payload);
end $$;
revoke all on function public.admin_environmental_goal_audit(text,uuid),
  public.admin_revoke_environmental_allocation(text,uuid,uuid,bigint,uuid,text) from public,anon,authenticated;
grant execute on function public.admin_environmental_goal_audit(text,uuid),
  public.admin_revoke_environmental_allocation(text,uuid,uuid,bigint,uuid,text) to service_role;
