begin;
select plan(20);
select set_config('cleanmymap.action_creation_provenance','real',true);
select set_config('request.jwt.claims','{"role":"service_role","sub":"distribution-owner"}',true);
select set_config('request.jwt.claim.role','service_role',true);
create temp table distribution_fixture(action_id uuid, participant_id uuid, org_a uuid, org_b uuid, source_revision text);
do $$
declare a uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); oa uuid:=gen_random_uuid(); ob uuid:=gen_random_uuid();
begin
  insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
    values('00000000-0000-4000-8000-000000000951','distribution-owner','A','association','distribution-a','Contact','email','test@example.test','Test','accepted','accepted'),
          ('00000000-0000-4000-8000-000000000952','distribution-owner-b','B','entreprise','distribution-b','Contact','email','test@example.test','Test','accepted','accepted');
  insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
    values('distribution-a','00000000-0000-4000-8000-000000000951','accepted',now(),'reviewer','{"name":"A","organizerDirectoryId":"distribution-ref-a"}'),
          ('distribution-b','00000000-0000-4000-8000-000000000952','accepted',now(),'reviewer','{"name":"B","organizerDirectoryId":"distribution-ref-b"}');
  insert into public.organizations(id,partner_entry_id,organizer_ref,verified_by_clerk_id)
    values(oa,'distribution-a','distribution-ref-a','reviewer'),(ob,'distribution-b','distribution-ref-b','reviewer');
  insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
    values(oa,'distribution-owner','owner','active'),(ob,'distribution-owner-b','owner','active'),
          (oa,'distribution-member','member','active');
  insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,organizer_type,organizer_id,organizer_name,volunteers_count,data_provenance)
    values(a,'distribution-owner',current_date+1,'Distribution','pending','pre_action','association','distribution-ref-a','A',0,'real');
  update public.actions set preparation_data=jsonb_build_object('organizationalRelations',jsonb_build_object(
    'collectionContributorKeys',jsonb_build_array('00000000-0000-4000-8000-000000000001'))) where id=a;
  update public.actions set status='approved',action_phase='post_action_complete',event_start_at=now()-interval '1 day',
    published_at=now()-interval '1 day',waste_kg=100,cigarette_butts=100 where id=a;
  insert into public.action_participants(id,action_id,user_id,participation_status,participation_source,collection_status)
    values(p,a,'distribution-member','confirmed','post_action_claim','collected');
  insert into distribution_fixture values(a,p,oa,ob,private.collection_distribution_source(a)->>'revision');
end $$;
select ok((select relrowsecurity from pg_class where oid='public.action_collection_part_decisions'::regclass),'decision history uses RLS');
select ok(not has_table_privilege('authenticated','public.action_collection_part_decisions','SELECT'),'decisions are private');
select ok(not has_function_privilege('authenticated','public.set_collection_part_decision(uuid,text,uuid,uuid,text,integer,text,uuid,text)','EXECUTE'),'browser cannot write');
select ok(has_function_privilege('service_role','public.set_collection_part_decision(uuid,text,uuid,uuid,text,integer,text,uuid,text)','EXECUTE'),'server can write');
select throws_ok(format('select public.read_collection_distribution(%L,%L,null,true)',action_id,'outsider'),'42501','participant_required','outsider cannot read') from distribution_fixture;
select throws_ok(format('select public.set_collection_part_decision(%L,%L,%L,%L,%L,0,%L,%L,null)',action_id,'distribution-member',participant_id,gen_random_uuid(),source_revision,'organization',org_b),
  '42501','destination_forbidden','external destination closed by default') from distribution_fixture;
select throws_ok(format('select public.set_external_collection_parts(%L,%L,true,%L)',org_b,'distribution-member',gen_random_uuid()),
  '42501','organization_forbidden','member cannot open organization') from distribution_fixture;
select is(public.set_external_collection_parts(org_b,'distribution-owner-b',true,'00000000-0000-4000-8000-000000000953'),true,'owner opts in') from distribution_fixture;
select is(public.set_external_collection_parts(org_b,'distribution-owner-b',true,'00000000-0000-4000-8000-000000000953'),true,'setting replay is idempotent') from distribution_fixture;
select is(public.set_collection_part_decision(action_id,'distribution-member',participant_id,'00000000-0000-4000-8000-000000000954',source_revision,0,'personal',null,null)->>'revision','1','personal decision recorded') from distribution_fixture;
select is(public.set_collection_part_decision(action_id,'distribution-member',participant_id,'00000000-0000-4000-8000-000000000954',source_revision,0,'personal',null,null)->>'revision','1','decision replay idempotent') from distribution_fixture;
select throws_ok(format('select public.set_collection_part_decision(%L,%L,%L,%L,%L,0,%L,null,null)',action_id,'distribution-member',participant_id,gen_random_uuid(),source_revision,'collective'),
  'PT409','revision_conflict','stale concurrent revision rejected') from distribution_fixture;
select is(public.set_collection_part_decision(action_id,'distribution-member',participant_id,gen_random_uuid(),source_revision,1,'organization',org_b,null)->>'revision','2','external contribution replaces personal choice') from distribution_fixture;
select is((select contribution_origin from public.action_collection_part_decisions where participant_id=f.participant_id and revision=2),'external','origin recorded at decision time') from distribution_fixture f;
select throws_ok(format('select public.read_collection_part_audit(%L,%L,%L)',action_id,'outsider',participant_id),'42501','audit_forbidden','audit protected') from distribution_fixture;
select is(jsonb_array_length(public.read_collection_part_audit(action_id,'distribution-owner-b',participant_id)),1,'recipient manager sees only its own audit') from distribution_fixture;
select is(public.set_collection_part_decision(action_id,'distribution-owner-b',participant_id,gen_random_uuid(),source_revision,2,'collective',null,'Correction autorisée')->>'revision','3','manager revokes recipient decision') from distribution_fixture;
select is((select waste_kg from public.actions where id=f.action_id),100::numeric,'physical measurement unchanged') from distribution_fixture f;
select is((select participation_status from public.action_participants where id=f.participant_id),'confirmed','participation unchanged') from distribution_fixture f;
update public.actions set waste_kg=99 where id=(select action_id from distribution_fixture);
select throws_ok(format('select public.set_collection_part_decision(%L,%L,%L,%L,%L,3,%L,null,null)',action_id,'distribution-member',participant_id,gen_random_uuid(),source_revision,'personal'),
  'PT409','revision_conflict','source corrections invalidate stale commands') from distribution_fixture;
select * from finish();
rollback;