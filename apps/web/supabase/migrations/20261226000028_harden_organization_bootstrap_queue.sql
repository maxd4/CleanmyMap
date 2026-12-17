-- Harden list_organization_bootstrap_queue so CleanMyMap recovery entries
-- match initialize_cleanmymap_environmental_report admissibility:
-- organization must not be disabled and the applicant must remain an active owner.
-- Never implicitly restores revoked rights or revoked publications.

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
             and o.disabled_at is null
             and public.organization_actor_role(o.id, p.submitted_by_user_id) = 'owner'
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
