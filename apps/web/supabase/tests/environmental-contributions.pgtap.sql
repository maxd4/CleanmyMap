begin;
select plan(22);
select set_config('request.jwt.claims','{"role":"service_role","sub":"eng16-owner"}',true);
select set_config('request.jwt.claim.role','service_role',true);
create temp table contribution_fixture(org uuid, goal uuid, contribution uuid, request uuid, snapshot jsonb);
do $$
declare o uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); c uuid; req uuid:=gen_random_uuid();
  s jsonb:='{"kind":"funding","status":"documented","date":"2026-12-15","scope":"operational","project":"goodplanet","offerId":"goodplanet","currency":"EUR","committedMinor":10000,"paidMinor":5000,"evidence":"private receipt","catalogVersion":"2026.12-v2","tariff":{"id":"goodplanet","perTonne":28,"currency":"EUR","version":"old"}}';
begin
  insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
    values('00000000-0000-4000-8000-000000000916','eng16-owner','Eng16 association','association','eng16-legal','Contact','email','test@example.test','Test','accepted','accepted');
  insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
    values('eng16-entry','00000000-0000-4000-8000-000000000916','accepted',now(),'reviewer','{"name":"Eng16 association","organizerDirectoryId":"eng16-ref"}');
  insert into public.organizations(id,partner_entry_id,organizer_ref,verified_by_clerk_id) values(o,'eng16-entry','eng16-ref','reviewer');
  insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
    values(o,'eng16-owner','owner','active'),(o,'eng16-manager','manager','active'),(o,'eng16-member','member','active');
  insert into public.environmental_goals(id,owner_kind,owner_key,current_version,created_by)
    values(g,'personal','eng16-owner',1,'eng16-owner');
  insert into public.environmental_goal_versions(goal_id,version,title,targets,methodology,source_ref,actor,reason)
    values(g,1,'Goal','{"contract":"ai-environmental-goal-v2","scope":"operational","carbonKg":2000,"waterLiters":null}','{}','{}','eng16-owner','Test');
  c:=public.write_environmental_contribution('personal','eng16-owner','eng16-owner',req,
    jsonb_build_object('operation','create','snapshot',s,'sourceKey','eng16-source'));
  insert into contribution_fixture values(o,g,c,req,s);
end $$;
select ok((select relrowsecurity from pg_class where oid='public.environmental_contributions'::regclass),'RLS enabled');
select ok(not has_table_privilege('authenticated','public.environmental_contribution_versions','SELECT'),'private history');
select ok(not has_function_privilege('authenticated','public.read_environmental_contributions(text,text,text)','EXECUTE'),'no browser read');
select ok(has_function_privilege('service_role','public.write_environmental_contribution(text,text,text,uuid,jsonb)','EXECUTE'),'server writer');
select is(public.write_environmental_contribution('personal','eng16-owner','eng16-owner',request,
  jsonb_build_object('operation','create','snapshot',snapshot,'sourceKey','eng16-source')),contribution,'replay returns same identity') from contribution_fixture;
select throws_ok(format('select public.write_environmental_contribution(%L,%L,%L,%L,%L)',
  'personal','eng16-owner','eng16-owner',request,'{"operation":"create","snapshot":{}}'),'PT409','request_reused','changed replay rejected') from contribution_fixture;
select throws_ok(format('select public.write_environmental_contribution(%L,%L,%L,%L,%L)',
  'personal','eng16-owner','eng16-owner',gen_random_uuid(),jsonb_build_object('operation','create','snapshot',snapshot,'sourceKey','eng16-source')),
  'PT409','contribution_conflict','duplicate source rejected') from contribution_fixture;
select throws_ok($$select public.read_environmental_contributions('personal','eng16-owner','other')$$,'42501','goal_forbidden','personal privacy');
select throws_ok(format('select public.read_environmental_contributions(%L,%L,%L)','organization',org,'eng16-member'),
  '42501','goal_forbidden','member cannot read organization') from contribution_fixture;
select lives_ok(format('select public.write_environmental_contribution(%L,%L,%L,%L,%L)',
  'personal','eng16-owner','eng16-owner',gen_random_uuid(),jsonb_build_object('operation','assign','id',contribution,'expected',1,'goalId',goal,'goalVersion',1)),
  'assign once') from contribution_fixture;
select throws_ok(format('select public.write_environmental_contribution(%L,%L,%L,%L,%L)',
  'personal','eng16-owner','eng16-owner',gen_random_uuid(),jsonb_build_object('operation','assign','id',contribution,'expected',2,'goalId',goal,'goalVersion',1)),
  'PT409','allocation_conflict','no double assignment') from contribution_fixture;
select throws_ok(format('select public.write_environmental_contribution(%L,%L,%L,%L,%L)',
  'personal','eng16-owner','eng16-owner',gen_random_uuid(),jsonb_build_object('operation','cancel','id',contribution,'expected',1)),
  'PT409','revision_conflict','stale revision rejected') from contribution_fixture;
select lives_ok(format('select public.write_environmental_contribution(%L,%L,%L,%L,%L)',
  'personal','eng16-owner','eng16-owner',gen_random_uuid(),jsonb_build_object('operation','revise','id',contribution,'expected',2,
    'snapshot',jsonb_set(jsonb_set(snapshot,'{paidMinor}','7500'),'{tariff,version}','"new"'))),'correct payment') from contribution_fixture;
select is((select snapshot#>>'{tariff,version}' from public.environmental_contributions where id=contribution),'old','historical tariff preserved') from contribution_fixture;
select is((select goal_id from public.environmental_contributions where id=contribution),null::uuid,'correction releases allocation') from contribution_fixture;
select lives_ok(format('select public.write_environmental_contribution(%L,%L,%L,%L,%L)',
  'personal','eng16-owner','eng16-owner',gen_random_uuid(),jsonb_build_object('operation','transfer','id',contribution,'expected',3,'destinationKind','organization','destinationKey',org)),
  'authorized transfer') from contribution_fixture;
select ok(not (public.read_environmental_contributions('organization',org::text,'eng16-manager')->0->'snapshot' ? 'evidence'),
  'other manager cannot read private evidence') from contribution_fixture;
select throws_ok(format('select public.read_environmental_contributions(%L,%L,%L)','personal','eng16-owner','other'),
  '42501','goal_forbidden','forged personal owner denied') from contribution_fixture;
select lives_ok(format('select public.write_environmental_contribution(%L,%L,%L,%L,%L)',
  'organization',org,'eng16-owner',gen_random_uuid(),jsonb_build_object('operation','cancel','id',contribution,'expected',4)),
  'cancel transferred contribution') from contribution_fixture;
select is((select count(*)::integer from public.environmental_contribution_versions where contribution_id=contribution),5,'history retains each revision') from contribution_fixture;
select is(jsonb_array_length(public.read_environmental_contribution_history('organization',org::text,'eng16-manager',contribution)),
  2,'destination cannot read previous personal revisions') from contribution_fixture;
select ok(not (public.read_environmental_contribution_history('organization',org::text,'eng16-manager',contribution)->0->'value' ? 'evidence'),
  'history redacts private evidence') from contribution_fixture;
select * from finish();
rollback;
