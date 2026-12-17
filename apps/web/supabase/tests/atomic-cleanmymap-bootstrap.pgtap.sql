begin;
select plan(17);

select ok(not has_function_privilege('authenticated', 'public.bootstrap_organization_atomic(text,text,text,uuid,boolean)', 'EXECUTE'), 'authenticated cannot call atomic bootstrap');
select ok(not has_function_privilege('anon', 'public.bootstrap_organization_atomic(text,text,text,uuid,boolean)', 'EXECUTE'), 'anon cannot call atomic bootstrap');
select ok(has_function_privilege('service_role', 'public.bootstrap_organization_atomic(text,text,text,uuid,boolean)', 'EXECUTE'), 'service_role can call atomic bootstrap');

insert into public.partner_onboarding_requests(
  id, organization_name, organization_type, legal_identity, submitted_by_user_id,
  contact_name, contact_channel, contact_details, motivation, status, creator_state
)
values
  ('80000000-0000-4000-8000-000000000901', 'Alpha Corp', 'entreprise', 'alpha-atomic-ref', 'founder-alpha', 'Contact Alpha', 'email', 'alpha@example.test', 'Bootstrap test', 'accepted', 'accepted'),
  ('80000000-0000-4000-8000-000000000902', 'CleanMyMap', 'association', 'cmm-atomic-ref', 'founder-cmm', 'Contact CMM', 'email', 'cmm@example.test', 'Bootstrap test', 'accepted', 'accepted'),
  ('80000000-0000-4000-8000-000000000903', 'CleanMyMap', 'association', 'cmm-recovery-ref', 'founder-cmm-2', 'Contact CMM 2', 'email', 'cmm2@example.test', 'Bootstrap test', 'accepted', 'accepted');

insert into public.partner_annuaire_entries(id, source_request_id, publication_status, reviewed_at, reviewed_by_user_id, public_data)
values
  ('entry-atomic-alpha', '80000000-0000-4000-8000-000000000901', 'accepted', now(), 'admin-1', '{"name":"Alpha Corp"}'),
  ('entry-atomic-cmm', '80000000-0000-4000-8000-000000000902', 'accepted', now(), 'admin-1', '{"name":"CleanMyMap"}'),
  ('entry-recovery-cmm', '80000000-0000-4000-8000-000000000903', 'accepted', now(), 'admin-1', '{"name":"CleanMyMap"}');

-- 1. Non-CleanMyMap with p_founder=true fails and rolls back completely
select throws_ok(
  $test$select public.bootstrap_organization_atomic('entry-atomic-alpha', 'alpha-atomic-ref', 'admin-1', '00000000-0000-4000-8000-000000000911', true)$test$,
  '42501',
  'verified founder required',
  'founder initialization on non-CleanMyMap rolls back organization creation'
);
select is((select count(*)::integer from public.organizations where partner_entry_id = 'entry-atomic-alpha'), 0, 'rolled back non-CleanMyMap org does not persist');

-- 2. Atomic CleanMyMap bootstrap creates org + owner + published 2027 report
select ok(
  public.bootstrap_organization_atomic('entry-atomic-cmm', 'cmm-atomic-ref', 'admin-1', '00000000-0000-4000-8000-000000000912', true) is not null,
  'atomic bootstrap initializes CleanMyMap organization and report'
);
select is(
  (select count(*)::integer from public.organization_environmental_reports r join public.organizations o on o.id = r.organization_id where o.partner_entry_id = 'entry-atomic-cmm'),
  1,
  'exactly one CleanMyMap report created atomically'
);

-- 3. Idempotent repeat preserves single org/report and does not restore revoked publication
update public.organization_environmental_reports
   set published_version = null
 where organization_id = (select id from public.organizations where partner_entry_id = 'entry-atomic-cmm');

select ok(
  public.bootstrap_organization_atomic('entry-atomic-cmm', 'cmm-atomic-ref', 'admin-1', '00000000-0000-4000-8000-000000000913', true) is not null,
  'repeated atomic bootstrap is idempotent'
);
select is(
  (select published_version from public.organization_environmental_reports r join public.organizations o on o.id = r.organization_id where o.partner_entry_id = 'entry-atomic-cmm'),
  null::integer,
  'idempotent atomic bootstrap does not restore revoked publication'
);

-- 4. Prior partial activation (org without report) stays in queue and recovers atomically
select public.bootstrap_organization('entry-recovery-cmm', 'cmm-recovery-ref', 'admin-1', '00000000-0000-4000-8000-000000000914');
select is(
  (select count(*)::integer from public.list_organization_bootstrap_queue() where entry_id = 'entry-recovery-cmm'),
  1,
  'partially activated CleanMyMap without report stays in bootstrap queue'
);
select ok(
  public.bootstrap_organization_atomic('entry-recovery-cmm', 'cmm-recovery-ref', 'admin-1', '00000000-0000-4000-8000-000000000915', true) is not null,
  'administrative recovery initializes missing CleanMyMap report'
);
select is(
  (select count(*)::integer from public.list_organization_bootstrap_queue() where entry_id = 'entry-recovery-cmm'),
  0,
  'recovered CleanMyMap leaves the bootstrap queue'
);

-- 5. Disabled organization or revoked owner leaves recovery queue and never restores rights implicitly
insert into public.partner_onboarding_requests(
  id, organization_name, organization_type, legal_identity, submitted_by_user_id,
  contact_name, contact_channel, contact_details, motivation, status, creator_state
)
values
  ('80000000-0000-4000-8000-000000000904', 'CleanMyMap', 'association', 'cmm-disabled-ref', 'founder-cmm-3', 'Contact CMM 3', 'email', 'cmm3@example.test', 'Bootstrap test', 'accepted', 'accepted'),
  ('80000000-0000-4000-8000-000000000905', 'CleanMyMap', 'association', 'cmm-revoked-ref', 'founder-cmm-4', 'Contact CMM 4', 'email', 'cmm4@example.test', 'Bootstrap test', 'accepted', 'accepted');

insert into public.partner_annuaire_entries(id, source_request_id, publication_status, reviewed_at, reviewed_by_user_id, public_data)
values
  ('entry-disabled-cmm', '80000000-0000-4000-8000-000000000904', 'accepted', now(), 'admin-1', '{"name":"CleanMyMap"}'),
  ('entry-revoked-cmm', '80000000-0000-4000-8000-000000000905', 'accepted', now(), 'admin-1', '{"name":"CleanMyMap"}');

select public.bootstrap_organization('entry-disabled-cmm', 'cmm-disabled-ref', 'admin-1', '00000000-0000-4000-8000-000000000916');
update public.organizations set disabled_at = now() where partner_entry_id = 'entry-disabled-cmm';
select is(
  (select count(*)::integer from public.list_organization_bootstrap_queue() where entry_id = 'entry-disabled-cmm'),
  0,
  'disabled CleanMyMap organization is excluded from recovery queue'
);
select throws_ok(
  $test$select public.bootstrap_organization_atomic('entry-disabled-cmm', 'cmm-disabled-ref', 'admin-1', '00000000-0000-4000-8000-000000000917', true)$test$,
  '42501',
  null,
  'disabled CleanMyMap organization cannot be recovered'
);

select public.bootstrap_organization('entry-revoked-cmm', 'cmm-revoked-ref', 'admin-1', '00000000-0000-4000-8000-000000000918');
update public.organization_memberships
   set state = 'revoked'
 where organization_id = (select id from public.organizations where partner_entry_id = 'entry-revoked-cmm')
   and clerk_user_id = 'founder-cmm-4';
select is(
  (select count(*)::integer from public.list_organization_bootstrap_queue() where entry_id = 'entry-revoked-cmm'),
  0,
  'revoked owner excludes CleanMyMap from recovery queue'
);
select throws_ok(
  $test$select public.bootstrap_organization_atomic('entry-revoked-cmm', 'cmm-revoked-ref', 'admin-1', '00000000-0000-4000-8000-000000000919', true)$test$,
  '42501',
  'verified founder required',
  'revoked owner cannot recover CleanMyMap report'
);
select is(
  public.organization_actor_role((select id from public.organizations where partner_entry_id = 'entry-revoked-cmm'), 'founder-cmm-4'),
  null::text,
  'failed recovery does not restore revoked owner membership'
);

select * from finish();
rollback;
