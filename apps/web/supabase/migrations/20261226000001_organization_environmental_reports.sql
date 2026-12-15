-- Collective environmental reports. Immutable versions; publication exposes only the
-- aggregate projection of the explicitly selected version. RPCs are server-only.
create table public.organization_environmental_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  title text not null check (length(btrim(title)) between 1 and 120),
  published_version integer,
  created_at timestamptz not null default now()
);
create table public.organization_environmental_report_versions (
  report_id uuid not null references public.organization_environmental_reports(id) on delete restrict,
  version integer not null check (version > 0),
  source text not null check (source in ('cleanmymap_2027','authorized_declarations')),
  public_eligible boolean not null,
  aggregate jsonb not null check (jsonb_typeof(aggregate)='object'),
  created_by text not null,
  created_at timestamptz not null default now(),
  primary key (report_id,version)
);
alter table public.organization_environmental_reports add foreign key (id,published_version)
  references public.organization_environmental_report_versions(report_id,version);
alter table public.organization_environmental_reports enable row level security;
alter table public.organization_environmental_report_versions enable row level security;
revoke all on public.organization_environmental_reports, public.organization_environmental_report_versions
  from public,anon,authenticated,service_role;

create function public.cleanmymap_2027_environmental_scenario()
returns jsonb language sql immutable set search_path=pg_catalog,public,pg_temp as $scenario$
 select jsonb_build_object('source','cleanmymap_2027','status','ASSUMPTION',
      'carbonKg',6740,'carbonLowKg',4140,'carbonHighKg',10960,'tokens',150000000000,
      'wasteTargetKg',5400,'buttsTarget',216000,'personHoursTarget',1081,
      'financialTargetEur',310,'realized',null,'paidEur',null)
$scenario$;
revoke all on function public.cleanmymap_2027_environmental_scenario() from public,anon,authenticated,service_role;

create function public.write_organization_environmental_report(
  p_org uuid,p_actor text,p_report uuid,p_title text,p_source text,p_publish boolean,p_expected integer
) returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_id uuid; v_version integer; v_count integer; v_known integer; v_owners integer; v_kg numeric; v_aggregate jsonb;
begin
  perform public.organization_lock_enabled(p_org);
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager') then
    raise exception 'organization access denied' using errcode='42501'; end if;
  if p_title is null or length(btrim(p_title)) not between 1 and 120 or p_publish is null
    or p_source is null or p_source not in ('cleanmymap_2027','authorized_declarations') then
    raise exception 'invalid report' using errcode='22023'; end if;
  if p_report is null then
    if p_expected is not null then raise exception 'invalid version' using errcode='22023'; end if;
    insert into public.organization_environmental_reports(organization_id,title) values(p_org,btrim(p_title)) returning id into v_id;
    v_version:=1;
  else
    select id into v_id from public.organization_environmental_reports where id=p_report and organization_id=p_org for update;
    if not found then raise exception 'report unavailable' using errcode='42501'; end if;
    select max(version) into v_version from public.organization_environmental_report_versions where report_id=v_id;
    if p_expected is distinct from v_version then raise exception 'version conflict' using errcode='23514'; end if;
    v_version:=v_version+1;
    if not exists(select 1 from public.organization_environmental_reports where id=v_id and title=btrim(p_title))
      then raise exception 'title is immutable' using errcode='23514'; end if;
  end if;
  if p_source='cleanmymap_2027' then
    v_aggregate:=public.cleanmymap_2027_environmental_scenario();
  else
    select count(distinct d.owner_clerk_id),count(*),count(case when jsonb_typeof(d.snapshot#>'{physicalTotals,operationalKgCo2e}')='number'
      and (d.snapshot#>>'{physicalTotals,operationalKgCo2e}')::numeric >= 0 then 1 end),
      sum(case when jsonb_typeof(d.snapshot#>'{physicalTotals,operationalKgCo2e}')='number'
      and (d.snapshot#>>'{physicalTotals,operationalKgCo2e}')::numeric >= 0
      then (d.snapshot#>>'{physicalTotals,operationalKgCo2e}')::numeric end)
    into v_owners,v_count,v_known,v_kg from public.personal_ai_organization_links l
      join public.personal_ai_declarations d on d.id=l.declaration_id
      where l.organization_id=p_org and d.status='ACTIVE';
    if v_count=0 or v_count>1000 then raise exception 'declaration scope unavailable' using errcode='23514'; end if;
    v_aggregate:=jsonb_build_object('source','authorized_declarations','status','DERIVED',
      'carbonKg',case when v_count=v_known then v_kg else null end,
      'wasteTargetKg',null,'buttsTarget',null,'personHoursTarget',null,
      'financialTargetEur',null,'realized',null,'paidEur',null);
  end if;
  if p_publish and p_source='authorized_declarations' and coalesce(v_owners,0)<3 then
    raise exception 'insufficient aggregate privacy' using errcode='23514'; end if;
  insert into public.organization_environmental_report_versions(report_id,version,source,aggregate,created_by,public_eligible)
    values(v_id,v_version,p_source,v_aggregate,p_actor,p_source='cleanmymap_2027' or coalesce(v_owners,0)>=3);
  if p_publish then
    update public.organization_environmental_reports set published_version=v_version where id=v_id;
  end if;
  return v_id;
end $$;

create function public.set_organization_environmental_publication(p_org uuid,p_actor text,p_report uuid,p_version integer)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  perform public.organization_lock_enabled(p_org);
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager') then
    raise exception 'organization access denied' using errcode='42501'; end if;
  if p_version is not null and not exists(select 1 from public.organization_environmental_report_versions
    where report_id=p_report and version=p_version and public_eligible) then raise exception 'unknown version' using errcode='23514'; end if;
  update public.organization_environmental_reports set published_version=p_version where id=p_report and organization_id=p_org;
  if not found then raise exception 'report unavailable' using errcode='42501'; end if;
end $$;

create function public.read_organization_environmental_reports(p_org uuid,p_actor text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager') then
    raise exception 'organization access denied' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(x order by x->>'createdAt' desc) from (
    select jsonb_build_object('id',r.id,'title',r.title,'version',v.version,'aggregate',v.aggregate,
      'published',r.published_version=v.version,'createdAt',v.created_at) x
    from public.organization_environmental_reports r join public.organization_environmental_report_versions v on v.report_id=r.id
    where r.organization_id=p_org order by v.created_at desc limit 100) q),'[]'::jsonb);
end $$;

-- Re-evaluate the publication pointer and accepted directory evidence on every read.
create function public.public_organization_environmental_reports(p_org uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'version',v.version,'aggregate',v.aggregate)
    order by r.created_at desc),'[]'::jsonb)
  from public.organization_environmental_reports r
  join public.organization_environmental_report_versions v on v.report_id=r.id and v.version=r.published_version
  join public.organizations o on o.id=r.organization_id
  join public.partner_annuaire_entries e on e.id=o.partner_entry_id
  join public.partner_onboarding_requests p on p.id=e.source_request_id
  where r.organization_id=p_org and o.disabled_at is null and e.publication_status='accepted' and p.status='accepted'
$$;
revoke all on function public.write_organization_environmental_report(uuid,text,uuid,text,text,boolean,integer),
 public.set_organization_environmental_publication(uuid,text,uuid,integer),
 public.read_organization_environmental_reports(uuid,text), public.public_organization_environmental_reports(uuid)
 from public,anon,authenticated;
grant execute on function public.write_organization_environmental_report(uuid,text,uuid,text,text,boolean,integer),
 public.set_organization_environmental_publication(uuid,text,uuid,integer),
 public.read_organization_environmental_reports(uuid,text), public.public_organization_environmental_reports(uuid)
 to service_role;


create function public.list_public_organization_environmental_reports()
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select coalesce(jsonb_agg(x),'[]'::jsonb) from (
    select jsonb_build_object('organizationId',o.id,'organizationName',p.organization_name,
      'id',r.id,'title',r.title,'version',v.version,'aggregate',v.aggregate) x
    from public.organization_environmental_reports r
    join public.organization_environmental_report_versions v on v.report_id=r.id and v.version=r.published_version
    join public.organizations o on o.id=r.organization_id
    join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    join public.partner_onboarding_requests p on p.id=e.source_request_id
    where o.disabled_at is null and e.publication_status='accepted' and p.status='accepted'
    order by r.created_at desc limit 100
  ) q
$$;
revoke all on function public.list_public_organization_environmental_reports() from public,anon,authenticated;
grant execute on function public.list_public_organization_environmental_reports() to service_role;

create function public.public_environmental_reports_by_entry(p_entry text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select coalesce((select public.public_organization_environmental_reports(o.id)
   from public.organizations o where o.partner_entry_id=p_entry),'[]'::jsonb)
$$;
revoke all on function public.public_environmental_reports_by_entry(text) from public,anon,authenticated;
grant execute on function public.public_environmental_reports_by_entry(text) to service_role;


-- Explicit administrative attestation of the founder is required at the HTTP
-- boundary. No identity is inferred from a name alone.
create function public.initialize_cleanmymap_environmental_report(p_org uuid,p_admin text,p_owner text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_report uuid;
begin
  perform public.organization_lock_enabled(p_org);
  if nullif(btrim(p_admin),'') is null or nullif(btrim(p_owner),'') is null
    or public.organization_actor_role(p_org,p_owner) is distinct from 'owner'
    or not exists(select 1 from public.organizations o
      join public.partner_annuaire_entries e on e.id=o.partner_entry_id
      join public.partner_onboarding_requests p on p.id=e.source_request_id
      where o.id=p_org and lower(btrim(p.organization_name))='cleanmymap'
        and p.submitted_by_user_id=p_owner and o.verified_by_clerk_id is not null)
    then raise exception 'verified founder required' using errcode='42501'; end if;
  select r.id into v_report from public.organization_environmental_reports r
    join public.organization_environmental_report_versions v on v.report_id=r.id and v.version=1
    where r.organization_id=p_org and v.source='cleanmymap_2027' order by r.created_at limit 1;
  if found then return v_report; end if;
  insert into public.organization_environmental_reports(organization_id,title)
    values(p_org,'Bilan environnemental CleanMyMap 2027') returning id into v_report;
  insert into public.organization_environmental_report_versions(report_id,version,source,public_eligible,aggregate,created_by)
    values(v_report,1,'cleanmymap_2027',true,public.cleanmymap_2027_environmental_scenario(),p_admin);
  update public.organization_environmental_reports set published_version=1 where id=v_report;
  return v_report;
end $$;
revoke all on function public.initialize_cleanmymap_environmental_report(uuid,text,text) from public,anon,authenticated;
grant execute on function public.initialize_cleanmymap_environmental_report(uuid,text,text) to service_role;
