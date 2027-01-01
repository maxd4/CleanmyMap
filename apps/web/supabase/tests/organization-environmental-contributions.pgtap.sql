-- Ephemeral PostgreSQL replay only.
begin;
select plan(31);
select ok((select relrowsecurity from pg_class where oid='public.environmental_report_action_links'::regclass),'links use RLS');
select ok(not has_table_privilege('authenticated','public.environmental_report_action_links','SELECT'),'no direct browser access');
select ok(not has_table_privilege('service_role','public.environmental_report_action_links','INSERT'),'links require checked RPC');
select ok(not has_function_privilege('anon','public.set_environmental_engagement(uuid,text,boolean)','EXECUTE'),'anonymous cannot engage');
select ok(not has_function_privilege('authenticated','public.configure_environmental_engagement(uuid,uuid,text,boolean,text,boolean)','EXECUTE'),'browser cannot configure');
insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
values('00000000-0000-4000-8000-000000000811','eng-owner','Engagement test','association','eng-test','Contact','email','test@example.test','Test','accepted','accepted');
insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
values('test-engagement','00000000-0000-4000-8000-000000000811','accepted',now(),'reviewer','{}');
select public.bootstrap_organization('test-engagement','eng-test','reviewer','00000000-0000-4000-8000-000000000812');
select public.write_organization_environmental_report((select id from public.organizations where partner_entry_id='test-engagement'),'eng-owner',null,'Eng test','cleanmymap_2027',false,null);
create temp table eng_fixture as select r.id as report_id,r.organization_id as org_id
  from public.organization_environmental_reports r where r.title='Eng test';
select throws_ok(format('select public.set_environmental_engagement(%L,%L,true)',(select report_id from eng_fixture),'alice'),'42501',null,'closed report denied');
select throws_ok(format('select public.configure_environmental_engagement(%L,%L,%L,true,null,null)',(select org_id from eng_fixture),(select report_id from eng_fixture),'outsider'),'42501',null,'outsider cannot configure');
select public.configure_environmental_engagement((select org_id from eng_fixture),(select report_id from eng_fixture),'eng-owner',true,'alice',true);
select throws_ok(format('select public.set_environmental_engagement(%L,%L,true)',(select report_id from eng_fixture),'bob'),'42501',null,'private outsider denied');
select lives_ok(format('select public.set_environmental_engagement(%L,%L,true)',(select report_id from eng_fixture),'alice'),'invited actor joins');
select lives_ok(format('select public.set_environmental_engagement(%L,%L,true)',(select report_id from eng_fixture),'alice'),'join is idempotent');
select is(public.organization_actor_role((select org_id from eng_fixture),'alice'),null,'engagement grants no organization role');
select is(jsonb_array_length(public.list_environmental_engagements('alice')),1,'private invitation visible to actor');
select is(jsonb_array_length(public.list_environmental_engagements('bob')),0,'private report hidden from outsider');
select public.configure_environmental_engagement((select org_id from eng_fixture),(select report_id from eng_fixture),'eng-owner',true,'alice',false);
select throws_ok(format('select public.set_environmental_engagement(%L,%L,true)',(select report_id from eng_fixture),'alice'),'42501',null,'revoked invitation denied');
select public.set_organization_environmental_publication((select org_id from eng_fixture),'eng-owner',(select report_id from eng_fixture),1);
select lives_ok(format('select public.set_environmental_engagement(%L,%L,true)',(select report_id from eng_fixture),'bob'),'public engagement joins');
select lives_ok(format('select public.set_environmental_engagement(%L,%L,true)',(select report_id from eng_fixture),'carol'),'second public engagement joins');
select is(public.organization_actor_role((select org_id from eng_fixture),'bob'),null,'public engagement grants no management');
select set_config('cleanmymap.action_creation_provenance','real',true);
select set_config('request.jwt.claims','{"role":"service_role","sub":"eng-fixture"}',true);
select set_config('request.jwt.claim.role','service_role',true);
insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,access_mode,moderation_visibility,review_state,published_at,data_provenance,waste_kg,cigarette_butts, volunteers_count)
values
 ('00000000-0000-4000-8000-000000000821','carol',current_date,'Public planned','approved','pre_action','public','visible','approved',now(),'real',null,null, 1),
 ('00000000-0000-4000-8000-000000000822','carol',current_date,'Public completed','approved','post_action_complete','public','visible','approved',now(),'real',5,200, 1),
 ('00000000-0000-4000-8000-000000000823','carol',current_date,'Internal','approved','post_action_complete','internal','visible','approved',now(),'real',10,100, 1);
-- Historical links predate voluntary allocations. Seed only this legacy fixture.
alter table public.environmental_report_action_links disable trigger reject_new_collective_action_credit;
insert into public.environmental_report_action_links(action_id,report_id,actor,publish_aggregate)
select id,(select report_id from eng_fixture),'carol',true from public.actions
where id in ('00000000-0000-4000-8000-000000000821','00000000-0000-4000-8000-000000000822','00000000-0000-4000-8000-000000000823');
alter table public.environmental_report_action_links enable trigger reject_new_collective_action_credit;
select is((select count(*)::integer from public.environmental_report_contribution_ids(array[(select report_id from eng_fixture)],true)),2,'internal actions excluded');
select is((select count(*)::integer from public.environmental_report_contribution_ids(array[(select report_id from eng_fixture)],true) where phase='post_action_complete'),1,'only completed actions count as realized');
select throws_ok(format('insert into public.environmental_report_action_links values(%L,%L,%L,true)',
  '00000000-0000-4000-8000-000000000822',(select report_id from eng_fixture),'carol'),'22023',null,'new direct links are forbidden');
update public.actions set moderation_visibility='hidden' where id='00000000-0000-4000-8000-000000000822';
select is((select count(*)::integer from public.environmental_report_contribution_ids(array[(select report_id from eng_fixture)],true)),1,'hidden action removed from projection');
delete from public.actions where id='00000000-0000-4000-8000-000000000821';
select is((select count(*)::integer from public.environmental_report_contribution_ids(array[(select report_id from eng_fixture)],true)),0,'deleted action removed');
update public.actions set moderation_visibility='visible' where id='00000000-0000-4000-8000-000000000822';
select public.set_environmental_engagement((select report_id from eng_fixture),'carol',false);
select is((select count(*)::integer from public.environmental_report_contribution_ids(array[(select report_id from eng_fixture)],true)),0,'leaving removes contributions');
select public.set_environmental_engagement((select report_id from eng_fixture),'carol',true);
select is((select count(*)::integer from public.environmental_report_contribution_ids(array[(select report_id from eng_fixture)],true)),0,'rejoining does not restore public consent');
select throws_ok(format('select public.create_action_with_relations(%L::jsonb,%L::jsonb,%L::jsonb,%L,%L,%L,true)',
  jsonb_build_object('action_phase','pre_action','_personal_ai_link','{}'::jsonb,'_collective_environmental_link',
    jsonb_build_object('report_id',(select report_id from eng_fixture),'publish_aggregate',true))::text,'[]','[]','bob','req','fingerprint'),
  '22023',null,'personal and collective links mutually exclusive');
select public.set_environmental_engagement((select report_id from eng_fixture),'bob',false);
select is((select active from public.environmental_report_engagements where report_id=(select report_id from eng_fixture) and actor='bob'),false,'leave persists');
select public.set_organization_environmental_publication((select org_id from eng_fixture),'eng-owner',(select report_id from eng_fixture),null);
select throws_ok(format('select public.set_environmental_engagement(%L,%L,true)',(select report_id from eng_fixture),'carol'),'42501',null,'unpublished report requires invitation');
select is((select count(*)::integer from public.environmental_report_contribution_ids(array[(select report_id from eng_fixture)],true)),0,'unpublished has no public contributions');
select ok(not has_table_privilege('authenticated','public.environmental_report_invites','SELECT'),'invitations private');
select ok(not has_function_privilege('authenticated','public.environmental_report_contribution_ids(uuid[],boolean)','EXECUTE'),'action identifiers server only');
select ok(has_function_privilege('service_role','public.set_environmental_engagement(uuid,text,boolean)','EXECUTE'),'server can engage');
select * from finish();
rollback;
