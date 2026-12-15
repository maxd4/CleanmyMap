begin;
-- Historical fixture setup only. The transaction rolls back these temporary grants.
grant execute on function public.mutate_action_attendance_entry_legacy(uuid,text,uuid,text,uuid,integer,jsonb) to service_role;

select plan(31);

select has_column('public', 'action_attendance_teams', 'planning_structure_key', 'teams retain a stable originating structure');
select has_column('public', 'action_attendance_teams', 'planning_team_ordinal', 'automatically generated teams retain their ordinal');
select ok(has_function_privilege('service_role', 'public.mutate_action_attendance_team_composition(uuid, text, uuid, text, uuid, jsonb, jsonb)', 'EXECUTE'), 'only the authorized server invokes transactional composition mutations');
select ok(not has_function_privilege('authenticated', 'public.mutate_action_attendance_team_composition(uuid, text, uuid, text, uuid, jsonb, jsonb)', 'EXECUTE'), 'browser roles cannot invoke transactional composition mutations');
select has_table('public', 'private_profile_demographic_preferences', 'personal demographic preferences have a private canonical table');
select ok(not has_table_privilege('authenticated', 'public.private_profile_demographic_preferences', 'SELECT'), 'authenticated browser roles cannot read personal demographic preferences directly');
select ok(not has_table_privilege('authenticated', 'public.action_attendance_demographic_share_consents', 'SELECT'), 'action share consent is not directly readable by browser roles');

create temp table composition_fixture(action_id uuid primary key, team_a uuid, team_b uuid, entry_id uuid, entry_primary uuid, entry_independent uuid, roster_before_zero jsonb);
grant select, insert, update on composition_fixture to service_role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-composition-test"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
do $$
declare v_action_id uuid:=gen_random_uuid();
begin
  insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,volunteers_count,organizer_type)
  values(v_action_id,'attendance-composition-test',current_date+1,'Fixture','pending','pre_action',2,'school');
  update public.actions set preparation_data=jsonb_build_object('organizationalRelations',jsonb_build_object('primaryExpectedParticipants',1,'independentExpectedParticipants',1,'coorganizers','[]'::jsonb)) where id=v_action_id;
  insert into composition_fixture(action_id) values(v_action_id);
end $$;

select public.create_action_attendance_team_for_structure(action_id,'organizer-a','44444444-4444-4444-8444-444444444501','École — Équipe 1','00000000-0000-4000-8000-000000000001') from composition_fixture;
select public.create_action_attendance_team_for_structure(action_id,'organizer-a','44444444-4444-4444-8444-444444444502','À titre individuel — Équipe 1','00000000-0000-4000-8000-000000000002') from composition_fixture;
update composition_fixture set team_a=(select id from public.action_attendance_teams where action_id=composition_fixture.action_id order by created_at,id offset 0 limit 1), team_b=(select id from public.action_attendance_teams where action_id=composition_fixture.action_id order by created_at,id offset 1 limit 1);
update composition_fixture set entry_primary=(select id from public.action_attendance_entries where action_id=composition_fixture.action_id and planning_structure_key='00000000-0000-4000-8000-000000000001' and is_planned_slot and deleted_at is null), entry_independent=(select id from public.action_attendance_entries where action_id=composition_fixture.action_id and planning_structure_key='00000000-0000-4000-8000-000000000002' and is_planned_slot and deleted_at is null);
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and is_planned_slot and deleted_at is null),2,'the declared forecast materializes exactly two private slots');
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and is_planned_slot and deleted_at is null and demographic_category='child' and demographic_category_source='forecast_default'),2,'school actions forecast children across every participant origin');
update public.actions set organizer_type='spontaneous' where id=(select action_id from composition_fixture);
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and is_planned_slot and deleted_at is null and demographic_category='adult' and demographic_category_source='forecast_default'),2,'changing the primary organizer type recalculates only automatic editable forecast categories');
select public.mutate_action_attendance_team_composition(f.action_id,'organizer-a','44444444-4444-4444-8444-444444444503','auto_distribute',null,
  (select jsonb_agg(jsonb_build_object('teamId',id,'revision',revision) order by id) from public.action_attendance_teams where action_id=f.action_id),
  '{"teamCount":2}'::jsonb) from composition_fixture f;
select is((select count(*)::integer from public.action_attendance_team_members where action_id=(select action_id from composition_fixture)),2,'automatic distribution assigns every forecast slot once');
select is((select count(*)::integer from public.action_attendance_teams where action_id=(select action_id from composition_fixture) and planning_structure_key is null and planning_team_ordinal is not null),2,'the confirmed global plan converts origin-specific teams to one global set');
select public.mutate_action_attendance_team_batch(f.action_id,'organizer-a','44444444-4444-4444-8444-444444444506',
  jsonb_build_array(jsonb_build_object('entryId',f.entry_primary,'targetTeamId',f.team_b),jsonb_build_object('entryId',f.entry_independent,'targetTeamId',f.team_a)),
  (select jsonb_agg(jsonb_build_object('teamId',id,'revision',revision) order by id) from public.action_attendance_teams where action_id=f.action_id)) from composition_fixture f;
select ok((select count(*)=2 and count(distinct team_id)=2 from public.action_attendance_team_members where action_id=(select action_id from composition_fixture)) and
  (select count(*)=1 from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and planning_structure_key='00000000-0000-4000-8000-000000000001' and is_planned_slot and deleted_at is null) and
  (select count(*)=1 from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and planning_structure_key='00000000-0000-4000-8000-000000000002' and is_planned_slot and deleted_at is null),
  'an atomic exchange preserves one person per team and each person’s origin');
select public.mutate_action_attendance_team_composition(f.action_id,'organizer-a','44444444-4444-4444-8444-444444444504','member_add',f.team_a,'[]'::jsonb,'{"displayLabel":"Camille Durand","structureKey":"00000000-0000-4000-8000-000000000001"}'::jsonb) from composition_fixture f;
update composition_fixture set entry_id=(select id from public.action_attendance_entries where action_id=composition_fixture.action_id and display_label='Camille Durand' and deleted_at is null);
select is((select volunteers_count from public.actions where id=(select action_id from composition_fixture)),3,'adding a person increments the global expected count exactly once');
select is((select (preparation_data #>> '{organizationalRelations,primaryExpectedParticipants}')::integer from public.actions where id=(select action_id from composition_fixture)),2,'adding a person increments the originating structure count');
select ok((select not is_planned_slot and provenance='organizer_entry' from public.action_attendance_entries where id=(select entry_id from composition_fixture)),'a named person consumes a forecast slot without creating a duplicate');
select is((select count(*)::integer from public.action_attendance_team_members where action_id=(select action_id from composition_fixture) and entry_id=(select entry_id from composition_fixture)),1,'the new identity is assigned to its selected team exactly once');
select public.mutate_action_attendance_team_composition(f.action_id,'organizer-a','44444444-4444-4444-8444-444444444504','member_add',f.team_a,'[]'::jsonb,'{"displayLabel":"Camille Durand","structureKey":"00000000-0000-4000-8000-000000000001"}'::jsonb) from composition_fixture f;
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and display_label='Camille Durand' and deleted_at is null),1,'replaying a participant addition is idempotent');
select public.assign_action_attendance_structure_with_count_sync(f.action_id,'organizer-a','44444444-4444-4444-8444-444444444505',f.entry_id,2,'00000000-0000-4000-8000-000000000002') from composition_fixture f;
select is((select volunteers_count from public.actions where id=(select action_id from composition_fixture)),3,'moving a person between structures preserves the total');
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and planning_structure_key='00000000-0000-4000-8000-000000000002' and deleted_at is null),2,'moving a person consumes the new destination forecast slot');
select public.set_action_attendance_entry_field_roles(f.action_id,f.entry_id,(select revision from public.action_attendance_entries where id=f.entry_id),array['equipment_lead'],'organizer-a','44444444-4444-4444-8444-444444444511') from composition_fixture f;
update composition_fixture f set roster_before_zero=(select jsonb_agg(jsonb_build_object('id',e.id,'structure',e.planning_structure_key,'ordinal',e.planning_slot_ordinal,
  'provenance',e.provenance,'category',e.demographic_category,'source',e.demographic_category_source,'roles',coalesce(r.roles,'[]'::jsonb)) order by e.id)
  from public.action_attendance_entries e left join lateral (select jsonb_agg(a.role_code order by a.role_code) roles from public.action_field_role_assignments a
    where a.action_id=e.action_id and a.attendance_entry_id=e.id and a.assignment_status='active') r on true
  where e.action_id=f.action_id and e.deleted_at is null);
select public.mutate_action_attendance_team_composition(f.action_id,'organizer-a','44444444-4444-4444-8444-444444444507','auto_distribute',null,
  (select jsonb_agg(jsonb_build_object('teamId',id,'revision',revision) order by id) from public.action_attendance_teams where action_id=f.action_id),
  '{"teamCount":0}'::jsonb) from composition_fixture f;
select is((select count(*)::integer from public.action_attendance_teams where action_id=(select action_id from composition_fixture)),0,'a confirmed zero-team plan removes all teams');
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and deleted_at is null),3,'a zero-team plan preserves every participant entry');
select is((select jsonb_agg(jsonb_build_object('id',e.id,'structure',e.planning_structure_key,'ordinal',e.planning_slot_ordinal,
  'provenance',e.provenance,'category',e.demographic_category,'source',e.demographic_category_source,'roles',coalesce(r.roles,'[]'::jsonb)) order by e.id)
  from public.action_attendance_entries e left join lateral (select jsonb_agg(a.role_code order by a.role_code) roles from public.action_field_role_assignments a
    where a.action_id=e.action_id and a.attendance_entry_id=e.id and a.assignment_status='active') r on true
  where e.action_id=(select action_id from composition_fixture) and e.deleted_at is null),
  (select roster_before_zero from composition_fixture),'zero-team distribution preserves exact identities, origins, categories, provenance and responsibilities without a fixed demographic count');
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and planning_structure_key='00000000-0000-4000-8000-000000000001' and deleted_at is null),1,'zero-team distribution preserves primary-structure origins');
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and planning_structure_key='00000000-0000-4000-8000-000000000002' and deleted_at is null),2,'zero-team distribution preserves independent-participant origins');
select is((select (preparation_data #>> '{organizationalRelations,expectedTeamCount}')::integer from public.actions where id=(select action_id from composition_fixture)),0,'the confirmed zero-team plan persists for reload');
select ok((select count(*)=1 from public.action_attendance_team_audit where action_id=(select action_id from composition_fixture) and request_id='44444444-4444-4444-8444-444444444507' and operation='auto_distribute' and after_value->'teams'='[]'::jsonb),'the zero-team confirmation is atomically audited with its persisted empty composition');
select is((select count(*)::integer from public.action_field_role_assignments where action_id=(select action_id from composition_fixture) and attendance_entry_id=(select entry_id from composition_fixture) and role_code='equipment_lead' and assignment_status='active'),1,'removing teams preserves independent operational responsibilities');

insert into public.profiles(id,display_name) values ('attendance-demographic-no-consent','Synthetic account A'),('attendance-demographic-consented','Synthetic account B');
insert into public.private_profile_demographic_preferences(user_id,demographic_category) values ('attendance-demographic-consented','retired');
insert into public.action_attendance_demographic_share_consents(action_id,user_id,consent_version,consented_at)
  values((select action_id from composition_fixture),'attendance-demographic-consented','demographic-category-share-v1',now());
select public.mutate_action_attendance_entry_legacy(f.action_id,'organizer-a','44444444-4444-4444-8444-444444444508','add',null,null,
  '{"display_label":"Compte sans partage","clerk_user_id":"attendance-demographic-no-consent"}'::jsonb) from composition_fixture f;
select is((select demographic_category||':'||demographic_category_source from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and clerk_user_id='attendance-demographic-no-consent' and deleted_at is null),'adult:forecast_default','an account category is ignored without active action consent');
select public.mutate_action_attendance_entry_legacy(f.action_id,'organizer-a','44444444-4444-4444-8444-444444444509','add',null,null,
  '{"display_label":"Compte partagé","clerk_user_id":"attendance-demographic-consented"}'::jsonb) from composition_fixture f;
select is((select demographic_category||':'||demographic_category_source from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and clerk_user_id='attendance-demographic-consented' and deleted_at is null),'retired:account_preference','an active holder consent allows the personal category to be resolved');
select public.mutate_action_attendance_entry_legacy(f.action_id,'organizer-a','44444444-4444-4444-8444-444444444510','category_set',
  (select id from public.action_attendance_entries where action_id=f.action_id and clerk_user_id='attendance-demographic-consented' and deleted_at is null),
  (select revision from public.action_attendance_entries where action_id=f.action_id and clerk_user_id='attendance-demographic-consented' and deleted_at is null),
  '{"demographic_category":"child"}'::jsonb) from composition_fixture f;
select is((select demographic_category||':'||demographic_category_source from public.action_attendance_entries where action_id=(select action_id from composition_fixture) and clerk_user_id='attendance-demographic-consented' and deleted_at is null),'child:organizer','an explicit action category on the existing account entry takes precedence over its shared account preference');

reset role;
select * from finish();
rollback;
