-- Run only against the ephemeral PostgreSQL replay.
begin;
select plan(18);
select ok((select relrowsecurity from pg_class where oid='public.organization_environmental_reports'::regclass),'reports use RLS');
select ok((select relrowsecurity from pg_class where oid='public.organization_environmental_report_versions'::regclass),'versions use RLS');
select ok(not has_table_privilege('authenticated','public.organization_environmental_reports','SELECT'),'browser cannot read reports directly');
select ok(not has_table_privilege('service_role','public.organization_environmental_report_versions','UPDATE'),'server cannot rewrite snapshots directly');
select ok(not has_function_privilege('anon','public.write_organization_environmental_report(uuid,text,uuid,text,text,boolean,integer)','EXECUTE'),'anonymous cannot write');
select ok(has_function_privilege('service_role','public.write_organization_environmental_report(uuid,text,uuid,text,text,boolean,integer)','EXECUTE'),'server can invoke checked write');
insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
values('00000000-0000-4000-8000-000000000801','collective-owner','Association test','association','association-test','Contact','email','test@example.test','Test','accepted','accepted');
insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
values('test-collective','00000000-0000-4000-8000-000000000801','accepted',now(),'reviewer','{}');
select public.bootstrap_organization('test-collective','association-test','reviewer','00000000-0000-4000-8000-000000000802');
select is(public.organization_organizer_type((select id from public.organizations where partner_entry_id='test-collective')),'association','association type resolved from accepted source');
select is(public.organization_actor_role((select id from public.organizations where partner_entry_id='test-collective'),'collective-owner'),'owner','verified applicant owns organization');
select throws_ok(format('select public.write_organization_environmental_report(%L,%L,null,%L,%L,false,null)',(select id from public.organizations where partner_entry_id='test-collective'),'outsider','Test','cleanmymap_2027'),'42501',null,'outsider cannot write');
select public.write_organization_environmental_report((select id from public.organizations where partner_entry_id='test-collective'),'collective-owner',null,'Test','cleanmymap_2027',false,null);
select is(jsonb_array_length(public.public_organization_environmental_reports((select id from public.organizations where partner_entry_id='test-collective'))),0,'new report private');
select public.set_organization_environmental_publication((select id from public.organizations where partner_entry_id='test-collective'),'collective-owner',(select id from public.organization_environmental_reports where title='Test'),1);
select is(jsonb_array_length(public.public_organization_environmental_reports((select id from public.organizations where partner_entry_id='test-collective'))),1,'explicit version published');
select throws_ok(format('select public.set_organization_environmental_publication(%L,%L,%L,null)',(select id from public.organizations where partner_entry_id='test-collective'),'outsider',(select id from public.organization_environmental_reports where title='Test')),'42501',null,'outsider cannot revoke');
select throws_ok(format('select public.write_organization_environmental_report(%L,%L,%L,%L,%L,false,9)',(select id from public.organizations where partner_entry_id='test-collective'),'collective-owner',(select id from public.organization_environmental_reports where title='Test'),'Test','cleanmymap_2027'),'23514',null,'stale version rejected');
select public.set_organization_environmental_publication((select id from public.organizations where partner_entry_id='test-collective'),'collective-owner',(select id from public.organization_environmental_reports where title='Test'),null);
select is(jsonb_array_length(public.public_organization_environmental_reports((select id from public.organizations where partner_entry_id='test-collective'))),0,'revocation immediately hides report');
select is((select count(*)::integer from public.organization_environmental_report_versions where report_id=(select id from public.organization_environmental_reports where title='Test')),1,'history preserved');
select throws_ok(format('select public.initialize_cleanmymap_environmental_report(%L,%L,%L)',(select id from public.organizations where partner_entry_id='test-collective'),'admin','collective-owner'),'42501',null,'name alone cannot initialize CleanMyMap');
update public.partner_onboarding_requests set organization_name='CleanMyMap' where id='00000000-0000-4000-8000-000000000801';
select throws_ok(format('select public.initialize_cleanmymap_environmental_report(%L,%L,%L)',(select id from public.organizations where partner_entry_id='test-collective'),'admin','outsider'),'42501',null,'founder must be the verified owner');
select ok(public.initialize_cleanmymap_environmental_report((select id from public.organizations where partner_entry_id='test-collective'),'admin','collective-owner') is not null,'verified owner initializes published scenario');
select * from finish();
rollback;
