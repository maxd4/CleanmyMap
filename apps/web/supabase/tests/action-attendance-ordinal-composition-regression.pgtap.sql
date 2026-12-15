begin;
-- Historical fixture setup only. The transaction rolls back these temporary grants.
grant execute on function public.mutate_action_attendance_team_composition_legacy(uuid,text,uuid,text,uuid,jsonb,jsonb) to service_role;

select plan(15);

create temp table composition_regression_fixture(
  action_id uuid primary key,
  camille_id uuid,
  consumed_slot_id uuid,
  roster_before_redistribution jsonb
);
grant select,insert,update on composition_regression_fixture to service_role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role","sub":"attendance-ordinal-regression-test"}',true);
select set_config('request.jwt.claim.role','service_role',true);
do $$
declare v_action_id uuid:=gen_random_uuid();
begin
  insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,volunteers_count,organizer_type)
    values(v_action_id,'attendance-ordinal-regression-test',current_date+1,'Ordinal regression','pending','pre_action',2,'spontaneous');
  update public.actions set preparation_data=jsonb_build_object('organizationalRelations',jsonb_build_object(
    'primaryExpectedParticipants',1,'independentExpectedParticipants',1,'coorganizers','[]'::jsonb)) where id=v_action_id;
  insert into composition_regression_fixture(action_id) values(v_action_id);
  update public.actions set preparation_data=jsonb_set(preparation_data,'{organizationalRelations,independentExpectedParticipants}','2'::jsonb,true),volunteers_count=3 where id=v_action_id;
  update public.actions set preparation_data=jsonb_set(preparation_data,'{organizationalRelations,independentExpectedParticipants}','1'::jsonb,true),volunteers_count=2 where id=v_action_id;
  update composition_regression_fixture set consumed_slot_id=(select id from public.action_attendance_entries where action_id=v_action_id
    and planning_structure_key='00000000-0000-4000-8000-000000000002' and planning_slot_ordinal=2);
end $$;

select is((select count(*)::integer from public.action_attendance_entries where id=(select consumed_slot_id from composition_regression_fixture)
  and is_planned_slot and deleted_at is not null),1,'fixture establishes a retired historical destination placeholder');
select public.mutate_action_attendance_team_composition(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333501','member_add',null,'[]'::jsonb,
  '{"displayLabel":"Camille Durand","structureKey":"00000000-0000-4000-8000-000000000001"}'::jsonb) from composition_regression_fixture f;
update composition_regression_fixture set camille_id=(select id from public.action_attendance_entries where action_id=composition_regression_fixture.action_id and display_label='Camille Durand' and deleted_at is null);
select public.mutate_action_attendance_team_composition(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333501','member_add',null,'[]'::jsonb,
  '{"displayLabel":"Camille Durand","structureKey":"00000000-0000-4000-8000-000000000001"}'::jsonb) from composition_regression_fixture f;
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from composition_regression_fixture) and display_label='Camille Durand' and deleted_at is null),1,'member_add replay preserves one identity');
select public.assign_action_attendance_structure_with_count_sync(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333502',f.camille_id,2,'00000000-0000-4000-8000-000000000002') from composition_regression_fixture f;
select public.assign_action_attendance_structure_with_count_sync(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333502',f.camille_id,2,'00000000-0000-4000-8000-000000000002') from composition_regression_fixture f;
select is((select count(*)::integer from public.action_attendance_entries where id=(select camille_id from composition_regression_fixture)
  and planning_structure_key='00000000-0000-4000-8000-000000000002' and planning_slot_ordinal=2 and deleted_at is null and not is_planned_slot),1,'identified participant atomically takes destination ordinal two');
select is((select count(*)::integer from public.action_attendance_entries where id=(select consumed_slot_id from composition_regression_fixture)
  and planning_slot_ordinal is null and deleted_at is not null),1,'consumed placeholder remains a tombstone without an ordinal');
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from composition_regression_fixture) and deleted_at is null),3,'structure move retains exactly three active entries');
select is((select jsonb_build_array(
  (select count(*) from public.action_attendance_entries where action_id=(select action_id from composition_regression_fixture) and planning_structure_key='00000000-0000-4000-8000-000000000001' and deleted_at is null),
  (select count(*) from public.action_attendance_entries where action_id=(select action_id from composition_regression_fixture) and planning_structure_key='00000000-0000-4000-8000-000000000002' and deleted_at is null))),
  '[1,2]'::jsonb,'structure movement preserves the expected one primary and two independent entries');
select is((select count(*)::integer from public.action_attendance_entry_audit where action_id=(select action_id from composition_regression_fixture)
  and request_id='33333333-3333-4333-8333-333333333502' and operation='structure_assign'),1,'structure assignment replay retains one audit');
select public.set_action_attendance_entry_field_roles(f.action_id,f.camille_id,(select revision from public.action_attendance_entries where id=f.camille_id),array['equipment_lead'],'attendance-ordinal-owner','33333333-3333-4333-8333-333333333503') from composition_regression_fixture f;
update composition_regression_fixture f set roster_before_redistribution=(select jsonb_agg(jsonb_build_object('id',e.id,'structure',e.planning_structure_key,'ordinal',e.planning_slot_ordinal,
  'provenance',e.provenance,'category',e.demographic_category,'source',e.demographic_category_source,'roles',coalesce(r.roles,'[]'::jsonb)) order by e.id)
  from public.action_attendance_entries e left join lateral (select jsonb_agg(a.role_code order by a.role_code) roles from public.action_field_role_assignments a
    where a.action_id=e.action_id and a.attendance_entry_id=e.id and a.assignment_status='active') r on true
  where e.action_id=f.action_id and e.deleted_at is null);
select public.mutate_action_attendance_team_composition(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333504','auto_distribute',null,'[]'::jsonb,'{"teamCount":0}'::jsonb) from composition_regression_fixture f;
select public.mutate_action_attendance_team_composition(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333504','auto_distribute',null,'[]'::jsonb,'{"teamCount":0}'::jsonb) from composition_regression_fixture f;
select public.mutate_action_attendance_team_composition(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333505','auto_distribute',null,'[]'::jsonb,'{"teamCount":0}'::jsonb) from composition_regression_fixture f;
select public.mutate_action_attendance_team_composition(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333506','auto_distribute',null,'[]'::jsonb,'{"teamCount":2}'::jsonb) from composition_regression_fixture f;
select public.mutate_action_attendance_team_composition(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333507','auto_distribute',null,
  (select jsonb_agg(jsonb_build_object('teamId',id,'revision',revision) order by id) from public.action_attendance_teams where action_id=f.action_id),'{"teamCount":0}'::jsonb) from composition_regression_fixture f;
select public.mutate_action_attendance_team_composition(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333508','auto_distribute',null,'[]'::jsonb,'{"teamCount":2}'::jsonb) from composition_regression_fixture f;
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from composition_regression_fixture) and planning_structure_key='00000000-0000-4000-8000-000000000002' and planning_slot_ordinal=2 and is_planned_slot and deleted_at is null),0,'repeated zero-team and multi-team synchronizations never resurrect the consumed slot');
select is((select jsonb_agg(jsonb_build_object('id',e.id,'structure',e.planning_structure_key,'ordinal',e.planning_slot_ordinal,
  'provenance',e.provenance,'category',e.demographic_category,'source',e.demographic_category_source,'roles',coalesce(r.roles,'[]'::jsonb)) order by e.id)
  from public.action_attendance_entries e left join lateral (select jsonb_agg(a.role_code order by a.role_code) roles from public.action_field_role_assignments a
    where a.action_id=e.action_id and a.attendance_entry_id=e.id and a.assignment_status='active') r on true
  where e.action_id=(select action_id from composition_regression_fixture) and e.deleted_at is null),
  (select roster_before_redistribution from composition_regression_fixture),'redistribution preserves exact identities, origins, categories, provenance and responsibilities');
select is((select count(*)::integer from public.action_attendance_entries where action_id=(select action_id from composition_regression_fixture) and deleted_at is null),3,'repeated zero-team and multi-team changes preserve exactly three active entries');
select is((select jsonb_build_array(
  (select count(*) from public.action_attendance_entries where action_id=(select action_id from composition_regression_fixture) and planning_structure_key='00000000-0000-4000-8000-000000000001' and deleted_at is null),
  (select count(*) from public.action_attendance_entries where action_id=(select action_id from composition_regression_fixture) and planning_structure_key='00000000-0000-4000-8000-000000000002' and deleted_at is null))),
  '[1,2]'::jsonb,'repeated redistributions retain the one-to-two structure totals');

insert into public.profiles(id,display_name) values ('attendance-ordinal-no-consent','Synthetic A'),('attendance-ordinal-consented','Synthetic B'),('attendance-ordinal-revoked','Synthetic C'),('attendance-ordinal-explicit','Synthetic D');
insert into public.private_profile_demographic_preferences(user_id,demographic_category) values ('attendance-ordinal-no-consent','child'),('attendance-ordinal-consented','retired'),('attendance-ordinal-revoked','child'),('attendance-ordinal-explicit','retired');
insert into public.action_attendance_demographic_share_consents(action_id,user_id,consent_version,consented_at) select action_id,user_id,'demographic-category-share-v1',now()
  from composition_regression_fixture cross join (values('attendance-ordinal-consented'),('attendance-ordinal-revoked'),('attendance-ordinal-explicit')) u(user_id);
update public.action_attendance_demographic_share_consents set revoked_at=now() where action_id=(select action_id from composition_regression_fixture) and user_id='attendance-ordinal-revoked';
select public.mutate_action_attendance_team_composition_legacy(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333509','member_add',null,'[]'::jsonb,
  '{"displayLabel":"Sans consentement","structureKey":"00000000-0000-4000-8000-000000000001","clerkUserId":"attendance-ordinal-no-consent"}'::jsonb) from composition_regression_fixture f;
select is((select demographic_category||':'||demographic_category_source from public.action_attendance_entries where action_id=(select action_id from composition_regression_fixture) and clerk_user_id='attendance-ordinal-no-consent' and deleted_at is null),'adult:forecast_default','member_add ignores preference without action consent');
select public.mutate_action_attendance_team_composition_legacy(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333510','member_add',null,'[]'::jsonb,
  '{"displayLabel":"Consentement actif","structureKey":"00000000-0000-4000-8000-000000000001","clerkUserId":"attendance-ordinal-consented"}'::jsonb) from composition_regression_fixture f;
select is((select demographic_category||':'||demographic_category_source from public.action_attendance_entries where action_id=(select action_id from composition_regression_fixture) and clerk_user_id='attendance-ordinal-consented' and deleted_at is null),'retired:account_preference','member_add uses a personally chosen category with active consent');
select public.mutate_action_attendance_team_composition_legacy(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333511','member_add',null,'[]'::jsonb,
  '{"displayLabel":"Consentement révoqué","structureKey":"00000000-0000-4000-8000-000000000001","clerkUserId":"attendance-ordinal-revoked"}'::jsonb) from composition_regression_fixture f;
select is((select demographic_category||':'||demographic_category_source from public.action_attendance_entries where action_id=(select action_id from composition_regression_fixture) and clerk_user_id='attendance-ordinal-revoked' and deleted_at is null),'adult:forecast_default','member_add ignores a revoked preference');
select public.mutate_action_attendance_team_composition_legacy(f.action_id,'attendance-ordinal-owner','33333333-3333-4333-8333-333333333512','member_add',null,'[]'::jsonb,
  '{"displayLabel":"Catégorie explicite","structureKey":"00000000-0000-4000-8000-000000000001","clerkUserId":"attendance-ordinal-explicit","demographicCategory":"child"}'::jsonb) from composition_regression_fixture f;
select is((select demographic_category||':'||demographic_category_source from public.action_attendance_entries where action_id=(select action_id from composition_regression_fixture) and clerk_user_id='attendance-ordinal-explicit' and deleted_at is null),'child:organizer','member_add gives explicit action category priority over a consented preference');

reset role;
select * from finish();
rollback;
