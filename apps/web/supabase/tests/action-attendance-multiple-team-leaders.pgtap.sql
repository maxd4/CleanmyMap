begin;
-- Historical account-link fixture, isolated to this rolled-back transaction.
grant execute on function public.mutate_action_attendance_entry_legacy(uuid,text,uuid,text,uuid,integer,jsonb) to service_role;
select plan(31);

select has_column('public', 'action_attendance_team_members', 'is_leader', 'team leadership is a property of each canonical membership');
select ok(has_function_privilege('service_role', 'public.set_action_attendance_team_member_leader(uuid, text, uuid, uuid, uuid, boolean, integer)', 'EXECUTE'), 'only the authorized server can update team leadership');
select ok(not has_function_privilege('authenticated', 'public.set_action_attendance_team_member_leader(uuid, text, uuid, uuid, uuid, boolean, integer)', 'EXECUTE'), 'browser roles cannot update team leadership directly');
select ok(has_function_privilege('service_role', 'public.set_action_attendance_entry_forecast_coorganizer(uuid, text, text, uuid, uuid, boolean, integer)', 'EXECUTE'), 'only the authorized server can persist anonymous forecast coorganization');
select ok(not has_function_privilege('authenticated', 'public.set_action_attendance_entry_forecast_coorganizer(uuid, text, text, uuid, uuid, boolean, integer)', 'EXECUTE'), 'browser roles cannot grant forecast coorganization directly');

create temp table multi_leader_fixture(action_id uuid, team_a uuid, team_b uuid, entry_a uuid, entry_b uuid);
grant select, insert, update on multi_leader_fixture to service_role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"multi-leader-test"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
do $$
declare v_action uuid := gen_random_uuid();
begin
  insert into public.actions(id, created_by_clerk_id, action_date, location_label, status, action_phase, volunteers_count, organizer_type)
  values(v_action, 'multi-leader-test', current_date + 1, 'Équipe test', 'pending', 'pre_action', 2, 'school');
  update public.actions set preparation_data = jsonb_build_object('organizationalRelations',
    jsonb_build_object('primaryExpectedParticipants', 2, 'independentExpectedParticipants', 0, 'coorganizers', '[]'::jsonb))
   where id = v_action;
  insert into multi_leader_fixture(action_id, team_a, team_b)
  values(v_action, gen_random_uuid(), gen_random_uuid());
end $$;

update multi_leader_fixture f set team_a = ((public.create_action_attendance_team_for_structure(f.action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666610', 'Équipe A', '00000000-0000-4000-8000-000000000001')->'teams'->0->'team'->>'id')::uuid);
update multi_leader_fixture f set team_b = ((public.create_action_attendance_team_for_structure(f.action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666611', 'Équipe B', '00000000-0000-4000-8000-000000000002')->'teams'->0->'team'->>'id')::uuid);
update multi_leader_fixture f set
  entry_a = (select id from public.action_attendance_entries e where e.action_id=f.action_id and e.is_planned_slot and e.deleted_at is null order by e.id offset 0 limit 1),
  entry_b = (select id from public.action_attendance_entries e where e.action_id=f.action_id and e.is_planned_slot and e.deleted_at is null order by e.id offset 1 limit 1);
select public.mutate_action_attendance_team_batch(action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666612', jsonb_build_array(jsonb_build_object('entryId', entry_a, 'targetTeamId', team_a), jsonb_build_object('entryId', entry_b, 'targetTeamId', team_a)), jsonb_build_array(jsonb_build_object('teamId', team_a, 'revision', 1))) from multi_leader_fixture;

select public.set_action_attendance_team_member_leader(action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666601', team_a, entry_a, true, 2) from multi_leader_fixture;
select public.set_action_attendance_team_member_leader(action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666602', team_a, entry_b, true, 3) from multi_leader_fixture;
select is((select count(*)::integer from public.action_attendance_team_members m join multi_leader_fixture f on f.action_id=m.action_id and f.team_a=m.team_id where m.is_leader), 2, 'adding a second lead keeps both team members designated');
select is((select revision from public.action_attendance_teams where id=(select team_a from multi_leader_fixture)), 4, 'each leadership mutation advances the team revision');
select is(public.set_action_attendance_team_member_leader(action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666602', team_a, entry_b, true, 3)->>'alreadyProcessed', 'false', 'an idempotent retry returns its original result') from multi_leader_fixture;
select throws_ok(format('select public.set_action_attendance_team_member_leader(%L,%L,%L,%L,%L,true,3)', action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666602', team_b, entry_b), '22023', 'idempotency_key_reused', 'leader retry cannot change its team') from multi_leader_fixture;
select throws_ok(format('select public.set_action_attendance_team_member_leader(%L,%L,%L,%L,%L,true,3)', action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666602', team_a, entry_a), '22023', 'idempotency_key_reused', 'leader retry cannot change its member') from multi_leader_fixture;
select throws_ok(format('select public.set_action_attendance_team_member_leader(%L,%L,%L,%L,%L,false,3)', action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666602', team_a, entry_b), '22023', 'idempotency_key_reused', 'leader retry cannot change the requested responsibility') from multi_leader_fixture;
select throws_ok(format('select public.set_action_attendance_team_member_leader(%L,%L,%L,%L,%L,true,1)', action_id, 'multi-leader-test', gen_random_uuid(), team_a, entry_a), 'PT409', 'revision_conflict', 'stale concurrent updates are rejected') from multi_leader_fixture;
select public.set_action_attendance_entry_forecast_coorganizer(action_id, 'multi-leader-test', null, '66666666-6666-4666-8666-666666666603', entry_a, true, 1) from multi_leader_fixture;
select public.set_action_attendance_entry_forecast_coorganizer(action_id, 'multi-leader-test', null, '66666666-6666-4666-8666-666666666604', entry_b, true, 1) from multi_leader_fixture;

select public.set_action_attendance_entry_field_roles(action_id, entry_a, 2, array['equipment_lead'], 'multi-leader-test', '66666666-6666-4666-8666-666666666605') from multi_leader_fixture;
select is((public.set_action_attendance_entry_field_roles(action_id, entry_a, 2, array['equipment_lead'], 'multi-leader-test', '66666666-6666-4666-8666-666666666605')->>'revision')::integer, 3, 'an exact field-role retry returns its original revision') from multi_leader_fixture;
select throws_ok(format('select public.set_action_attendance_entry_field_roles(%L,%L,2,array[%L]::text[],%L,%L)', action_id, entry_a, 'weighing_lead', 'multi-leader-test', '66666666-6666-4666-8666-666666666605'), '22023', 'idempotency_key_reused', 'a field-role retry cannot change requested responsibilities') from multi_leader_fixture;
select is((select count(*)::integer from public.action_field_role_assignments r join multi_leader_fixture f on f.action_id=r.action_id where r.attendance_entry_id=f.entry_a and r.role_code='coorganizer' and r.assignment_status='active'), 1, 'setting operational roles leaves anonymous coorganization active');
select is((select count(*)::integer from public.action_field_role_assignments r join multi_leader_fixture f on f.action_id=r.action_id where r.attendance_entry_id=f.entry_a and r.role_code='equipment_lead' and r.assignment_status='active'), 1, 'operational role assignment is persisted on the registry entry');
select public.set_action_attendance_entry_field_roles(action_id, entry_a, 3, '{}'::text[], 'multi-leader-test', '66666666-6666-4666-8666-666666666606') from multi_leader_fixture;
select is((select count(*)::integer from public.action_field_role_assignments r join multi_leader_fixture f on f.action_id=r.action_id where r.attendance_entry_id=f.entry_a and r.role_code='equipment_lead' and r.assignment_status='active'), 0, 'removing one operational role revokes only that role');
select public.set_action_attendance_entry_field_roles(action_id, entry_a, 4, array['equipment_lead'], 'multi-leader-test', '66666666-6666-4666-8666-666666666616') from multi_leader_fixture;
select public.set_action_attendance_entry_field_roles(action_id, entry_a, 5, '{}'::text[], 'multi-leader-test', '66666666-6666-4666-8666-666666666617') from multi_leader_fixture;
select public.set_action_attendance_entry_field_roles(action_id, entry_a, 6, array['equipment_lead'], 'multi-leader-test', '66666666-6666-4666-8666-666666666618') from multi_leader_fixture;
select is((select count(*)::integer from public.action_field_role_assignments r join multi_leader_fixture f on f.action_id=r.action_id where r.attendance_entry_id=f.entry_a and r.role_code='equipment_lead' and r.assignment_status='active'), 1, 'reassignment after multiple revocations has one active responsibility');
select is((select count(*)::integer from public.action_field_role_assignments r join multi_leader_fixture f on f.action_id=r.action_id where r.attendance_entry_id=f.entry_a and r.role_code='equipment_lead' and r.assignment_status='revoked'), 2, 'reassignment preserves both revoked historical rows');
select is((select count(*)::integer from public.action_field_role_assignments r join multi_leader_fixture f on f.action_id=r.action_id where r.attendance_entry_id=f.entry_a and r.role_code='coorganizer' and r.assignment_status='active'), 1, 'revoking operational roles cannot remove coorganization');
select throws_ok(format('select public.set_action_attendance_entry_field_roles(%L,%L,3,array[%L]::text[],%L,%L)', action_id, entry_a, 'equipment_lead', 'multi-leader-test', '66666666-6666-4666-8666-666666666609'), 'PT409', 'action_attendance_entry_revision_conflict', 'a concurrent stale role edit is rejected') from multi_leader_fixture;
select public.set_action_attendance_entry_field_roles(action_id, entry_b, 2, array['weighing_lead'], 'multi-leader-test', '66666666-6666-4666-8666-666666666607') from multi_leader_fixture;
insert into public.action_field_role_assignments(action_id, user_id, attendance_entry_id, role_code, assignment_status, assigned_by_clerk_id)
select action_id, 'user_linked_fixture', null, 'equipment_lead', 'revoked', 'original-field-role-assignor' from multi_leader_fixture;
select public.mutate_action_attendance_entry_legacy(action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666608', 'link', entry_b, 3, '{"clerk_user_id":"user_linked_fixture"}') from multi_leader_fixture;
select is((select count(*)::integer from public.action_field_role_assignments r join multi_leader_fixture f on f.action_id=r.action_id where r.attendance_entry_id=f.entry_b and r.user_id='user_linked_fixture' and r.role_code='weighing_lead' and r.assignment_status='active'), 1, 'linking an entry reconciles its active operational assignment to the account');
select is((select count(*)::integer from public.action_field_role_assignments r join multi_leader_fixture f on f.action_id=r.action_id where r.attendance_entry_id=f.entry_b and r.user_id='user_linked_fixture' and r.role_code='equipment_lead' and r.assignment_status='revoked' and r.assigned_by_clerk_id='original-field-role-assignor'), 1, 'account linking preserves revoked role history and its original attribution');
select is((select count(*)::integer from public.action_field_role_assignments r join multi_leader_fixture f on f.action_id=r.action_id where r.attendance_entry_id=f.entry_b and r.user_id is null and r.role_code='coorganizer' and r.assignment_status='active'), 1, 'linking does not duplicate forecast coorganization into operational assignments');

select public.mutate_action_attendance_team_batch(action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666614',
  jsonb_build_array(jsonb_build_object('entryId', entry_b, 'targetTeamId', team_b)),
  jsonb_build_array(jsonb_build_object('teamId', team_a, 'revision', 4), jsonb_build_object('teamId', team_b, 'revision', 1))) from multi_leader_fixture;
select is(public.mutate_action_attendance_team_batch(action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666614',
  jsonb_build_array(jsonb_build_object('entryId', entry_b, 'targetTeamId', team_b)),
  jsonb_build_array(jsonb_build_object('teamId', team_a, 'revision', 4), jsonb_build_object('teamId', team_b, 'revision', 1)))->>'alreadyProcessed', 'false', 'batch retry returns the original move') from multi_leader_fixture;
select throws_ok(format($sql$select public.mutate_action_attendance_team_batch(%L,'multi-leader-test',%L,%L::jsonb,%L::jsonb)$sql$,
  action_id, '66666666-6666-4666-8666-666666666614', jsonb_build_array(jsonb_build_object('entryId', entry_b, 'targetTeamId', team_a)),
  jsonb_build_array(jsonb_build_object('teamId', team_a, 'revision', 4), jsonb_build_object('teamId', team_b, 'revision', 1))),
  '22023', 'idempotency_key_reused', 'batch retry cannot alter the requested exchange') from multi_leader_fixture;
select is((select count(*)::integer from public.action_attendance_team_members m join multi_leader_fixture f on f.action_id=m.action_id and f.team_a=m.team_id where m.is_leader), 1, 'moving a leader removes only the old membership designation');
select is((select is_leader from public.action_attendance_team_members m join multi_leader_fixture f on f.action_id=m.action_id and f.entry_b=m.entry_id and f.team_b=m.team_id), false, 'a moved member does not become a leader in the destination team implicitly');
select public.mutate_action_attendance_team_batch(action_id, 'multi-leader-test', '66666666-6666-4666-8666-666666666615',
  jsonb_build_array(jsonb_build_object('entryId', entry_a, 'targetTeamId', team_b), jsonb_build_object('entryId', entry_b, 'targetTeamId', team_a)),
  jsonb_build_array(jsonb_build_object('teamId', team_a, 'revision', 5), jsonb_build_object('teamId', team_b, 'revision', 2))) from multi_leader_fixture;
select is((select count(*)::integer from public.action_attendance_team_members m join multi_leader_fixture f on f.action_id=m.action_id and f.team_a=m.team_id where m.is_leader), 0, 'swapping members releases only leadership attached to the moved memberships');
select is((select count(*)::integer from public.action_field_role_assignments r join multi_leader_fixture f on f.action_id=r.action_id where r.attendance_entry_id in (f.entry_a,f.entry_b) and r.user_id is null and r.role_code='coorganizer' and r.assignment_status='active'), 2, 'anonymous coorganizers retain their action-scoped forecast status after a move');
select is((select count(*)::integer from public.action_organizers o join multi_leader_fixture f on f.action_id=o.action_id), 0, 'forecast coorganization does not grant account-based organizer privileges');

reset role;
select * from finish();
rollback;
