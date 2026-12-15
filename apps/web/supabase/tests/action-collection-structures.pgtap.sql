begin;
select plan(24);
select set_config('request.jwt.claims','{"role":"service_role","sub":"collection-owner"}',true);
select set_config('request.jwt.claim.role','service_role',true);
create temp table collection_fixture(action_id uuid, team_id uuid, participant_id uuid);
do $$
declare a uuid:=gen_random_uuid(); p uuid;
begin
  insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,organizer_type,organizer_name,volunteers_count)
    values(a,'collection-owner',current_date+1,'Collection fixture','pending','pre_action','association','Principal',0);
  update public.actions set preparation_data=jsonb_build_object('organizationalRelations',jsonb_build_object(
    'primaryExpectedParticipants',0,'independentExpectedParticipants',0,'expectedTeamCount',0,
    'coorganizers',jsonb_build_array(jsonb_build_object('structureKey','11111111-1111-4111-8111-111111111111','name','Association','organizerType','association','expectedParticipants',0)),
    'partners',jsonb_build_array(jsonb_build_object('structureKey','22222222-2222-4222-8222-222222222222','name','Soutien','role','funding','organizerType','company')),
    'collectionContributorKeys','[]'::jsonb)) where id=a;
  insert into collection_fixture(action_id) values(a);
end $$;
select ok((select relrowsecurity from pg_class where oid='public.action_collection_planning_audit'::regclass),'planning audit uses RLS');
select ok(not has_table_privilege('authenticated','public.action_collection_planning_audit','SELECT'),'planning audit private');
select ok(not has_function_privilege('authenticated','public.set_action_collection_contributors(uuid,text,uuid,jsonb,jsonb)','EXECUTE'),'browser cannot change contributors');
select ok(not has_function_privilege('service_role','public.mutate_action_attendance_entry_legacy(uuid,text,uuid,text,uuid,integer,jsonb)','EXECUTE'),'legacy entry mutation cannot be called by server role');
select throws_ok(format('select public.set_action_collection_contributors(%L,%L,%L,%L,%L)',action_id,'outsider',gen_random_uuid(),'[]','[]'),'42501','action_forbidden','outsider cannot change contributors') from collection_fixture;
select throws_ok(format('select public.set_action_collection_contributors(%L,%L,%L,%L,%L)',action_id,'collection-owner',gen_random_uuid(),'["22222222-2222-4222-8222-222222222222"]','[]'),'22023','collection_contributors_invalid','unreferenced support cannot receive a share') from collection_fixture;
insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
  values('00000000-0000-4000-8000-000000000931','fixture','Collectif','association','fixture-directory','Contact','email','test@example.test','Test','accepted','accepted');
insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
  values('collection-directory-only','00000000-0000-4000-8000-000000000931','accepted',now(),'reviewer','{"name":"Collectif"}');
update public.actions set preparation_data=jsonb_set(preparation_data,'{organizationalRelations,partners,0,directoryEntryId}','"collection-directory-only"',true)
  where id=(select action_id from collection_fixture);
select ok(private.action_collection_keys_valid(a,'["22222222-2222-4222-8222-222222222222"]'),
  'an accepted directory identity can contribute without an organization workspace') from public.actions a join collection_fixture f on f.action_id=a.id;
select is((select count(*)::integer from public.organizations where partner_entry_id='collection-directory-only'),0,'no organization workspace was created');
select is(public.set_action_collection_contributors(action_id,'collection-owner','33333333-3333-4333-8333-333333333301',
  '["00000000-0000-4000-8000-000000000001"]','[]')->>'revision','1','one contributor is versioned') from collection_fixture;
select is(public.set_action_collection_contributors(action_id,'collection-owner','33333333-3333-4333-8333-333333333301',
  '["00000000-0000-4000-8000-000000000001"]','[]')->>'revision','1','contributor retry is idempotent') from collection_fixture;
update collection_fixture set team_id=((public.create_action_attendance_team_for_structure(action_id,'collection-owner',gen_random_uuid(),'Equipe',null)->'teams'->0->'team'->>'id')::uuid);
select is((select planning_structure_key::text from public.action_attendance_teams where id=(select team_id from collection_fixture)),
  '00000000-0000-4000-8000-000000000001','single contributor is assigned automatically');
select is(public.set_action_collection_contributors(action_id,'collection-owner',gen_random_uuid(),
  '["00000000-0000-4000-8000-000000000001","11111111-1111-4111-8111-111111111111"]',
  '["00000000-0000-4000-8000-000000000001"]')->>'revision','2','multiple contributors are versioned') from collection_fixture;
select throws_ok(format('select public.set_action_attendance_team_structure(%L,%L,%L,%L,999,%L)',action_id,'collection-owner',gen_random_uuid(),team_id,'11111111-1111-4111-8111-111111111111'),
  'PT409','revision_conflict','stale team revision rejected') from collection_fixture;
select lives_ok(format('select public.set_action_attendance_team_structure(%L,%L,%L,%L,%s,%L)',action_id,'collection-owner',gen_random_uuid(),team_id,
  (select revision from public.action_attendance_teams where id=team_id),'11111111-1111-4111-8111-111111111111'),'team can choose a contributor') from collection_fixture;
select throws_ok(format('select public.mutate_action_attendance_entry(%L,%L,%L,%L,null,null,%L)',action_id,'collection-owner',gen_random_uuid(),'link','{}'),
  '42501','manual_account_link_forbidden','manual linking denied') from collection_fixture;
select throws_ok(format('select public.mutate_action_attendance_team_composition(%L,%L,%L,%L,null,%L,%L)',action_id,'collection-owner',gen_random_uuid(),'member_add','[]','{"clerkUserId":"user_other"}'),
  '42501','manual_account_link_forbidden','manual account in team add denied') from collection_fixture;
update public.actions set published_at=now() where id=(select action_id from collection_fixture);
select throws_ok(format('update public.actions set preparation_data=jsonb_set(preparation_data,%L,%L) where id=%L',
  '{organizationalRelations,collectionContributorKeys}','[]',action_id),'PT409','collection_change_requires_explicit_revision','published changes require explicit revision') from collection_fixture;
select is(public.set_action_collection_contributors(action_id,'collection-owner',gen_random_uuid(),'[]',
  '["00000000-0000-4000-8000-000000000001","11111111-1111-4111-8111-111111111111"]')->>'revision','4','explicit published change is audited') from collection_fixture;
select ok((select planning_structure_key is null from public.action_attendance_teams where id=(select team_id from collection_fixture)),'removed contributor detaches team');
update public.actions set status='approved',action_phase='post_action_complete',event_start_at=now()-interval '1 day',
  published_at=now()-interval '1 day' where id=(select action_id from collection_fixture);
insert into public.action_participants(action_id,user_id,participation_status,participation_source,joined_at)
  select action_id,'collection-member','confirmed','post_action_claim',now() from collection_fixture;
select throws_ok(format('select public.action_participation_structure_choice(%L,%L,false,null,null)',action_id,'outsider'),
  'P0002','participation_unavailable','other accounts cannot read participation choices') from collection_fixture;
select is(public.action_participation_structure_choice(action_id,'collection-member',true,null,0)->>'revision','1','participant explicitly chooses independence') from collection_fixture;
select throws_ok(format('select public.action_participation_structure_choice(%L,%L,true,%L,1)',action_id,'collection-member','99999999-9999-4999-8999-999999999999'),
  '22023','structure_not_declared','undeclared structure cannot be chosen') from collection_fixture;
select is(public.action_participation_structure_choice(action_id,'collection-member',true,'00000000-0000-4000-8000-000000000001',1)->>'revision','2','participant can choose a declared structure') from collection_fixture;
select throws_ok(format('select public.action_participation_structure_choice(%L,%L,true,null,1)',action_id,'collection-member'),
  'PT409','revision_conflict','stale personal choice rejected') from collection_fixture;
select * from finish();
rollback;
