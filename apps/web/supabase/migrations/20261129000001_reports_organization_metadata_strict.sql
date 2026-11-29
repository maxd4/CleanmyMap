-- PURPOSE: reject organization report rows whose persisted scope metadata is missing, null, or inconsistent.
-- CALLER: database constraint on report_generations writes.
-- AUTHORIZATION_BOUNDARY: this constrains integrity only; current organization permissions remain enforced by application scope checks.
-- IDEMPOTENCY: replace the named forward constraint deterministically.
-- ATOMICITY: one transactional DDL change; invalid existing rows abort the migration without partial application.
-- FAILURE_BEHAVIOR: malformed organization metadata raises check_violation; non-organization rows retain null organization columns.
-- SEARCH_PATH: no SECURITY DEFINER function.
-- GRANTS: no privilege changes.

alter table public.report_generations
  drop constraint if exists report_generations_organization_scope_consistency;

alter table public.report_generations
  add constraint report_generations_organization_scope_consistency
  check (
    (
      scope_kind = 'organization'
      and (
        organization_id is not null
        and organization_from is not null
        and organization_to is not null
        and organization_from <= organization_to
        and period_id = 'custom_range'
        and scope_value = organization_id::text
        and jsonb_typeof(snapshot) = 'object'
        and jsonb_typeof(snapshot -> 'snapshotMetadata') = 'object'
        and (snapshot -> 'snapshotMetadata') ? 'scope'
        and jsonb_typeof(snapshot #> '{snapshotMetadata,scope}') = 'object'
        and (snapshot #> '{snapshotMetadata,scope}') ? 'kind'
        and (snapshot #> '{snapshotMetadata,scope}') ? 'value'
        and (snapshot #> '{snapshotMetadata,scope}') ? 'label'
        and jsonb_typeof(snapshot #> '{snapshotMetadata,scope,kind}') = 'string'
        and jsonb_typeof(snapshot #> '{snapshotMetadata,scope,value}') = 'string'
        and jsonb_typeof(snapshot #> '{snapshotMetadata,scope,label}') = 'string'
        and snapshot #>> '{snapshotMetadata,scope,kind}' = 'organization'
        and snapshot #>> '{snapshotMetadata,scope,value}' = organization_id::text
        and snapshot #>> '{snapshotMetadata,scope,label}' = scope_label
        and (snapshot -> 'snapshotMetadata') ? 'organizationScope'
        and jsonb_typeof(snapshot #> '{snapshotMetadata,organizationScope}') = 'object'
        and (snapshot #> '{snapshotMetadata,organizationScope}') ? 'organizationId'
        and (snapshot #> '{snapshotMetadata,organizationScope}') ? 'siteId'
        and (snapshot #> '{snapshotMetadata,organizationScope}') ? 'campaignId'
        and (snapshot #> '{snapshotMetadata,organizationScope}') ? 'from'
        and (snapshot #> '{snapshotMetadata,organizationScope}') ? 'to'
        and jsonb_typeof(snapshot #> '{snapshotMetadata,organizationScope,organizationId}') = 'string'
        and snapshot #>> '{snapshotMetadata,organizationScope,organizationId}' = organization_id::text
        and (
          (jsonb_typeof(snapshot #> '{snapshotMetadata,organizationScope,siteId}') = 'null' and organization_site_id is null)
          or (jsonb_typeof(snapshot #> '{snapshotMetadata,organizationScope,siteId}') = 'string'
            and organization_site_id is not null
            and snapshot #>> '{snapshotMetadata,organizationScope,siteId}' = organization_site_id::text)
        )
        and (
          (jsonb_typeof(snapshot #> '{snapshotMetadata,organizationScope,campaignId}') = 'null' and organization_campaign_id is null)
          or (jsonb_typeof(snapshot #> '{snapshotMetadata,organizationScope,campaignId}') = 'string'
            and organization_campaign_id is not null
            and snapshot #>> '{snapshotMetadata,organizationScope,campaignId}' = organization_campaign_id::text)
        )
        and jsonb_typeof(snapshot #> '{snapshotMetadata,organizationScope,from}') = 'string'
        and jsonb_typeof(snapshot #> '{snapshotMetadata,organizationScope,to}') = 'string'
        and snapshot #>> '{snapshotMetadata,organizationScope,from}' = organization_from::text
        and snapshot #>> '{snapshotMetadata,organizationScope,to}' = organization_to::text
      ) is true
    )
    or (
      scope_kind <> 'organization'
      and organization_id is null
      and organization_site_id is null
      and organization_campaign_id is null
      and organization_from is null
      and organization_to is null
    )
  );
