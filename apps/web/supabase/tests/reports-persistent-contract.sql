-- EXECUTED_DB_CONTRACT for Reports persistence, RLS and historical replay.
-- Synthetic fixtures only. The complete contract is rolled back at the end.

begin;

set local role postgres;
do $$
begin
  delete from public.report_generation_publications
   where generation_id = '10000000-0000-4000-8000-000000000001'::uuid;
  delete from public.report_generation_pdf_shares
   where generation_id = '10000000-0000-4000-8000-000000000001'::uuid;
  delete from public.report_generation_pdf_artifacts
   where generation_id = '10000000-0000-4000-8000-000000000001'::uuid;
  delete from public.report_generations
   where id = '10000000-0000-4000-8000-000000000001'::uuid;
  delete from public.report_generations
   where id = '10000000-0000-4000-8000-000000000031'::uuid;
  delete from public.organizations
   where id = '10000000-0000-4000-8000-000000000030'::uuid;
  delete from public.partner_annuaire_entries
   where id = 'reports-persistent-contract-org-entry';
  delete from public.partner_onboarding_requests
   where id = '10000000-0000-4000-8000-000000000032'::uuid;
  insert into public.partner_onboarding_requests (
    id, submitted_by_user_id, organization_name, organization_type, legal_identity,
    contact_name, contact_channel, contact_details, motivation, status, creator_state
  ) values (
    '10000000-0000-4000-8000-000000000032', 'reports-persistent-contract-owner',
    'Synthetic Reports organization', 'entreprise', 'reports-contract-ref',
    'Synthetic contact', 'email', 'reports@example.test', 'SQL contract fixture', 'accepted', 'accepted'
  );
  insert into public.partner_annuaire_entries (
    id, source_request_id, publication_status, reviewed_at, reviewed_by_user_id, public_data
  ) values (
    'reports-persistent-contract-org-entry', '10000000-0000-4000-8000-000000000032',
    'accepted', now(), 'reports-contract-reviewer', '{"name":"Synthetic Reports organization"}'::jsonb
  );
  insert into public.organizations (id, partner_entry_id, organizer_ref, verified_by_clerk_id)
  values ('10000000-0000-4000-8000-000000000030', 'reports-persistent-contract-org-entry', 'reports-persistent-contract-organizer', 'reports-contract-reviewer');
  delete from public.action_media
   where id in (
     '10000000-0000-4000-8000-000000000011'::uuid,
     '10000000-0000-4000-8000-000000000012'::uuid,
     '10000000-0000-4000-8000-000000000013'::uuid,
     '10000000-0000-4000-8000-000000000014'::uuid,
     '10000000-0000-4000-8000-000000000016'::uuid,
     '10000000-0000-4000-8000-000000000017'::uuid,
     '10000000-0000-4000-8000-000000000018'::uuid
   );
end;
$$;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);

do $$
declare
  v_generation_id constant uuid := '10000000-0000-4000-8000-000000000001'::uuid;
  v_artifact_id constant uuid := '10000000-0000-4000-8000-000000000021'::uuid;
  v_org_id constant uuid := '10000000-0000-4000-8000-000000000030'::uuid;
  v_org_generation_id constant uuid := '10000000-0000-4000-8000-000000000031'::uuid;
  v_snapshot jsonb := '{"schemaVersion":2,"kpis":{"actions":2},"availability":{"impact":"observed"}}'::jsonb;
  v_org_snapshot jsonb := jsonb_build_object(
    'schemaVersion', 2,
    'snapshotMetadata', jsonb_build_object(
      'scope', jsonb_build_object('kind', 'organization', 'value', '10000000-0000-4000-8000-000000000030', 'label', 'Synthetic organization'),
      'organizationScope', jsonb_build_object(
        'organizationId', '10000000-0000-4000-8000-000000000030',
        'siteId', null,
        'campaignId', null,
        'from', '2030-01-01',
        'to', '2030-12-31'
      )
    )
  );
  v_invalid_snapshots jsonb[];
  v_invalid_snapshot jsonb;
  v_rejected boolean;
  v_allowed boolean;
  v_quota_day date;
  v_replayed jsonb;
begin
  insert into public.report_generations (
    id, generated_at, created_by_clerk_id, title, filename, period_id,
    scope_kind, scope_value, scope_label, detail_level, modules, snapshot
  ) values (
    v_generation_id, '2030-01-15T12:00:00Z'::timestamptz,
    'reports-persistent-contract-owner', 'Synthetic Reports contract',
    'synthetic-reports-contract.pdf', 'custom_range', 'single_action',
    'synthetic-action', 'Synthetic action', 'default',
    '{"impact":true,"scientific":true}'::jsonb, v_snapshot
  );

  select snapshot into v_replayed
    from public.report_generations where id = v_generation_id;
  if v_replayed <> v_snapshot then
    raise exception 'historical snapshot replay changed the JSON payload';
  end if;

  insert into public.report_generations (
    id, generated_at, created_by_clerk_id, title, filename, period_id,
    scope_kind, scope_value, scope_label, detail_level, modules, snapshot,
    organization_id, organization_from, organization_to
  ) values (
    v_org_generation_id, '2030-01-15T12:00:00Z'::timestamptz,
    'reports-persistent-contract-owner', 'Synthetic organization report',
    'synthetic-organization-report.pdf', 'custom_range', 'organization', v_org_id::text,
    'Synthetic organization', 'default', '{}'::jsonb, v_org_snapshot,
    v_org_id, '2030-01-01', '2030-12-31'
  );
  if not exists(select 1 from public.report_generations where id = v_org_generation_id and scope_kind = 'organization') then
    raise exception 'valid organization report metadata was rejected';
  end if;

  v_invalid_snapshots := array[
    v_org_snapshot #- '{snapshotMetadata,scope,kind}',
    jsonb_set(v_org_snapshot, '{snapshotMetadata,scope,value}', 'null'::jsonb),
    v_org_snapshot #- '{snapshotMetadata,scope,label}',
    v_org_snapshot #- '{snapshotMetadata,organizationScope}',
    v_org_snapshot #- '{snapshotMetadata,organizationScope,siteId}',
    v_org_snapshot #- '{snapshotMetadata,organizationScope,campaignId}',
    jsonb_set(v_org_snapshot, '{snapshotMetadata,organizationScope,organizationId}', 'null'::jsonb),
    jsonb_set(v_org_snapshot, '{snapshotMetadata,scope,kind}', '"site"'::jsonb),
    jsonb_set(v_org_snapshot, '{snapshotMetadata,scope,value}', '"another-organization"'::jsonb),
    jsonb_set(v_org_snapshot, '{snapshotMetadata,scope,label}', '"Forged organization"'::jsonb),
    jsonb_set(v_org_snapshot, '{snapshotMetadata,organizationScope,from}', '"2030-02-01"'::jsonb),
    jsonb_set(v_org_snapshot, '{snapshotMetadata,organizationScope,to}', '"2030-11-30"'::jsonb)
  ];
  foreach v_invalid_snapshot in array v_invalid_snapshots loop
    v_rejected := false;
    begin
      insert into public.report_generations (
        id, generated_at, created_by_clerk_id, title, filename, period_id,
        scope_kind, scope_value, scope_label, detail_level, modules, snapshot,
        organization_id, organization_from, organization_to
      ) values (
        gen_random_uuid(), now(), 'reports-persistent-contract-owner', 'Invalid organization report',
        'invalid-organization-report.pdf', 'custom_range', 'organization', v_org_id::text,
        'Synthetic organization', 'default', '{}'::jsonb, v_invalid_snapshot,
        v_org_id, '2030-01-01', '2030-12-31'
      );
    exception when check_violation then
      v_rejected := true;
    end;
    if not v_rejected then
      raise exception 'organization report accepted missing or null scope metadata: %', v_invalid_snapshot;
    end if;
  end loop;

  -- The metadata constraint and composite foreign keys must reject references
  -- that are internally consistent but point outside the current organization.
  begin
    insert into public.report_generations (
      id, generated_at, created_by_clerk_id, title, filename, period_id,
      scope_kind, scope_value, scope_label, detail_level, modules, snapshot,
      organization_id, organization_site_id, organization_from, organization_to
    ) values (
      gen_random_uuid(), now(), 'reports-persistent-contract-owner', 'Foreign organization',
      'foreign-organization.pdf', 'custom_range', 'organization', '10000000-0000-4000-8000-000000000099',
      'Foreign organization', 'default', '{}'::jsonb,
      jsonb_set(
        jsonb_set(
          jsonb_set(v_org_snapshot, '{snapshotMetadata,scope,value}', '"10000000-0000-4000-8000-000000000099"'::jsonb),
          '{snapshotMetadata,organizationScope,organizationId}', '"10000000-0000-4000-8000-000000000099"'::jsonb
        ),
        '{snapshotMetadata,scope,label}', '"Foreign organization"'::jsonb
      ),
      '10000000-0000-4000-8000-000000000099', null, '2030-01-01', '2030-12-31'
    );
    raise exception 'organization report accepted a missing organization reference';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.report_generations (
      id, generated_at, created_by_clerk_id, title, filename, period_id,
      scope_kind, scope_value, scope_label, detail_level, modules, snapshot,
      organization_id, organization_site_id, organization_from, organization_to
    ) values (
      gen_random_uuid(), now(), 'reports-persistent-contract-owner', 'Foreign site',
      'foreign-site.pdf', 'custom_range', 'organization', v_org_id::text,
      'Synthetic organization', 'default', '{}'::jsonb,
      jsonb_set(v_org_snapshot, '{snapshotMetadata,organizationScope,siteId}', '"10000000-0000-4000-8000-000000000098"'::jsonb),
      v_org_id, '10000000-0000-4000-8000-000000000098', '2030-01-01', '2030-12-31'
    );
    raise exception 'organization report accepted a site reference outside its organization';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.report_generations (
      id, generated_at, created_by_clerk_id, title, filename, period_id,
      scope_kind, scope_value, scope_label, detail_level, modules, snapshot,
      organization_id, organization_campaign_id, organization_from, organization_to
    ) values (
      gen_random_uuid(), now(), 'reports-persistent-contract-owner', 'Foreign campaign',
      'foreign-campaign.pdf', 'custom_range', 'organization', v_org_id::text,
      'Synthetic organization', 'default', '{}'::jsonb,
      jsonb_set(v_org_snapshot, '{snapshotMetadata,organizationScope,campaignId}', '"10000000-0000-4000-8000-000000000097"'::jsonb),
      v_org_id, '10000000-0000-4000-8000-000000000097', '2030-01-01', '2030-12-31'
    );
    raise exception 'organization report accepted a campaign reference outside its organization';
  exception when foreign_key_violation then null;
  end;

  begin
    insert into public.report_generations (
      id, generated_at, created_by_clerk_id, title, filename, period_id,
      scope_kind, scope_value, scope_label, detail_level, modules, snapshot,
      organization_from, organization_to
    ) values (
      gen_random_uuid(), now(), 'reports-persistent-contract-owner',
      'incomplete organization report', 'incomplete-organization.pdf', 'custom_range',
      'organization', '', 'Synthetic organization', 'default', '{}'::jsonb,
      '{"snapshotMetadata":{"scope":{"kind":"organization"}}}'::jsonb,
      '2030-01-01', '2030-12-31'
    );
    raise exception 'organization report without an authorized persisted scope was accepted';
  exception when check_violation then null;
  end;

  begin
    insert into public.report_generations (
      id, generated_at, created_by_clerk_id, title, filename, period_id,
      scope_kind, scope_label, detail_level, modules, snapshot
    ) values (
      gen_random_uuid(), now(), 'reports-persistent-contract-owner',
      'invalid period', 'invalid-period.pdf', 'not-a-current-period',
      'global', 'Synthetic global', 'default', '{}'::jsonb, '{}'::jsonb
    );
    raise exception 'invalid Reports period was accepted';
  exception when check_violation then null;
  end;

  begin
    insert into public.report_generations (
      id, generated_at, created_by_clerk_id, title, filename, period_id,
      scope_kind, scope_label, detail_level, modules, snapshot
    ) values (
      gen_random_uuid(), now(), 'reports-persistent-contract-owner',
      'invalid snapshot', 'invalid-snapshot.pdf', 'full_history',
      'global', 'Synthetic global', 'default', '{}'::jsonb, '[]'::jsonb
    );
    raise exception 'non-object historical snapshot was accepted';
  exception when check_violation then null;
  end;

  begin
    update public.report_generations
       set snapshot = '{"forged":true}'::jsonb
     where id = v_generation_id;
    raise exception 'historical snapshot update was accepted';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.report_generations where id = v_generation_id;
    raise exception 'historical generation delete was accepted';
  exception when insufficient_privilege then null;
  end;

  select allowed, quota_day into v_allowed, v_quota_day
    from public.reserve_report_generation_daily_quota('reports-persistent-contract-quota');
  if not v_allowed then raise exception 'first quota reservation was denied'; end if;
  select allowed into v_allowed
    from public.reserve_report_generation_daily_quota('reports-persistent-contract-quota');
  if v_allowed then raise exception 'repeated quota reservation was accepted'; end if;
  perform public.release_report_generation_daily_quota(
    'reports-persistent-contract-quota', v_quota_day
  );
  select allowed into v_allowed
    from public.reserve_report_generation_daily_quota('reports-persistent-contract-quota');
  if not v_allowed then raise exception 'released quota was not reservable'; end if;

  insert into public.report_generation_pdf_artifacts (
    id, generation_id, created_by_clerk_id, theme, renderer_version,
    storage_path, status
  ) values (
    v_artifact_id, v_generation_id, 'reports-persistent-contract-owner',
    'impact', 'synthetic-renderer-v1',
    'reports/synthetic/impact.pdf', 'rendering'
  );

  update public.report_generation_pdf_artifacts
     set status = 'ready', byte_size = 4096
   where id = v_artifact_id;

  update public.report_generation_pdf_artifacts
     set status = 'failed', byte_size = null, last_error_code = 'synthetic_failure'
   where id = v_artifact_id;

  update public.report_generation_pdf_artifacts
     set status = 'ready', byte_size = 4096, last_error_code = null
   where id = v_artifact_id;

  begin
    insert into public.report_generation_pdf_artifacts (
      id, generation_id, created_by_clerk_id, theme, renderer_version,
      storage_path, status
    ) values (
      gen_random_uuid(), v_generation_id, 'reports-persistent-contract-owner',
      'impact', 'synthetic-renderer-v1', 'reports/synthetic/duplicate.pdf',
      'rendering'
    );
    raise exception 'duplicate PDF artifact variant was accepted';
  exception when unique_violation then null;
  end;

  begin
    update public.report_generation_pdf_artifacts
       set status = 'ready', byte_size = 0
     where id = v_artifact_id;
    raise exception 'zero-byte ready PDF artifact was accepted';
  exception when check_violation then null;
  end;

  insert into public.report_generation_pdf_shares (
    id, generation_id, artifact_id, created_by_clerk_id, theme,
    renderer_version, token_hash, expires_at
  ) values (
    '10000000-0000-4000-8000-000000000031'::uuid, v_generation_id,
    v_artifact_id, 'reports-persistent-contract-owner', 'impact',
    'synthetic-renderer-v1', repeat('a', 64),
    '2030-01-15T13:00:00Z'::timestamptz
  );

  begin
    insert into public.report_generation_pdf_shares (
      generation_id, artifact_id, created_by_clerk_id, theme,
      renderer_version, token_hash, expires_at
    ) values (
      v_generation_id, v_artifact_id, 'reports-persistent-contract-owner',
      'impact', 'synthetic-renderer-v1', repeat('A', 64),
      '2030-01-15T13:00:00Z'::timestamptz
    );
    raise exception 'uppercase PDF share hash was accepted';
  exception when check_violation then null;
  end;

  begin
    insert into public.report_generation_pdf_shares (
      generation_id, artifact_id, created_by_clerk_id, theme,
      renderer_version, token_hash, expires_at, created_at
    ) values (
      v_generation_id, v_artifact_id, 'reports-persistent-contract-owner',
      'impact', 'synthetic-renderer-v1', repeat('b', 64),
      '2030-01-15T11:00:00Z'::timestamptz,
      '2030-01-15T12:00:00Z'::timestamptz
    );
    raise exception 'expired-at-creation PDF share was accepted';
  exception when check_violation then null;
  end;

  insert into public.report_generation_publications (
    id, generation_id, artifact_id, created_by_clerk_id, title, period_id,
    scope_label, theme, published_at, public_author_label
  ) values (
    '10000000-0000-4000-8000-000000000041'::uuid, v_generation_id,
    v_artifact_id, 'reports-persistent-contract-owner',
    'Synthetic published Reports', 'custom_range', 'Synthetic action',
    'impact', '2030-01-15T14:00:00Z'::timestamptz, 'CleanMyMap'
  );

  begin
    insert into public.report_generation_publications (
      generation_id, artifact_id, created_by_clerk_id, title, period_id,
      scope_label, theme
    ) values (
      v_generation_id, v_artifact_id, 'reports-persistent-contract-owner',
      'Duplicate publication', 'custom_range', 'Synthetic action', 'impact'
    );
    raise exception 'duplicate generation publication was accepted';
  exception when unique_violation then null;
  end;

  raise notice 'REPORTS_PERSISTENT_SYNTHETIC_ROWS_INSERTED';
end;
$$;

-- action_media is intentionally client-readable only for the owning identity;
-- server-owned writes and storage validation remain application boundaries.
insert into public.action_media (
  id, action_id, created_by_clerk_id, client_upload_id, storage_path,
  original_name, mime_type, size_bytes, width, height, sort_order, upload_state
) values
  ('10000000-0000-4000-8000-000000000011'::uuid,
   '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71'::uuid,
   'reports-media-owner', 'reports-media-1',
   '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71/10000000-0000-4000-8000-000000000011.jpg',
   'synthetic-1.jpg', 'image/jpeg', 1024, 100, 100, 0, 'ready'),
  ('10000000-0000-4000-8000-000000000012'::uuid,
   '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71'::uuid,
   'reports-media-owner', 'reports-media-2',
   '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71/10000000-0000-4000-8000-000000000012.jpg',
   'synthetic-2.jpg', 'image/jpeg', 1024, 100, 100, 1, 'pending'),
  ('10000000-0000-4000-8000-000000000013'::uuid,
   '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71'::uuid,
   'reports-media-owner', 'reports-media-3',
   '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71/10000000-0000-4000-8000-000000000013.jpg',
   'synthetic-3.jpg', 'image/jpeg', 1024, 100, 100, 2, 'pending');

do $$
begin
  begin
    insert into public.action_media (
      id, action_id, created_by_clerk_id, client_upload_id, storage_path,
      original_name, mime_type, size_bytes, width, height, sort_order, upload_state
    ) values (
      '10000000-0000-4000-8000-000000000014'::uuid,
      '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71'::uuid,
      'reports-media-owner', 'reports-media-4',
      '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71/10000000-0000-4000-8000-000000000014.jpg',
      'synthetic-4.jpg', 'image/jpeg', 1024, 100, 100, 0, 'pending'
    );
    raise exception 'fourth active action media was accepted';
  exception when raise_exception then
    if sqlerrm not like '%more active media for this purpose%' then raise; end if;
  end;

  -- route_reference has an independent active quota of 2 on the same action.
  insert into public.action_media (
    id, action_id, created_by_clerk_id, client_upload_id, storage_path,
    original_name, mime_type, size_bytes, width, height, sort_order, upload_state, purpose
  ) values
    ('10000000-0000-4000-8000-000000000016'::uuid,
     '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71'::uuid,
     'reports-media-owner', 'reports-route-ref-1',
     '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71/10000000-0000-4000-8000-000000000016.jpg',
     'route-ref-1.jpg', 'image/jpeg', 1024, 100, 100, 0, 'ready', 'route_reference'),
    ('10000000-0000-4000-8000-000000000017'::uuid,
     '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71'::uuid,
     'reports-media-owner', 'reports-route-ref-2',
     '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71/10000000-0000-4000-8000-000000000017.jpg',
     'route-ref-2.jpg', 'image/jpeg', 1024, 100, 100, 1, 'pending', 'route_reference');

  begin
    insert into public.action_media (
      id, action_id, created_by_clerk_id, client_upload_id, storage_path,
      original_name, mime_type, size_bytes, width, height, sort_order, upload_state, purpose
    ) values (
      '10000000-0000-4000-8000-000000000018'::uuid,
      '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71'::uuid,
      'reports-media-owner', 'reports-route-ref-3',
      '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71/10000000-0000-4000-8000-000000000018.jpg',
      'route-ref-3.jpg', 'image/jpeg', 1024, 100, 100, 2, 'pending', 'route_reference'
    );
    raise exception 'third active route_reference media was accepted';
  exception when raise_exception then
    if sqlerrm not like '%more active media for this purpose%' then raise; end if;
  end;

  begin
    insert into public.action_media (
      action_id, created_by_clerk_id, client_upload_id, storage_path,
      original_name, mime_type, size_bytes, upload_state, purpose
    ) values (
      '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71'::uuid,
      'reports-media-owner', 'reports-invalid-purpose',
      '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71/invalid-purpose.jpg',
      'invalid-purpose.jpg', 'image/jpeg', 1024, 'pending', 'unknown_purpose'
    );
    raise exception 'unknown action_media purpose was accepted';
  exception when check_violation then null;
  end;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"reports-media-owner"}', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', 'reports-media-owner', true);

do $$
declare
  v_count bigint;
begin
  select count(*) into v_count
    from public.action_media
   where action_id = '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71'::uuid
     and purpose = 'report_photo'
     and upload_state = 'ready';
  if v_count <> 1 then
    raise exception 'media owner did not read exactly its ready evidence';
  end if;
  begin
    insert into public.action_media (
      action_id, created_by_clerk_id, client_upload_id, storage_path,
      original_name, mime_type, size_bytes, upload_state
    ) values (
      '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71'::uuid, 'reports-media-owner',
      'reports-media-direct-insert',
      '6d7f6c3d-7d66-4c95-9e5a-5d2d9efb0b71/10000000-0000-4000-8000-000000000015.jpg',
      'direct.jpg', 'image/jpeg', 1024, 'pending'
    );
    raise exception 'authenticated direct action_media insert was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"reports-media-other"}', true);
select set_config('request.jwt.claim.sub', 'reports-media-other', true);
do $$
begin
  if exists (
    select 1 from public.action_media
     where id = '10000000-0000-4000-8000-000000000011'::uuid
  ) then
    raise exception 'unrelated media identity read another owner evidence';
  end if;
end;
$$;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon","sub":"reports-anonymous"}', true);
select set_config('request.jwt.claim.role', 'anon', true);
do $$
begin
  begin
    execute 'select 1 from public.action_media limit 1';
    raise exception 'anonymous action_media read unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    execute 'select 1 from public.report_generations limit 1';
    raise exception 'anonymous report_generations read unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role postgres;
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.report_generations'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.report_generation_daily_quota'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.report_generation_pdf_artifacts'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.report_generation_pdf_shares'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.report_generation_publications'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.action_media'::regclass) then
    raise exception 'a Reports or action_media table has RLS disabled';
  end if;
  if has_table_privilege('anon', 'public.report_generations', 'SELECT')
     or has_table_privilege('authenticated', 'public.report_generations', 'SELECT')
     or has_table_privilege('anon', 'public.report_generation_pdf_artifacts', 'SELECT')
     or has_table_privilege('authenticated', 'public.report_generation_pdf_artifacts', 'SELECT')
     or has_table_privilege('anon', 'public.report_generation_pdf_shares', 'SELECT')
     or has_table_privilege('authenticated', 'public.report_generation_pdf_shares', 'SELECT')
     or has_table_privilege('anon', 'public.report_generation_publications', 'SELECT')
     or has_table_privilege('authenticated', 'public.report_generation_publications', 'SELECT')
     or has_table_privilege('anon', 'public.action_media', 'SELECT')
     or not has_table_privilege('authenticated', 'public.action_media', 'SELECT') then
    raise exception 'Reports or action_media browser grants do not preserve the server/owner boundary';
  end if;
  if not has_function_privilege('service_role', 'public.reserve_report_generation_daily_quota(text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.reserve_report_generation_daily_quota(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.reserve_report_generation_daily_quota(text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.release_report_generation_daily_quota(text,date)', 'EXECUTE')
     or has_function_privilege('anon', 'public.release_report_generation_daily_quota(text,date)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.release_report_generation_daily_quota(text,date)', 'EXECUTE') then
    raise exception 'Reports quota RPC grants do not preserve the service boundary';
  end if;
end;
$$;

do $$
begin
  raise notice 'EXECUTED_DB_CONTRACT: Reports persistence, RLS, snapshots, quota, PDF artifacts, shares, publications and action_media contract passed';
end;
$$;
rollback;
