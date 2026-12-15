-- Preserve the existing verified-submitter contract while admitting an
-- administrator-verified directory claimant as the CleanMyMap founder.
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
      where o.id=p_org and lower(btrim(p.organization_name))='cleanmymap'
        and (p.submitted_by_user_id=p_owner or exists (
          select 1 from public.organization_directory_claims c where c.entry_id=e.id and c.claimant=p_owner
            and ((c.state='approved' and c.reviewed_by=p_admin)
              or (c.state='pending' and o.verified_by_clerk_id=p_admin))
        )))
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
