begin;
select plan(11);

-- Preparation phase: this migration test does not write user fixtures. The
-- existing aggregate population is inspected under the explicitly authorized role.
set local role service_role;
select ok(
  has_function_privilege('service_role', 'public.admin_action_pollution_reference_records_v1(uuid, integer)', 'EXECUTE'),
  'service_role can read the bounded admin audit RPC'
);
select ok(
  has_function_privilege('service_role', 'public.action_pollution_score_references_v3()', 'EXECUTE'),
  'service_role retains the shared aggregate RPC'
);
select set_config('request.jwt.claims', '{"role":"service_role","sub":"act017-audit-fixture"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
insert into public.actions(
  id, created_by_clerk_id, action_date, location_label, status, action_phase,
  access_mode, moderation_visibility, review_state, data_provenance,
  published_at, waste_kg, cigarette_butts, volunteers_count,
  region_country_code, region_code, region_name
) values (
  '00000000-0000-4000-8000-000000000017', 'act017-audit-fixture', current_date - 2,
  'ACT-017 synthetic audit fixture', 'approved', 'post_action_complete',
  'public', 'visible', 'not_required', 'unknown', null, 12, 24, 2,
  'FR', '94', 'Val-de-Marne'
);
insert into public.action_statistical_versions(
  action_id, version_number, source_updated_at, publication_kind, status,
  action_phase, review_state, access_mode, moderation_visibility,
  data_provenance, action_date, location_label, waste_kg, cigarette_butts,
  volunteers_count, region_country_code, region_code, region_name, is_current
) values (
  '00000000-0000-4000-8000-000000000017', 7, now(), 'legacy_approved_unpublished',
  'approved', 'post_action_complete', 'not_required', 'public', 'visible',
  'unknown', current_date - 2, 'ACT-017 synthetic audit fixture', 12, 24, 2,
  'FR', '94', 'Val-de-Marne', true
);
select ok(true, 'service_role prepared an isolated historical legacy record');

-- JWT execution phase: anon/authenticated must never receive record-level data.
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$select * from public.admin_action_pollution_reference_records_v1(null, 10)$$,
  '42501', null, 'anon cannot read reference-defining records'
);
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"act017-account-a"}', true);
select throws_ok(
  $$select * from public.admin_action_pollution_reference_records_v1(null, 10)$$,
  '42501', null, 'authenticated cannot read reference-defining records'
);
select lives_ok(
  $$select * from public.action_pollution_score_references_v3()$$,
  'authenticated retains only the aggregate public reference RPC'
);
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"act017-account-b"}', true);
select throws_ok(
  $$select * from public.admin_action_pollution_reference_records_v1(null, 10)$$,
  '42501', null, 'authenticated account B cannot read account A records'
);

-- Verification phase: service_role can invoke the bounded projection and the
-- helper remains unavailable to client roles.
reset role;
set local role service_role;
select lives_ok(
  $$select * from public.admin_action_pollution_reference_records_v1(null, 100)$$,
  'service_role can invoke the bounded reference records projection'
);
select is((select waste_per_volunteer from public.admin_action_pollution_reference_records_v1(null, 100)
  where action_id = '00000000-0000-4000-8000-000000000017'), 6::numeric,
  'audit projection reports the exact synthetic historical ratio');
update public.actions set waste_kg = 30
where id = '00000000-0000-4000-8000-000000000017';
select is((select count(*)::integer from public.action_statistical_versions
  where action_id = '00000000-0000-4000-8000-000000000017'), 2,
  'a correction appends one statistical version and retains history');
select is((select publication_kind || ':' || coalesce(published_at::text, 'NULL')
  from public.action_statistical_versions
  where action_id = '00000000-0000-4000-8000-000000000017' and is_current),
  'legacy_approved_unpublished:NULL',
  'corrected legacy version does not invent a publication timestamp');
reset role;
select * from finish();
rollback;
