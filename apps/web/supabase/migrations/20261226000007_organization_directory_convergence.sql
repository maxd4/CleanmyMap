-- WEB_COMPATIBILITY_REQUIRED: pt409-v1
-- Claims are requests for review. Only the protected administrator endpoint may
-- approve a mandate and create the existing canonical organization identity.
create table public.organization_directory_claims (
  id uuid primary key default gen_random_uuid(),
  entry_id text not null references public.partner_annuaire_entries(id) on delete restrict,
  claimant text not null check (length(btrim(claimant)) between 1 and 255),
  state text not null default 'pending' check (state in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_by text,
  reviewed_at timestamptz,
  unique(entry_id,claimant),
  check ((state='pending') = (reviewed_by is null and reviewed_at is null))
);
alter table public.organization_directory_claims enable row level security;
revoke all on public.organization_directory_claims from public,anon,authenticated,service_role;

create function public.request_organization_directory_claim(p_entry text,p_actor text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_id uuid;
begin
  if nullif(btrim(p_actor),'') is null then raise exception 'invalid actor' using errcode='22023'; end if;
  perform 1 from public.partner_annuaire_entries e join public.partner_onboarding_requests p on p.id=e.source_request_id
    where e.id=p_entry and e.publication_status='accepted' and p.status='accepted'
      and p.organization_type in ('entreprise','commerce','association') for update of e for share of p;
  if not found then raise exception 'entry unavailable' using errcode='42501'; end if;
  if exists(select 1 from public.organizations where partner_entry_id=p_entry) then
    raise exception 'organization already managed' using errcode='23514'; end if;
  insert into public.organization_directory_claims(entry_id,claimant) values(p_entry,p_actor)
    on conflict(entry_id,claimant) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.organization_directory_claims where entry_id=p_entry and claimant=p_actor and state='pending';
    if not found then raise exception 'claim already reviewed' using errcode='23514'; end if;
  end if;
  return v_id;
end $$;

create function public.list_organization_directory_claims()
returns table(claim_id uuid,entry_id text,claimant text,organization_name text,organization_type text,legal_identity text)
language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select c.id,c.entry_id,c.claimant,p.organization_name,p.organization_type,p.legal_identity
    from public.organization_directory_claims c
    join public.partner_annuaire_entries e on e.id=c.entry_id
    join public.partner_onboarding_requests p on p.id=e.source_request_id
    where c.state='pending' and e.publication_status='accepted' and p.status='accepted'
      and p.organization_type in ('entreprise','commerce','association')
    order by c.created_at,c.id limit 101
$$;

-- The server first verifies administrator access, mandate and organizer registry
-- identity. The row locks also serialize against ordinary bootstrap and revocation.
create function public.review_organization_directory_claim(
  p_claim uuid,p_ref text,p_admin text,p_approve boolean,p_request uuid,p_founder boolean
) returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_entry text; v_claim public.organization_directory_claims%rowtype; v_org uuid; v_legal text;
begin
  if nullif(btrim(p_admin),'') is null or p_approve is null or p_request is null then
    raise exception 'invalid review' using errcode='22023'; end if;
  select entry_id into v_entry from public.organization_directory_claims where id=p_claim;
  if not found then raise exception 'claim unavailable' using errcode='42501'; end if;
  select p.legal_identity into v_legal from public.partner_annuaire_entries e
    join public.partner_onboarding_requests p on p.id=e.source_request_id
    where e.id=v_entry and e.publication_status='accepted' and p.status='accepted'
      and p.organization_type in ('entreprise','commerce','association') for update of e for share of p;
  if not found then raise exception 'entry unavailable' using errcode='42501'; end if;
  select * into v_claim from public.organization_directory_claims where id=p_claim for update;
  if v_claim.state<>'pending' then raise exception 'claim reviewed' using errcode='23514'; end if;
  if p_approve then
    if nullif(btrim(p_ref),'') is null or p_ref is distinct from v_legal then
      raise exception 'identity mismatch' using errcode='22023'; end if;
    if exists(select 1 from public.organizations where partner_entry_id=v_entry) then
      raise exception 'organization already managed' using errcode='23514'; end if;
    insert into public.organizations(partner_entry_id,organizer_ref,verified_by_clerk_id)
      values(v_entry,p_ref,p_admin) returning id into v_org;
    insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
      values(v_org,v_claim.claimant,'owner','active');
    insert into public.organization_audit(request_id,organization_id,actor_clerk_id,operation,payload)
      values(p_request,v_org,p_admin,'claim_approved',jsonb_build_object('claim',p_claim,'entry',v_entry));
    if p_founder then
      perform public.initialize_cleanmymap_environmental_report(v_org,p_admin,v_claim.claimant);
    end if;
  end if;
  update public.organization_directory_claims set state=case when p_approve then 'approved' else 'rejected' end,
    reviewed_by=p_admin,reviewed_at=now() where id=p_claim;
  return v_org;
end $$;

-- A verified claimant can be the founder even when another account originally
-- submitted the directory entry. The admin endpoint attests the mandate.
create or replace function public.initialize_cleanmymap_environmental_report(p_org uuid,p_admin text,p_owner text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_report uuid;
begin
  perform public.organization_lock_enabled(p_org);
  if nullif(btrim(p_admin),'') is null or nullif(btrim(p_owner),'') is null
    or public.organization_actor_role(p_org,p_owner) is distinct from 'owner'
    or not exists(select 1 from public.organizations o
      join public.partner_annuaire_entries e on e.id=o.partner_entry_id
      join public.partner_onboarding_requests p on p.id=e.source_request_id
      where o.id=p_org and lower(btrim(p.organization_name))='cleanmymap' and o.verified_by_clerk_id=p_admin)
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

create function public.read_organization_directory_profile(p_org uuid,p_actor text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_result jsonb;
begin
  if public.organization_actor_role(p_org,p_actor) is null then
    raise exception 'organization access denied' using errcode='42501'; end if;
  select jsonb_build_object('entryId',e.id,'description',e.public_data->>'description',
    'websiteUrl',e.public_data->>'websiteUrl') into v_result
    from public.organizations o join public.partner_annuaire_entries e on e.id=o.partner_entry_id where o.id=p_org;
  return v_result;
end $$;

create function public.update_organization_directory_profile(p_org uuid,p_actor text,p_description text,p_website text)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_entry text;
begin
  perform public.organization_lock_enabled(p_org);
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager') then
    raise exception 'organization access denied' using errcode='42501'; end if;
  if p_description is null or length(btrim(p_description)) not between 1 and 1000
    or (p_website is not null and (length(p_website)>2048 or p_website !~ '^https?://[^[:space:]]+$')) then
    raise exception 'invalid public fields' using errcode='22023'; end if;
  select partner_entry_id into v_entry from public.organizations where id=p_org;
  update public.partner_annuaire_entries set public_data=public_data ||
    jsonb_build_object('description',btrim(p_description),'websiteUrl',p_website),updated_at=now()
    where id=v_entry and publication_status='accepted';
end $$;

-- Only public action IDs. The web consumer uses the canonical public action
-- projection. Publication of a report never makes its underlying actions public.
create function public.public_organization_directory_action_ids(p_entry text)
returns table(action_id uuid) language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select a.id from public.organizations o
    join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    join public.partner_onboarding_requests p on p.id=e.source_request_id
    join public.actions a on a.organizer_id=o.organizer_ref and a.organizer_type=public.organization_organizer_type(o.id)
    where o.partner_entry_id=p_entry and o.disabled_at is null and e.publication_status='accepted' and p.status='accepted'
      and p.organization_type in ('entreprise','commerce','association')
      and a.status='approved' and a.action_phase='post_action_complete' and a.published_at is not null and a.cancelled_at is null
      and a.moderation_visibility='visible' and a.access_mode='public'
      and (a.review_state is null or a.review_state in ('not_required','approved'))
      and a.data_provenance='real'
    order by a.action_date desc,a.id desc limit 100
$$;

-- A separate, explicitly published aggregate of the canonical organization
-- report. Existing private PDF/CSV generations remain ineligible for publication.
alter table public.organization_environmental_report_versions
  drop constraint organization_environmental_report_versions_source_check;
alter table public.organization_environmental_report_versions add constraint organization_environmental_report_versions_source_check
  check (source in ('cleanmymap_2027','authorized_declarations','organization_impact'));
create function public.create_organization_impact_report(p_org uuid,p_actor text,p_title text,p_metrics jsonb)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_id uuid; v_key text; v_metric jsonb; v_safe jsonb:='{}'::jsonb; v_total integer;
begin
  perform public.organization_lock_enabled(p_org);
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager') then
    raise exception 'organization access denied' using errcode='42501'; end if;
  if p_title is null or length(btrim(p_title)) not between 1 and 120 or jsonb_typeof(p_metrics)<>'object'
    or jsonb_typeof(p_metrics->'actions') is distinct from 'number' then
    raise exception 'invalid aggregate' using errcode='22023'; end if;
  v_total:=(p_metrics->>'actions')::integer;
  if v_total not between 3 and 500 then raise exception 'insufficient aggregate' using errcode='23514'; end if;
  foreach v_key in array array['massDeclaredKg','butts','participationsCumulative','actionDurationMinutes'] loop
    v_metric:=p_metrics->v_key;
    if jsonb_typeof(v_metric) is distinct from 'object'
      or jsonb_typeof(v_metric->'known') is distinct from 'number'
      or jsonb_typeof(v_metric->'total') is distinct from 'number'
      or (v_metric->>'total')::integer<>v_total
      or (v_metric->>'known')::integer not between 0 and v_total
      or (jsonb_typeof(v_metric->'value') is distinct from 'number' and jsonb_typeof(v_metric->'value') is distinct from 'null')
      or (jsonb_typeof(v_metric->'value')='number' and (v_metric->>'value')::numeric<0) then
      raise exception 'invalid metric' using errcode='22023'; end if;
    v_safe:=v_safe || jsonb_build_object(v_key,jsonb_build_object('value',
      case when (v_metric->>'known')::integer>=3 then v_metric->'value' else 'null'::jsonb end,
      'known',v_metric->'known','total',v_total));
  end loop;
  insert into public.organization_environmental_reports(organization_id,title) values(p_org,btrim(p_title)) returning id into v_id;
  insert into public.organization_environmental_report_versions(report_id,version,source,public_eligible,aggregate,created_by)
    values(v_id,1,'organization_impact',true,jsonb_build_object('source','organization_impact','status','DERIVED',
      'carbonKg',null,'wasteTargetKg',null,'buttsTarget',null,'personHoursTarget',null,'financialTargetEur',null,
      'realized',null,'paidEur',null,'impact',v_safe || jsonb_build_object('actions',v_total)),p_actor);
  return v_id;
end $$;
revoke all on function public.create_organization_impact_report(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.create_organization_impact_report(uuid,text,text,jsonb) to service_role;

create function public.organization_directory_access(p_entry text,p_actor text)
returns uuid language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select o.id from public.organizations o where o.partner_entry_id=p_entry
    and coalesce(public.organization_actor_role(o.id,p_actor),'') in ('owner','manager')
$$;

create function public.public_organization_directory_managed(p_entry text)
returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select exists(select 1 from public.organizations o join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    join public.partner_onboarding_requests p on p.id=e.source_request_id
    where e.id=p_entry and e.publication_status='accepted' and p.status='accepted')
$$;

revoke all on function public.request_organization_directory_claim(text,text),
  public.list_organization_directory_claims(),public.review_organization_directory_claim(uuid,text,text,boolean,uuid,boolean),
  public.read_organization_directory_profile(uuid,text),public.update_organization_directory_profile(uuid,text,text,text),
  public.public_organization_directory_action_ids(text),public.organization_directory_access(text,text),
  public.public_organization_directory_managed(text) from public,anon,authenticated;
grant execute on function public.request_organization_directory_claim(text,text),
  public.list_organization_directory_claims(),public.review_organization_directory_claim(uuid,text,text,boolean,uuid,boolean),
  public.read_organization_directory_profile(uuid,text),public.update_organization_directory_profile(uuid,text,text,text),
  public.public_organization_directory_action_ids(text),public.organization_directory_access(text,text),
  public.public_organization_directory_managed(text) to service_role;
