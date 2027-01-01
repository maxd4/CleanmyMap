begin;
select plan(54);

select ok(has_function_privilege('service_role', 'public.mutate_action_attendance_entry(uuid, text, uuid, text, uuid, integer, jsonb)', 'EXECUTE'), 'server role retains individual registry mutation access');
select ok(not has_function_privilege('authenticated', 'public.mutate_action_attendance_entry(uuid, text, uuid, text, uuid, integer, jsonb)', 'EXECUTE'), 'browser role cannot call individual category mutation');
select ok(has_function_privilege('service_role', 'public.mutate_action_attendance_demographic_batch(uuid, text, uuid, jsonb)', 'EXECUTE'), 'server role can call the atomic category batch');
select ok(not has_function_privilege('authenticated', 'public.mutate_action_attendance_demographic_batch(uuid, text, uuid, jsonb)', 'EXECUTE'), 'browser role cannot call the category batch');
select ok(not has_table_privilege('authenticated', 'public.action_attendance_entries', 'SELECT'), 'authenticated users cannot read private attendance entries directly');
select ok(not has_table_privilege('authenticated', 'public.action_attendance_entry_audit', 'SELECT'), 'authenticated users cannot read demographic audit history directly');
select ok(has_function_privilege('service_role', 'public.resolve_action_attendance_account_demographics(uuid, text[])', 'EXECUTE'), 'server role can resolve consented personal categories in one statement');
select ok(not has_function_privilege('authenticated', 'public.resolve_action_attendance_account_demographics(uuid, text[])', 'EXECUTE'), 'browser role cannot call the private demographic projection');

create temp table attendance_demographic_fixture (
  action_id uuid primary key,
  other_action_id uuid not null,
  primary_one uuid,
  primary_two uuid,
  primary_three uuid,
  primary_four uuid,
  primary_five uuid,
  coorganizer_one uuid,
  other_primary_one uuid,
  historical_unknown uuid
);
grant select, insert, update on attendance_demographic_fixture to service_role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-demographic-test"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);

do $$
declare
  v_action_id uuid := gen_random_uuid();
  v_other_action_id uuid := gen_random_uuid();
begin
  insert into public.actions(id, created_by_clerk_id, action_date, location_label, status, action_phase, volunteers_count)
  values (v_action_id, 'attendance-demographic-test', current_date + 2, 'Demographic fixture', 'pending', 'pre_action', 1),
         (v_other_action_id, 'attendance-demographic-test', current_date + 2, 'Isolation fixture', 'pending', 'pre_action', 1);
  insert into attendance_demographic_fixture(action_id, other_action_id) values (v_action_id, v_other_action_id);
  update public.actions set preparation_data=jsonb_build_object('organizationalRelations', jsonb_build_object(
    'primaryExpectedParticipants', 5,
    'independentExpectedParticipants', 0,
    'coorganizers', jsonb_build_array(jsonb_build_object(
      'structureKey', '00000000-0000-4000-8000-000000000003', 'name', 'Coorganisatrice', 'expectedParticipants', 1
    ))
  )) where id=v_action_id;
  update public.actions set preparation_data=jsonb_build_object('organizationalRelations', jsonb_build_object(
    'primaryExpectedParticipants', 1, 'independentExpectedParticipants', 0, 'coorganizers', '[]'::jsonb
  )) where id=v_other_action_id;
  insert into public.action_attendance_entries(action_id, display_label, provenance, demographic_category, demographic_category_source, created_by, updated_by)
  values (v_action_id, 'Catégorie historique inconnue', 'organizer_entry', 'youth_legacy', null, 'historical-import', 'historical-import');
end $$;

update attendance_demographic_fixture set
  primary_one=(select id from public.action_attendance_entries where action_id=attendance_demographic_fixture.action_id and planning_structure_key='00000000-0000-4000-8000-000000000001' and planning_slot_ordinal=1),
  primary_two=(select id from public.action_attendance_entries where action_id=attendance_demographic_fixture.action_id and planning_structure_key='00000000-0000-4000-8000-000000000001' and planning_slot_ordinal=2),
  primary_three=(select id from public.action_attendance_entries where action_id=attendance_demographic_fixture.action_id and planning_structure_key='00000000-0000-4000-8000-000000000001' and planning_slot_ordinal=3),
  primary_four=(select id from public.action_attendance_entries where action_id=attendance_demographic_fixture.action_id and planning_structure_key='00000000-0000-4000-8000-000000000001' and planning_slot_ordinal=4),
  primary_five=(select id from public.action_attendance_entries where action_id=attendance_demographic_fixture.action_id and planning_structure_key='00000000-0000-4000-8000-000000000001' and planning_slot_ordinal=5),
  coorganizer_one=(select id from public.action_attendance_entries where action_id=attendance_demographic_fixture.action_id and planning_structure_key='00000000-0000-4000-8000-000000000003' and planning_slot_ordinal=1),
  other_primary_one=(select id from public.action_attendance_entries where action_id=attendance_demographic_fixture.other_action_id and planning_structure_key='00000000-0000-4000-8000-000000000001' and planning_slot_ordinal=1),
  historical_unknown=(select id from public.action_attendance_entries where action_id=attendance_demographic_fixture.action_id and display_label='Catégorie historique inconnue');

insert into public.profiles(id,display_name) values ('attendance-demographic-projection-user','Synthetic projection account');
insert into public.private_profile_demographic_preferences(user_id,demographic_category)
  values ('attendance-demographic-projection-user','child');
insert into public.action_attendance_demographic_share_consents(action_id,user_id,consent_version,consented_at)
  values ((select action_id from attendance_demographic_fixture),'attendance-demographic-projection-user','demographic-category-share-v1',now());
select is((select demographic_category from public.resolve_action_attendance_account_demographics(
  (select action_id from attendance_demographic_fixture), array['attendance-demographic-projection-user'])),
  'child','active action consent resolves the current private category');
select is((select count(*)::integer from public.resolve_action_attendance_account_demographics(
  (select other_action_id from attendance_demographic_fixture), array['attendance-demographic-projection-user'])),
  0,'consent is not reusable across actions');
update public.action_attendance_demographic_share_consents set revoked_at=now()
  where user_id='attendance-demographic-projection-user';
select is((select count(*)::integer from public.resolve_action_attendance_account_demographics(
  (select action_id from attendance_demographic_fixture), array['attendance-demographic-projection-user'])),
  0,'revoked consent immediately removes the category from the projection');
delete from public.private_profile_demographic_preferences where user_id='attendance-demographic-projection-user';
update public.action_attendance_demographic_share_consents set revoked_at=null,consented_at=now()
  where user_id='attendance-demographic-projection-user';
select is((select count(*)::integer from public.resolve_action_attendance_account_demographics(
  (select action_id from attendance_demographic_fixture), array['attendance-demographic-projection-user'])),
  0,'renewed consent cannot restore a deleted category');
insert into public.private_profile_demographic_preferences(user_id,demographic_category)
  values ('attendance-demographic-projection-user','retired');
select is((select demographic_category from public.resolve_action_attendance_account_demographics(
  (select action_id from attendance_demographic_fixture), array['attendance-demographic-projection-user'])),
  'retired','renewed consent resolves only the newly stored current category');

select is((select demographic_category from public.action_attendance_entries where id=(select primary_one from attendance_demographic_fixture)), 'adult', 'new forecast slots default to the explicitly marked adult forecast category');
select is((select demographic_category_source from public.action_attendance_entries where id=(select primary_one from attendance_demographic_fixture)), 'forecast_default', 'forecast default is distinct from organizer demographic input');

select lives_ok(format($sql$select public.mutate_action_attendance_entry(%L, 'organizer-demo', '10000000-0000-4000-8000-000000000001', 'category_set', %L, 1, '{"demographic_category":"child"}'::jsonb)$sql$,
  (select action_id from attendance_demographic_fixture), (select primary_three from attendance_demographic_fixture)), 'individual category assignment succeeds');
select is((select demographic_category from public.action_attendance_entries where id=(select primary_three from attendance_demographic_fixture)), 'child', 'individual assignment persists its category');
select is((select demographic_category_source from public.action_attendance_entries where id=(select primary_three from attendance_demographic_fixture)), 'organizer', 'individual assignment records its explicit source');
select is((select attendance_status from public.action_attendance_entries where id=(select primary_three from attendance_demographic_fixture)), 'unknown', 'assigning a category does not create observed attendance');
select lives_ok(format($sql$select public.mutate_action_attendance_entry(%L, 'organizer-demo', '10000000-0000-4000-8000-000000000001', 'category_set', %L, 1, '{"demographic_category":"child"}'::jsonb)$sql$,
  (select action_id from attendance_demographic_fixture), (select primary_three from attendance_demographic_fixture)), 'same individual request is idempotent');
select is((select revision from public.action_attendance_entries where id=(select primary_three from attendance_demographic_fixture)), 2, 'idempotent individual retry does not increment the revision twice');

select lives_ok(format($sql$select public.mutate_action_attendance_demographic_batch(%L, 'organizer-demo', '10000000-0000-4000-8000-000000000002', %L::jsonb)$sql$,
  (select action_id from attendance_demographic_fixture),
  jsonb_build_array(
    jsonb_build_object('entryId', (select primary_four from attendance_demographic_fixture), 'expectedRevision', 1, 'category', 'adult'),
    jsonb_build_object('entryId', (select coorganizer_one from attendance_demographic_fixture), 'expectedRevision', 1, 'category', 'retired')
  )), 'group assignment updates categories across stable entries');
select is((select demographic_category from public.action_attendance_entries where id=(select primary_four from attendance_demographic_fixture)), 'adult', 'group assignment sets the first category');
select is((select demographic_category from public.action_attendance_entries where id=(select coorganizer_one from attendance_demographic_fixture)), 'retired', 'group assignment sets the second category');
select lives_ok(format($sql$select public.mutate_action_attendance_demographic_batch(%L, 'organizer-demo', '10000000-0000-4000-8000-000000000002', %L::jsonb)$sql$,
  (select action_id from attendance_demographic_fixture),
  jsonb_build_array(
    jsonb_build_object('entryId', (select primary_four from attendance_demographic_fixture), 'expectedRevision', 1, 'category', 'adult'),
    jsonb_build_object('entryId', (select coorganizer_one from attendance_demographic_fixture), 'expectedRevision', 1, 'category', 'retired')
  )), 'same grouped request is idempotent');
select is((select count(*)::integer from public.action_attendance_entry_audit where action_id=(select action_id from attendance_demographic_fixture) and operation='category_set_many'), 1, 'group idempotent retry retains one audit request');
select is((select revision from public.action_attendance_entries where id=(select primary_four from attendance_demographic_fixture)), 2, 'group idempotent retry does not increment revisions twice');
select throws_ok(format($sql$select public.mutate_action_attendance_demographic_batch(%L, 'organizer-demo', '10000000-0000-4000-8000-000000000002', %L::jsonb)$sql$,
  (select action_id from attendance_demographic_fixture),
  jsonb_build_array(jsonb_build_object('entryId', (select primary_four from attendance_demographic_fixture), 'expectedRevision', 2, 'category', 'child'))),
  '22023', null, 'an idempotency key cannot be reused with changed assignments');

select throws_ok(format($sql$select public.mutate_action_attendance_entry(%L, 'organizer-demo', '10000000-0000-4000-8000-000000000003', 'category_set', %L, 1, '{"demographic_category":"retired"}'::jsonb)$sql$,
  (select action_id from attendance_demographic_fixture), (select primary_three from attendance_demographic_fixture)),
  'PT409', null, 'individual stale revision is rejected');
select is((select demographic_category from public.action_attendance_entries where id=(select primary_three from attendance_demographic_fixture)), 'child', 'stale individual request leaves the category unchanged');
select throws_ok(format($sql$select public.mutate_action_attendance_demographic_batch(%L, 'organizer-demo', '10000000-0000-4000-8000-000000000004', %L::jsonb)$sql$,
  (select action_id from attendance_demographic_fixture),
  jsonb_build_array(
    jsonb_build_object('entryId', (select primary_one from attendance_demographic_fixture), 'expectedRevision', 1, 'category', 'child'),
    jsonb_build_object('entryId', (select primary_three from attendance_demographic_fixture), 'expectedRevision', 1, 'category', 'retired')
  )), 'PT409', null, 'one stale member rejects the entire grouped mutation');
select is((select demographic_category_source from public.action_attendance_entries where id=(select primary_one from attendance_demographic_fixture)), 'forecast_default', 'failed batch rolls back an earlier valid assignment');
select is((select demographic_category from public.action_attendance_entries where id=(select primary_one from attendance_demographic_fixture)), 'adult', 'failed batch rolls back the earlier category value');
select throws_ok(format($sql$select public.mutate_action_attendance_entry(%L, 'organizer-demo', '10000000-0000-4000-8000-000000000005', 'category_set', %L, 1, '{"demographic_category":"child"}'::jsonb)$sql$,
  (select action_id from attendance_demographic_fixture), (select other_primary_one from attendance_demographic_fixture)),
  'P0002', null, 'an entry belonging to another action cannot be mutated');
select is((select demographic_category_source from public.action_attendance_entries where id=(select other_primary_one from attendance_demographic_fixture)), 'forecast_default', 'cross-action attempt preserves the other action entry');

update public.actions as action set preparation_data=jsonb_set(action.preparation_data, '{organizationalRelations,primaryExpectedParticipants}', '2'::jsonb)
where action.id=(select action_id from attendance_demographic_fixture);
select is((select deleted_at is null from public.action_attendance_entries where id=(select primary_three from attendance_demographic_fixture)), true, 'explicitly categorized slot survives a forecast reduction');
select is((select deleted_at is null from public.action_attendance_entries where id=(select primary_four from attendance_demographic_fixture)), true, 'group-categorized slot survives a forecast reduction');
select is((select deleted_at is not null from public.action_attendance_entries where id=(select primary_five from attendance_demographic_fixture)), true, 'uncategorized slot is retired when its forecast is reduced');
select is((select demographic_category from public.action_attendance_entries where id=(select primary_five from attendance_demographic_fixture)), 'adult', 'retired slot retains its original forecast category in history');
update public.actions as action set preparation_data=jsonb_set(action.preparation_data, '{organizationalRelations,primaryExpectedParticipants}', '5'::jsonb)
where action.id=(select action_id from attendance_demographic_fixture);
select is((select id from public.action_attendance_entries where id=(select primary_five from attendance_demographic_fixture) and deleted_at is null), (select primary_five from attendance_demographic_fixture), 'increasing forecasts reactivates the stable slot identity');
select is((select demographic_category_source from public.action_attendance_entries where id=(select primary_five from attendance_demographic_fixture)), 'forecast_default', 'reactivation does not recast a forecast default as verified input');

update public.actions as action set preparation_data=jsonb_set(action.preparation_data, '{organizationalRelations,coorganizers}', '[]'::jsonb)
where action.id=(select action_id from attendance_demographic_fixture);
select is((select deleted_at is null from public.action_attendance_entries where id=(select coorganizer_one from attendance_demographic_fixture)), true, 'explicitly categorized slot survives removal of its structure');
select is((select demographic_category from public.action_attendance_entries where id=(select coorganizer_one from attendance_demographic_fixture)), 'retired', 'structure removal preserves the explicit category value');
select is((select attendance_status from public.action_attendance_entries where id=(select coorganizer_one from attendance_demographic_fixture)), 'unknown', 'structure removal does not create an attendance observation');
select is((select demographic_category from public.action_attendance_entries where id=(select historical_unknown from attendance_demographic_fixture)), 'youth_legacy', 'unknown historical category remains unchanged');
select is((select demographic_category_source from public.action_attendance_entries where id=(select historical_unknown from attendance_demographic_fixture)), null::text, 'unknown historical source is not retroactively qualified');

update public.action_attendance_entries set attendance_status='present', observed_at=now(), revision=revision+1, updated_at=now(), updated_by='fixture-observation'
where id=(select primary_three from attendance_demographic_fixture);
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from attendance_demographic_fixture) and deleted_at is null and is_planned_slot and demographic_category_source='forecast_default'), 3, 'forecast defaults are counted separately from explicit demographic categories');
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from attendance_demographic_fixture) and deleted_at is null and demographic_category_source='organizer' and demographic_category='child'), 1, 'explicit child categories have their own count');
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from attendance_demographic_fixture) and deleted_at is null and demographic_category_source='organizer' and demographic_category='adult'), 1, 'explicit adult categories have their own count');
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from attendance_demographic_fixture) and deleted_at is null and demographic_category_source='organizer' and demographic_category='retired'), 1, 'explicit retired categories have their own count');
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from attendance_demographic_fixture) and deleted_at is null and attendance_status='present' and demographic_category_source='organizer'), 1, 'observed presence count remains separate from forecast and category counts');
select is((select demographic_category from public.action_attendance_entries where id=(select primary_three from attendance_demographic_fixture)), 'child', 'observed attendance does not change the demographic category');
select is((select count(*)::integer from public.action_attendance_entry_audit where action_id=(select action_id from attendance_demographic_fixture) and request_id='10000000-0000-4000-8000-000000000001'::uuid), 1, 'individual category audit is retained after forecast reconciliation');
select is((select count(*)::integer from public.action_attendance_entry_audit where action_id=(select action_id from attendance_demographic_fixture) and request_id='10000000-0000-4000-8000-000000000002'::uuid), 1, 'group category audit is retained after structure removal');

reset role;
select * from finish();
rollback;
