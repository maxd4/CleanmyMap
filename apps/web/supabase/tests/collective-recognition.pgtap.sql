begin;
select plan(12);
select set_config('cleanmymap.action_creation_provenance','real',true);
select set_config('request.jwt.claims','{"role":"service_role","sub":"recognition-owner"}',true);
select set_config('request.jwt.claim.role','service_role',true);
select ok(not has_function_privilege('authenticated','public.list_collective_spirit_evidence(text)','EXECUTE'),'personal evidence is server only');
select ok(not has_function_privilege('anon','public.read_public_interstructure_cooperation(uuid)','EXECUTE'),'public RPC is server only');
select ok(has_function_privilege('service_role','public.list_collective_spirit_evidence(text)','EXECUTE'),'server can read evidence');
select throws_ok($$select * from public.list_collective_spirit_evidence('')$$,'42501','actor_required','actor is required');

create temp table recognition_fixture(action_id uuid, participant_id uuid);
do $$
declare a uuid:=gen_random_uuid(); p uuid:=gen_random_uuid();
begin
  insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
    values ('00000000-0000-4000-8000-000000000961','recognition-owner','A','association','recognition-a','Contact','email','test@example.test','Test','accepted','accepted'),
           ('00000000-0000-4000-8000-000000000962','recognition-owner','B','association','recognition-b','Contact','email','test@example.test','Test','accepted','accepted');
  insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
    values ('recognition-a','00000000-0000-4000-8000-000000000961','accepted',now(),'reviewer','{"name":"A","organizerDirectoryId":"recognition-ref"}'),
           ('recognition-b','00000000-0000-4000-8000-000000000962','accepted',now(),'reviewer','{"name":"B"}');
  insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,organizer_type,organizer_id,organizer_name,volunteers_count,data_provenance)
    values(a,'recognition-owner',current_date+1,'Fixture','pending','pre_action','association','recognition-ref','A',0,'real');
  update public.actions set preparation_data=jsonb_build_object('organizationalRelations',jsonb_build_object(
    'partners',jsonb_build_array(jsonb_build_object('structureKey','00000000-0000-4000-8000-000000000963','directoryEntryId','recognition-b')),
    'collectionContributorKeys',jsonb_build_array('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000963')))
    where id=a;
  update public.actions set status='approved',action_phase='post_action_complete',event_start_at=now()-interval '1 day',
    published_at=now()-interval '1 day',access_mode='public',waste_kg=10 where id=a;
  insert into public.action_participants(id,action_id,user_id,participation_status,participation_source,collection_status)
    values(p,a,'recognition-person','confirmed','post_action_claim','collected');
  insert into recognition_fixture values(a,p);
end $$;
select is((select count(*)::int from public.list_collective_spirit_evidence('recognition-person')),0,'no implicit decision');
insert into public.action_collection_part_decisions(participant_id,revision,request_id,actor,decision,source_revision)
  select participant_id,1,gen_random_uuid(),'recognition-person','collective','fixture' from recognition_fixture;
select is((select count(*)::int from public.list_collective_spirit_evidence('recognition-person')),1,'explicit personal decision is discoverable');
select is(public.read_public_interstructure_cooperation(action_id),true,'two selected directory structures qualify') from recognition_fixture;
insert into public.action_collection_part_decisions(participant_id,revision,request_id,actor,decision,source_revision)
  select participant_id,2,gen_random_uuid(),'manager','collective','fixture' from recognition_fixture;
select is((select count(*)::int from public.list_collective_spirit_evidence('recognition-person')),0,'a manager correction cannot confirm for the participant');
do $$
declare a uuid:=(select action_id from recognition_fixture); prior jsonb;
begin
  select preparation_data #> '{organizationalRelations,collectionContributorKeys}' into prior from public.actions where id=a;
  perform public.set_action_collection_contributors(a,'recognition-owner',gen_random_uuid(),
    '["00000000-0000-4000-8000-000000000001"]',prior);
end $$;
select is(public.read_public_interstructure_cooperation(action_id),false,'a partner alone does not qualify') from recognition_fixture;
update public.actions set access_mode='internal' where id=(select action_id from recognition_fixture);
select is(public.read_public_interstructure_cooperation(action_id),null::boolean,'internal action is not public') from recognition_fixture;
update public.actions set access_mode='public',moderation_visibility='hidden' where id=(select action_id from recognition_fixture);
select is(public.read_public_interstructure_cooperation(action_id),null::boolean,'hidden action is not public') from recognition_fixture;
update public.actions set moderation_visibility='visible',status='pending' where id=(select action_id from recognition_fixture);
select is(public.read_public_interstructure_cooperation(action_id),null::boolean,'unapproved action is not public') from recognition_fixture;
select * from finish();
rollback;
