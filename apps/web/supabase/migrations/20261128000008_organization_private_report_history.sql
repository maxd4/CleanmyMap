-- PURPOSE: permit immutable, private organization reports in the canonical Reports history.
-- CALLER: authenticated Reports generation routes through service_role.
-- AUTHORIZATION_BOUNDARY: application revalidates active organization membership and the full scope on every read.
-- IDEMPOTENCY: constraints and indexes are replaced/created by stable names.
-- ATOMICITY: one forward-only DDL transaction.
-- FAILURE_BEHAVIOR: existing scope and period contracts remain unchanged.
-- GRANTS: existing report_generations service_role-only grants and RLS remain authoritative.

alter table public.report_generations
  drop constraint if exists report_generations_scope_kind_check;

alter table public.report_generations
  add constraint report_generations_scope_kind_check
  check (scope_kind in ('global', 'account', 'association', 'arrondissement', 'single_action', 'organization'));

alter table public.report_generations
  add column if not exists organization_id uuid references public.organizations(id) on delete restrict,
  add column if not exists organization_site_id uuid,
  add column if not exists organization_campaign_id uuid,
  add column if not exists organization_from date,
  add column if not exists organization_to date;

alter table public.report_generations
  add constraint report_generations_organization_site_scope_fk
    foreign key (organization_id, organization_site_id)
    references public.organization_sites(organization_id, id) on delete restrict,
  add constraint report_generations_organization_campaign_scope_fk
    foreign key (organization_id, organization_campaign_id)
    references public.organization_campaigns(organization_id, id) on delete restrict;

create index if not exists idx_report_generations_organization_history
  on public.report_generations (organization_id, generated_at desc, id desc)
  where scope_kind = 'organization';

alter table public.report_generations
  drop constraint if exists report_generations_organization_scope_consistency;

alter table public.report_generations
  add constraint report_generations_organization_scope_consistency
  check (
    (scope_kind = 'organization' and organization_id is not null and organization_from is not null
      and organization_to is not null and organization_from <= organization_to
      and period_id = 'custom_range'
      and scope_value = organization_id::text
      and snapshot #>> '{snapshotMetadata,scope,kind}' = 'organization'
      and snapshot #>> '{snapshotMetadata,scope,value}' = organization_id::text
      and snapshot #>> '{snapshotMetadata,organizationScope,organizationId}' = organization_id::text
      and snapshot #>> '{snapshotMetadata,organizationScope,siteId}' is not distinct from organization_site_id::text
      and snapshot #>> '{snapshotMetadata,organizationScope,campaignId}' is not distinct from organization_campaign_id::text
      and snapshot #>> '{snapshotMetadata,organizationScope,from}' = organization_from::text
      and snapshot #>> '{snapshotMetadata,organizationScope,to}' = organization_to::text)
    or (scope_kind <> 'organization' and organization_id is null and organization_site_id is null
      and organization_campaign_id is null and organization_from is null and organization_to is null)
  );
