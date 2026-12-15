-- Eligible accepted associations share the verified organization membership boundary.
create or replace function public.organization_actor_role(p_org uuid,p_actor text)
returns text language sql stable security definer set search_path=public,pg_temp as $$
  select m.member_role
    from public.organization_memberships m
    join public.organizations o on o.id=m.organization_id
    join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    join public.partner_onboarding_requests p on p.id=e.source_request_id
   where m.organization_id=p_org and m.clerk_user_id=p_actor and m.state='active'
     and o.disabled_at is null and e.publication_status='accepted' and p.status='accepted'
     and p.organization_type in ('entreprise','commerce','association')
     and (m.site_id is null or exists (
       select 1 from public.organization_sites s where s.organization_id=p_org and s.id=m.site_id and s.archived_at is null
     ))
$$;

create or replace function public.organization_lock_enabled(p_org uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform 1 from public.organizations o
    join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    join public.partner_onboarding_requests p on p.id=e.source_request_id
    where o.id=p_org and o.disabled_at is null and e.publication_status='accepted' and p.status='accepted'
      and p.organization_type in ('entreprise','commerce','association') for update of o for share of e,p;
  if not found then raise exception using errcode='42501',message='organization unavailable'; end if;
end $$;

create or replace function public.bootstrap_organization(p_entry text,p_ref text,p_actor text,p_request uuid)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_owner text; v_org uuid; v_existing_ref text;
begin
  if nullif(btrim(p_actor),'') is null or nullif(btrim(p_ref),'') is null then raise exception using errcode='22023',message='invalid input'; end if;
  select p.submitted_by_user_id into v_owner
    from public.partner_annuaire_entries e join public.partner_onboarding_requests p on p.id=e.source_request_id
    where e.id=p_entry and e.publication_status='accepted' and p.status='accepted' and p.organization_type in ('entreprise','commerce','association') for update of e,p;
  if not found then raise exception using errcode='42501',message='verified mandate required'; end if;
  select o.id,o.organizer_ref into v_org,v_existing_ref from public.organizations o where o.partner_entry_id=p_entry;
  if found then
    if v_existing_ref<>p_ref then raise exception using errcode='22023',message='identity conflict'; end if;
    return v_org;
  end if;
  insert into public.organizations(partner_entry_id,organizer_ref,verified_by_clerk_id)
    values(p_entry,p_ref,p_actor) returning id into v_org;
  insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
    values(v_org,v_owner,'owner','active');
  insert into public.organization_audit(request_id,organization_id,actor_clerk_id,operation,payload)
    values(p_request,v_org,p_actor,'bootstrap',jsonb_build_object('entry',p_entry,'ref',p_ref));
  return v_org;
end $$;

create or replace function public.list_organization_bootstrap_queue()
returns table(entry_id text,organization_name text,organization_type text,legal_identity text,submitted_by_clerk_id text)
language sql stable security definer set search_path=public,pg_temp as $$
  select e.id,p.organization_name,p.organization_type,p.legal_identity,p.submitted_by_user_id
    from public.partner_annuaire_entries e
    join public.partner_onboarding_requests p on p.id=e.source_request_id
   where e.publication_status='accepted'
     and p.status='accepted'
     and p.organization_type in ('entreprise','commerce','association')
     and not exists (select 1 from public.organizations o where o.partner_entry_id=e.id)
   order by e.reviewed_at desc nulls last,e.id
   limit 101
$$;
