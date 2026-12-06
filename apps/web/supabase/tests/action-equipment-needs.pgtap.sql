-- PostgreSQL behavior for private equipment promises, organizer receipts,
-- visibility gates, cancellation, stale revisions and authorization revocation.
begin;
-- Keep pgTAP functions visible in the proof session only; production RPCs retain their own configured search_path.
set local search_path = pgtap, extensions, public;
select plan(60);
select set_config('request.jwt.claims', '{"role":"service_role","sub":"equipment-needs-proof"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);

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
  'Equipment Owner', 'email', 'equipment@example.test', 'equipment authorization proof', 'accepted', 'accepted')
$test$,'verified organization request fixture inserts');
select lives_ok($test$ insert into public.partner_annuaire_entries(id, source_request_id, publication_status, reviewed_at, reviewed_by_user_id, public_data)
values ('test-equipment-org', '00000000-0000-4000-8000-000000000841', 'accepted', now(), 'equipment-reviewer', '{"name":"Equipment Org"}') $test$,'verified organization directory fixture inserts');
select lives_ok($test$ select public.bootstrap_organization(
  'test-equipment-org', 'equipment-org-ref', 'equipment-org-owner', '00000000-0000-4000-8000-000000000842'
) $test$,'verified organization fixture uses the canonical bootstrap transaction');

-- PROOF_PHASE=equipment.fixture_setup
do $fixture$
declare
  v_sqlstate text;
  v_constraint text;
  v_context text;
  v_routine text;
begin
  insert into public.actions(
  id, created_by_clerk_id, action_date, event_start_time, event_start_at, published_at,
  moderation_visibility, review_state, status, action_phase, access_mode,
  organizer_type, organizer_id, location_label, latitude, longitude, volunteers_count, duration_minutes
) values
  ('00000000-0000-4000-8000-000000000843', 'equipment-manager', current_date + 10, time '12:00', now() + interval '10 days', now(), 'visible', 'not_required', 'approved', 'pre_action', 'public', 'spontaneous', null, 'Equipment public A', 48.85, 2.35, 2, 60),
  ('00000000-0000-4000-8000-000000000844', 'equipment-invite-owner', current_date + 11, time '12:00', now() + interval '11 days', now(), 'visible', 'not_required', 'approved', 'pre_action', 'invite_link', 'spontaneous', null, 'Equipment invite B', 48.86, 2.36, 2, 60),
  ('00000000-0000-4000-8000-000000000845', 'equipment-internal-creator', current_date + 12, time '12:00', now() + interval '12 days', now(), 'visible', 'not_required', 'approved', 'pre_action', 'internal', 'company', 'equipment-org-ref', 'Equipment internal C', 48.87, 2.37, 2, 60),
  ('00000000-0000-4000-8000-000000000846', 'equipment-unrelated-creator', current_date + 13, time '12:00', now() + interval '13 days', now(), 'visible', 'not_required', 'approved', 'pre_action', 'public', 'spontaneous', null, 'Equipment organizer D', 48.88, 2.38, 2, 60);
  insert into public.action_organizations(action_id, organization_id, linked_by_clerk_id)
  select '00000000-0000-4000-8000-000000000845', o.id, 'equipment-org-owner'
  from public.organizations o where o.partner_entry_id = 'test-equipment-org';
  insert into public.action_organizers(action_id, organizer_clerk_id, organizer_label, is_primary)
  values ('00000000-0000-4000-8000-000000000846', 'equipment-coorganizer', 'Equipment co-organizer', false);
exception when others then
  get stacked diagnostics v_sqlstate = returned_sqlstate, v_constraint = constraint_name, v_context = pg_exception_context;
  v_routine := coalesce((regexp_match(v_context, 'PL/pgSQL function ([^ (]+)'))[1], 'unknown');
  raise exception using errcode = v_sqlstate,
    message = format('PROOF_PHASE=equipment.fixture_setup SQLSTATE=%s PROOF_CONSTRAINT=%s PROOF_ROUTINE=%s',
      v_sqlstate, coalesce(v_constraint, 'none'), v_routine);
end;
$fixture$;

select ok((select count(*) = 4
  and bool_and(organizer_type = 'spontaneous' and organizer_id is null) filter (where id in (
    '00000000-0000-4000-8000-000000000843', '00000000-0000-4000-8000-000000000844', '00000000-0000-4000-8000-000000000846'
  ))
  and exists (select 1 from public.actions where id = '00000000-0000-4000-8000-000000000845' and organizer_type = 'company' and organizer_id = 'equipment-org-ref')
  and exists (select 1 from public.action_organizations ao join public.organizations o on o.id = ao.organization_id
    where ao.action_id = '00000000-0000-4000-8000-000000000845' and o.partner_entry_id = 'test-equipment-org')
  from public.actions where id in (
    '00000000-0000-4000-8000-000000000843', '00000000-0000-4000-8000-000000000844',
    '00000000-0000-4000-8000-000000000845', '00000000-0000-4000-8000-000000000846'
  )), 'all action fixtures and the company organization link persist with canonical organizer data');
select is((select count(*)::integer from public.action_organizers where action_id = '00000000-0000-4000-8000-000000000846' and organizer_clerk_id = 'equipment-coorganizer'), 1, 'co-organizer fixture row persists');

-- PROOF_PHASE=equipment.need_projection
do $projection$
declare
  v_sqlstate text;
  v_constraint text;
  v_context text;
  v_routine text;
begin
  update public.actions set preparation_data = jsonb_build_object('equipmentNeeds', jsonb_build_array(
  jsonb_build_object('id','00000000-0000-4000-8000-000000000851','catalogKey','glovesPairs','quantity',8),
  jsonb_build_object('id','00000000-0000-4000-8000-000000000852','catalogKey','garbageBags','quantity',4)
  )) where id = '00000000-0000-4000-8000-000000000843';
  update public.actions set preparation_data = jsonb_build_object('equipmentNeeds', jsonb_build_array(
  jsonb_build_object('id','00000000-0000-4000-8000-000000000853','catalogKey','grabbers','quantity',3)
  )) where id = '00000000-0000-4000-8000-000000000844';
  update public.actions set preparation_data = jsonb_build_object('equipmentNeeds', jsonb_build_array(
  jsonb_build_object('id','00000000-0000-4000-8000-000000000854','catalogKey','highVisibilityVests','quantity',2)
  )) where id = '00000000-0000-4000-8000-000000000845';
  update public.actions set preparation_data = jsonb_build_object('equipmentNeeds', jsonb_build_array(
  jsonb_build_object('id','00000000-0000-4000-8000-000000000855','catalogKey','cigaretteButtBags','quantity',2)
  )) where id = '00000000-0000-4000-8000-000000000846';
exception when others then
  get stacked diagnostics v_sqlstate = returned_sqlstate, v_constraint = constraint_name, v_context = pg_exception_context;
  v_routine := coalesce((regexp_match(v_context, 'PL/pgSQL function ([^ (]+)'))[1], 'unknown');
  raise exception using errcode = v_sqlstate,
    message = format('PROOF_PHASE=equipment.need_projection SQLSTATE=%s PROOF_CONSTRAINT=%s PROOF_ROUTINE=%s',
      v_sqlstate, coalesce(v_constraint, 'none'), v_routine);
end;
$projection$;

select is((select count(*)::integer from public.action_equipment_needs where action_id='00000000-0000-4000-8000-000000000843' and active), 2, 'public preparation projects both active equipment need rows');
select is((select count(*)::integer from public.action_equipment_needs where action_id='00000000-0000-4000-8000-000000000844' and active and id='00000000-0000-4000-8000-000000000853' and requested_quantity=3), 1, 'invite preparation persists its active need');
select is((select count(*)::integer from public.action_equipment_needs where action_id='00000000-0000-4000-8000-000000000845' and active and id='00000000-0000-4000-8000-000000000854' and requested_quantity=2), 1, 'internal company preparation persists its active need');
select is((select count(*)::integer from public.action_equipment_needs where action_id='00000000-0000-4000-8000-000000000846' and active and id='00000000-0000-4000-8000-000000000855' and requested_quantity=2), 1, 'co-organizer preparation persists its active need');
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

select is((public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000845','00000000-0000-4000-8000-000000000854','equipment-org-owner',1)->>'quantity')::integer, 1, 'active linked organization owner can access an internal action');
-- PROOF_PHASE=equipment.fixture_revocation
do $revocation$
declare
  v_rows integer;
  v_sqlstate text;
  v_constraint text;
  v_context text;
  v_routine text;
begin
  update public.organization_memberships set state='revoked'
  where organization_id=(select id from public.organizations where partner_entry_id='test-equipment-org')
    and clerk_user_id='equipment-org-owner';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception using errcode = 'P0001',
      message = format('PROOF_PHASE=equipment.fixture_revocation SQLSTATE=P0001 PROOF_CONSTRAINT=membership_rows PROOF_ROUTINE=fixture_update; affected_rows=%s', v_rows);
  end if;
exception when others then
  get stacked diagnostics v_sqlstate = returned_sqlstate, v_constraint = constraint_name, v_context = pg_exception_context;
  v_routine := coalesce((regexp_match(v_context, 'PL/pgSQL function ([^ (]+)'))[1], 'fixture_update');
  raise exception using errcode = v_sqlstate,
    message = format('PROOF_PHASE=equipment.fixture_revocation SQLSTATE=%s PROOF_CONSTRAINT=%s PROOF_ROUTINE=%s',
      v_sqlstate, coalesce(v_constraint, 'none'), v_routine);
end;
$revocation$;
select throws_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000845','00000000-0000-4000-8000-000000000854','equipment-org-owner',2) $test$,'42501','action_equipment_commitment_access_denied','revoked organization membership cannot mutate an internal promise');
select is((select m.state || ':' || c.quantity::text
  from public.organization_memberships m
  join public.action_equipment_commitments c on c.action_id='00000000-0000-4000-8000-000000000845'
    and c.need_id='00000000-0000-4000-8000-000000000854' and c.volunteer_clerk_id='equipment-org-owner'
  where m.organization_id=(select id from public.organizations where partner_entry_id='test-equipment-org')
    and m.clerk_user_id='equipment-org-owner'),
  'revoked:1', 'membership revocation persists and the denied internal promise leaves its previous value unchanged');

select is((select (public.set_action_equipment_received('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000851',2,4,'equipment-manager')).received_quantity), 4, 'action creator records and receives the new receipt quantity');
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
-- PROOF_PHASE=equipment.action_cancellation
 do $cancellation$
 declare
   v_rows integer;
   v_sqlstate text;
   v_constraint text;
   v_context text;
   v_routine text;
 begin
   update public.actions set status='cancelled', cancelled_at=now(), cancelled_by_clerk_id='equipment-manager', cancelled_from_status='approved'
   where id='00000000-0000-4000-8000-000000000843';
   get diagnostics v_rows = row_count;
   if v_rows <> 1 then
     raise exception using errcode = 'P0001',
       message = format('PROOF_PHASE=equipment.action_cancellation SQLSTATE=P0001 PROOF_CONSTRAINT=action_rows PROOF_ROUTINE=fixture_update; affected_rows=%s', v_rows);
   end if;
 exception when others then
   get stacked diagnostics v_sqlstate = returned_sqlstate, v_constraint = constraint_name, v_context = pg_exception_context;
   v_routine := coalesce((regexp_match(v_context, 'PL/pgSQL function ([^ (]+)'))[1], 'fixture_update');
   raise exception using errcode = v_sqlstate,
     message = format('PROOF_PHASE=equipment.action_cancellation SQLSTATE=%s PROOF_CONSTRAINT=%s PROOF_ROUTINE=%s',
       v_sqlstate, coalesce(v_constraint, 'none'), v_routine);
 end;
 $cancellation$;
select ok(not exists(select 1 from public.action_equipment_commitments where action_id='00000000-0000-4000-8000-000000000843' and cancelled_at is null and quantity>0), 'cancelling an action withdraws every active promise');
select throws_ok($test$ select public.set_action_equipment_commitment('00000000-0000-4000-8000-000000000843','00000000-0000-4000-8000-000000000851','equipment-volunteer-d',1) $test$,'42501','action_equipment_commitment_access_denied','cancelled action denies new promises');

select * from finish();
rollback;
