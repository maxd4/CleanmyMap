-- PostgreSQL behavior for private equipment promises, organizer receipts,
-- visibility gates, cancellation, stale revisions and authorization revocation.
begin;
select plan(62);

select has_table('public', 'action_equipment_needs', 'equipment requirements persist per action');
select has_table('public', 'action_equipment_commitments', 'volunteer commitments persist separately');
select has_column('public', 'action_equipment_needs', 'requested_quantity', 'requested quantity is stored explicitly');
select has_column('public', 'action_equipment_needs', 'received_quantity', 'actual receipt is stored separately');
select has_column('public', 'action_equipment_commitments', 'volunteer_clerk_id', 'volunteer identity is private to the server');
select has_column('public', 'action_equipment_commitments', 'cancelled_at', 'commitments support explicit withdrawal');
select ok((select relrowsecurity from pg_class where oid = 'public.action_equipment_needs'::regclass), 'requirements have RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'public.action_equipment_commitments'::regclass), 'commitments have RLS enabled');
select ok(not has_table_privilege('anon', 'public.action_equipment_commitments', 'select'), 'anonymous users cannot read commitments');
select ok(not has_table_privilege('authenticated', 'public.action_equipment_commitments', 'select'), 'authenticated users cannot read other commitments');
select ok(has_function_privilege('service_role', 'public.set_action_equipment_commitment(uuid,uuid,text,integer)', 'execute'), 'server promise mutation RPC is executable');
select ok(not has_function_privilege('authenticated', 'public.set_action_equipment_commitment(uuid,uuid,text,integer)', 'execute'), 'clients cannot call the raw promise RPC');
select ok(not has_function_privilege('service_role', 'public.set_action_equipment_received(uuid,uuid,integer,integer)', 'execute'), 'actor-less receipt RPC is retired');
select ok(has_function_privilege('service_role', 'public.set_action_equipment_received(uuid,uuid,integer,integer,text)', 'execute'), 'identity-bearing receipt RPC is executable');
select ok(not has_function_privilege('authenticated', 'public.set_action_equipment_received(uuid,uuid,integer,integer,text)', 'execute'), 'clients cannot call the raw receipt RPC');
select ok(has_function_privilege('service_role', 'public.cancel_action_equipment_commitment_on_registration_cancel()', 'execute'), 'registration cancellation trigger can retire volunteer promises');

select lives_ok($test$ insert into public.partner_onboarding_requests(
  id, submitted_by_user_id, organization_name, organization_type, legal_identity,
  contact_name, contact_channel, contact_details, motivation, status, creator_state
) values (
  '00000000-0000-4000-8000-000000000841', 'equipment-org-owner', 'Equipment Org', 'entreprise', 'equipment-org-ref',
  'Equipment Owner', 'email', 'equipment@example.test', 'equipment authorization proof', 'accepted', 'accepted'
$test$,'verified organization request fixture inserts');
select lives_ok($test$ insert into public.partner_annuaire_entries(id, source_request_id, publication_status, reviewed_at, reviewed_by_user_id, public_data)
values ('test-equipment-org', '00000000-0000-4000-8000-000000000841', 'accepted', now(), 'equipment-reviewer', '{"name":"Equipment Org"}') $test$,'verified organization directory fixture inserts');
select lives_ok($test$ insert into public.organizations(id, partner_entry_id, organizer_ref, verified_by_clerk_id)
values ('00000000-0000-4000-8000-000000000842', 'test-equipment-org', 'equipment-org-ref', 'equipment-org-owner') $test$,'verified organization fixture inserts');
select lives_ok($test$ insert into public.organization_memberships(organization_id, clerk_user_id, member_role, state)
values ('00000000-0000-4000-8000-000000000842', 'equipment-org-owner', 'owner', 'active') $test$,'organization manager fixture inserts');

select lives_ok($test$ insert into public.actions(
  id, created_by_clerk_id, action_date, event_start_time, event_start_at, published_at,
  moderation_visibility, review_state, status, action_phase, access_mode,
  organizer_type, organizer_id, location_label, latitude, longitude, volunteers_count, duration_minutes
) values
  ('00000000-0000-4000-8000-000000000843', 'equipment-manager', current_date + 10, time '12:00', now() + interval '10 days', now(), 'visible', 'not_required', 'approved', 'pre_action', 'public', 'individual', 'equipment-manager', 'Equipment public A', 48.85, 2.35, 2, 60),
  ('00000000-0000-4000-8000-000000000844', 'equipment-invite-owner', current_date + 11, time '12:00', now() + interval '11 days', now(), 'visible', 'not_required', 'approved', 'pre_action', 'invite_link', 'individual', 'equipment-invite-owner', 'Equipment invite B', 48.86, 2.36, 2, 60),
  ('00000000-0000-4000-8000-000000000845', 'equipment-internal-creator', current_date + 12, time '12:00', now() + interval '12 days', now(), 'visible', 'not_required', 'approved', 'pre_action', 'internal', 'company', 'equipment-org-ref', 'Equipment internal C', 48.87, 2.37, 2, 60),
  ('00000000-0000-4000-8000-000000000846', 'equipment-unrelated-creator', current_date + 13, time '12:00', now() + interval '13 days', now(), 'visible', 'not_required', 'approved', 'pre_action', 'public', 'individual', 'equipment-unrelated-creator', 'Equipment organizer D', 48.88, 2.38, 2, 60) $test$,'Actions and visibility fixture rows insert');
select lives_ok($test$ insert into public.action_organizations(action_id, organization_id, linked_by_clerk_id)
values ('00000000-0000-4000-8000-000000000845', '00000000-0000-4000-8000-000000000842', 'equipment-org-owner') $test$,'internal action organization link fixture inserts');
select lives_ok($test$ insert into public.action_organizers(action_id, organizer_clerk_id, organizer_label, is_primary)
values ('00000000-0000-4000-8000-000000000846', 'equipment-coorganizer', 'Equipment co-organizer', false) $test$,'co-organizer ownership fixture inserts');

select lives_ok($test$ update public.actions set preparation_data = jsonb_build_object('equipmentNeeds', jsonb_build_array(
  jsonb_build_object('id','00000000-0000-4000-8000-000000000851','catalogKey','glovesPairs','quantity',8),
  jsonb_build_object('id','00000000-0000-4000-8000-000000000852','catalogKey','garbageBags','quantity',4)
)) where id = '00000000-0000-4000-8000-000000000843' $test$,'public preparation equipment fixture projects needs');
select lives_ok($test$ update public.actions set preparation_data = jsonb_build_object('equipmentNeeds', jsonb_build_array(
  jsonb_build_object('id','00000000-0000-4000-8000-000000000853','catalogKey','grabbers','quantity',3)
)) where id = '00000000-0000-4000-8000-000000000844' $test$,'invite preparation equipment fixture projects needs');
select lives_ok($test$ update public.actions set preparation_data = jsonb_build_object('equipmentNeeds', jsonb_build_array(
  jsonb_build_object('id','00000000-0000-4000-8000-000000000854','catalogKey','highVisibilityVests','quantity',2)
)) where id = '00000000-0000-4000-8000-000000000845' $test$,'internal preparation equipment fixture projects needs');
select lives_ok($test$ update public.actions set preparation_data = jsonb_build_object('equipmentNeeds', jsonb_build_array(
  jsonb_build_object('id','00000000-0000-4000-8000-000000000855','catalogKey','cigaretteButtBags','quantity',2)
)) where id = '00000000-0000-4000-8000-000000000846' $test$,'co-organizer preparation equipment fixture projects needs');

select is((select requested_quantity from public.action_equipment_needs where id='00000000-0000-4000-8000-000000000851'), 8, 'action preparation creates a persisted equipment need');
update public.actions set preparation_data = jsonb_build_object('equipmentNeeds', jsonb_build_array(
  jsonb_build_object('id','00000000-0000-4000-8000-000000000851','catalogKey','glovesPairs','quantity',9),
  jsonb_build_object('id','00000000-0000-4000-8000-000000000852','catalogKey','garbageBags','quantity',4)
)) where id = '00000000-0000-4000-8000-000000000843';
select is((select revision from public.action_equipment_needs where id='00000000-0000-4000-8000-000000000851'), 2, 'editing an existing need increments its revision');

select lives_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000851','equipment-volunteer-a',2) $test$,'public volunteer creates a commitment');
select lives_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000851','equipment-volunteer-a',2) $test$,'repeating an identical commitment is idempotent');
select is((select count(*)::integer from public.action_equipment_commitments where action_id='00000000-0000-4000-8000-000000000843' and need_id='00000000-0000-4000-8000-000000000851' and volunteer_clerk_id='equipment-volunteer-a'), 1, 'idempotent retries preserve one commitment row');
select lives_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000851','equipment-volunteer-a',3) $test$,'a volunteer can replace their own quantity');
select is((select quantity from public.action_equipment_commitments where action_id='00000000-0000-4000-8000-000000000843' and need_id='00000000-0000-4000-8000-000000000851' and volunteer_clerk_id='equipment-volunteer-a'), 3, 'replacement updates the existing promise');
select lives_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000851','equipment-volunteer-a',0) $test$,'a volunteer can withdraw a commitment');
select lives_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000851','equipment-volunteer-a',0) $test$,'repeated withdrawal is idempotent');
select ok((select cancelled_at is not null and quantity=0 from public.action_equipment_commitments where action_id='00000000-0000-4000-8000-000000000843' and need_id='00000000-0000-4000-8000-000000000851' and volunteer_clerk_id='equipment-volunteer-a'), 'withdrawal is retained as a cancelled row');
select throws_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000853','equipment-volunteer-a',1) $test$,'P0002','action_equipment_need_not_found','a volunteer cannot cross actions by supplying another action need ID');
select is(public.get_action_equipment_needs('00000000-0000-4000-8000-000000000843','equipment-volunteer-b',false)->0->>'pledgedQuantity', null, 'another volunteer never receives aggregate promise totals');
select is(public.get_action_equipment_needs('00000000-0000-4000-8000-000000000843','equipment-volunteer-b',false)->0->>'receivedQuantity', null, 'another volunteer never receives private receipt totals');

select throws_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000844','00000000-0000-4000-8000-000000000853','equipment-invitee',1) $test$,'42501','action_equipment_commitment_access_denied','invite-link promises require a confirmed registration');
insert into public.action_registrations(action_id,user_id,registration_status,registration_source)
values ('00000000-0000-4000-8000-000000000844','equipment-invitee','confirmed','group_form');
select lives_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000844','00000000-0000-4000-8000-000000000853','equipment-invitee',1) $test$,'confirmed invitee can make a promise');
update public.action_registrations set registration_status='cancelled' where action_id='00000000-0000-4000-8000-000000000844' and user_id='equipment-invitee';
select ok((select cancelled_at is not null and quantity=0 from public.action_equipment_commitments where action_id='00000000-0000-4000-8000-000000000844' and need_id='00000000-0000-4000-8000-000000000853' and volunteer_clerk_id='equipment-invitee'), 'cancelling registration withdraws its equipment promise');
select throws_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000844','00000000-0000-4000-8000-000000000853','equipment-invitee',1) $test$,'42501','action_equipment_commitment_access_denied','a cancelled invite registration cannot promise again');

select lives_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000845','00000000-0000-4000-8000-000000000854','equipment-org-owner',1) $test$,'active linked organization owner can access an internal action');
update public.organization_memberships set state='revoked' where organization_id='00000000-0000-4000-8000-000000000842' and clerk_user_id='equipment-org-owner';
select throws_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000845','00000000-0000-4000-8000-000000000854','equipment-org-owner',2) $test$,'42501','action_equipment_commitment_access_denied','revoked organization membership cannot mutate an internal promise');
select is((select quantity from public.action_equipment_commitments where action_id='00000000-0000-4000-8000-000000000845' and need_id='00000000-0000-4000-8000-000000000854' and volunteer_clerk_id='equipment-org-owner'), 1, 'denied internal promise leaves its previous value unchanged');

select lives_ok($test$ select public.set_action_equipment_received('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000851',2,4,'equipment-manager') $test$,'action creator can record a receipt');
select is((select received_quantity from public.action_equipment_needs where id='00000000-0000-4000-8000-000000000851'), 4, 'receipt mutation persists its new value');
select throws_ok($test$ select public.set_action_equipment_received('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000851',2,5,'equipment-unrelated-user') $test$,'42501','action_equipment_management_access_denied','unrelated actor cannot record a receipt');
select lives_ok($test$ select public.set_action_equipment_received('00000000-0000-4000-8000-000000000846','00000000-0000-4000-8000-000000000855',1,1,'equipment-coorganizer') $test$,'current action organizer can record a receipt');
delete from public.action_organizers where action_id='00000000-0000-4000-8000-000000000846' and organizer_clerk_id='equipment-coorganizer';
select throws_ok($test$ select public.set_action_equipment_received('00000000-0000-4000-8000-000000000846','00000000-0000-4000-8000-000000000855',2,2,'equipment-coorganizer') $test$,'42501','action_equipment_management_access_denied','revoked organizer cannot record a later receipt');
select is((select received_quantity from public.action_equipment_needs where id='00000000-0000-4000-8000-000000000855'), 1, 'revoked organizer denial does not mutate the receipt');
select throws_ok($test$ select public.set_action_equipment_received('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000851',1,5,'equipment-manager') $test$,'40001','action_equipment_need_stale','stale receipt revision is rejected');
select is((select received_quantity from public.action_equipment_needs where id='00000000-0000-4000-8000-000000000851'), 4, 'stale receipt rollback leaves the stored quantity unchanged');

select lives_ok($test$ update public.actions set preparation_data='{"equipmentNeeds":[{"id":"00000000-0000-4000-8000-000000000851","catalogKey":"glovesPairs","quantity":9}]}'::jsonb where id='00000000-0000-4000-8000-000000000843' $test$,'removing a need from preparation deactivates it transactionally');
select ok(not (select active from public.action_equipment_needs where id='00000000-0000-4000-8000-000000000852'), 'removed need is retained but deactivated');
select throws_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000852','equipment-volunteer-a',1) $test$,'P0001','action_equipment_need_inactive','inactive need rejects a new positive promise');
select is((select count(*)::integer from public.action_equipment_commitments where need_id='00000000-0000-4000-8000-000000000852'), 0, 'denied inactive promise creates no commitment row');

select lives_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000851','equipment-volunteer-c',2) $test$,'public volunteer can promise before action cancellation');
update public.actions set status='cancelled', cancelled_at=now() where id='00000000-0000-4000-8000-000000000843';
select ok(not exists(select 1 from public.action_equipment_commitments where action_id='00000000-0000-4000-8000-000000000843' and cancelled_at is null and quantity>0), 'cancelling an action withdraws every active promise');
select throws_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000851','equipment-volunteer-d',1) $test$,'42501','action_equipment_commitment_access_denied','cancelled action denies new promises');

select * from finish();
rollback;
