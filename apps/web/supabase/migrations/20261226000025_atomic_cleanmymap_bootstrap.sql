-- Make CleanMyMap organization bootstrap and 2027 environmental report
-- initialization atomic, and keep partially activated CleanMyMap mandates
-- visible in the administrative bootstrap queue for safe idempotent recovery.

create or replace function public.bootstrap_organization_atomic(
  p_entry text,
  p_ref text,
  p_actor text,
  p_request uuid,
  p_founder boolean
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_org uuid;
  v_org_name text;
  v_owner text;
begin
  v_org := public.bootstrap_organization(p_entry, p_ref, p_actor, p_request);

  if coalesce(p_founder, false) then
    select p.organization_name, p.submitted_by_user_id
      into v_org_name, v_owner
      from public.partner_annuaire_entries e
      join public.partner_onboarding_requests p on p.id = e.source_request_id
     where e.id = p_entry;

    if not found or lower(btrim(v_org_name)) <> 'cleanmymap' then
      raise exception 'verified founder required' using errcode = '42501';
    end if;

    perform public.initialize_cleanmymap_environmental_report(v_org, p_actor, v_owner);
  end if;

  return v_org;
end $$;

revoke all on function public.bootstrap_organization_atomic(text, text, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.bootstrap_organization_atomic(text, text, text, uuid, boolean) to service_role;

create or replace function public.list_organization_bootstrap_queue()
returns table(entry_id text, organization_name text, organization_type text, legal_identity text, submitted_by_clerk_id text)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select e.id, p.organization_name, p.organization_type, p.legal_identity, p.submitted_by_user_id
    from public.partner_annuaire_entries e
    join public.partner_onboarding_requests p on p.id = e.source_request_id
   where e.publication_status = 'accepted'
     and p.status = 'accepted'
     and p.organization_type in ('entreprise', 'commerce', 'association')
     and (
       not exists (select 1 from public.organizations o where o.partner_entry_id = e.id)
       or (
         lower(btrim(p.organization_name)) = 'cleanmymap'
         and exists (
           select 1 from public.organizations o
           where o.partner_entry_id = e.id
             and not exists (
               select 1
                 from public.organization_environmental_reports r
                 join public.organization_environmental_report_versions v on v.report_id = r.id and v.version = 1
                where r.organization_id = o.id and v.source = 'cleanmymap_2027'
             )
         )
       )
     )
   order by e.reviewed_at desc nulls last, e.id
   limit 101
$$;

revoke all on function public.list_organization_bootstrap_queue() from public, anon, authenticated, service_role;
grant execute on function public.list_organization_bootstrap_queue() to service_role;
