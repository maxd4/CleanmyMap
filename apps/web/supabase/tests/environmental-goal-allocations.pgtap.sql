begin;
select plan(39);
select set_config('cleanmymap.action_creation_provenance','real',true);
select set_config('request.jwt.claims','{"role":"service_role","sub":"goal-owner"}',true);
select set_config('request.jwt.claim.role','service_role',true);
create temp table goal_fixture(org uuid, action_id uuid, participant uuid, report uuid, goal_a uuid, goal_b uuid);
do $$
declare o uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); r uuid; r2 uuid; ga uuid; gb uuid; f text;
begin
  insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
    values('00000000-0000-4000-8000-000000000961','goal-owner','Goal association','association','goal-legal','Contact','email','test@example.test','Test','accepted','accepted');
  insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
    values('goal-entry','00000000-0000-4000-8000-000000000961','accepted',now(),'reviewer','{"name":"Goal association","organizerDirectoryId":"goal-ref"}');
  insert into public.organizations(id,partner_entry_id,organizer_ref,verified_by_clerk_id) values(o,'goal-entry','goal-ref','reviewer');
  insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
    values(o,'goal-owner','owner','active'),(o,'goal-member','member','active');
  insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,organizer_type,organizer_id,organizer_name,volunteers_count,data_provenance)
    values(a,'goal-owner',current_date+1,'Goal','pending','pre_action','association','goal-ref','Goal',0,'real');
  update public.actions set preparation_data=jsonb_build_object('organizationalRelations',jsonb_build_object(
    'collectionContributorKeys',jsonb_build_array('00000000-0000-4000-8000-000000000001'))) where id=a;
  update public.actions set status='approved',action_phase='post_action_complete',event_start_at=now()-interval '1 day',
    published_at=now()-interval '1 day',waste_kg=100,cigarette_butts=100 where id=a;
  insert into public.action_participants(id,action_id,user_id,participation_status,participation_source,collection_status)
    values(p,a,'goal-member','confirmed','post_action_claim','collected');
  r:=public.write_organization_environmental_report(o,'goal-owner',null,'Scenario','cleanmymap_2027',false,null);
  f:=public.read_environmental_goal_source('organization',o::text,'goal-owner','report',r,1)->>'fingerprint';
  ga:=public.adopt_environmental_goal('organization',o::text,'goal-owner',gen_random_uuid(),null,null,'First',
    '{"wasteKg":100000000,"butts":100,"personHours":null,"carbonKg":1}',
    '{"collection":"fixture"}',jsonb_build_object('kind','report','id',r,'version',1,'fingerprint',f),'Adoption');
  r2:=public.write_organization_environmental_report(o,'goal-owner',null,'Second scenario','cleanmymap_2027',false,null);
  f:=public.read_environmental_goal_source('organization',o::text,'goal-owner','report',r2,1)->>'fingerprint';
  gb:=public.adopt_environmental_goal('organization',o::text,'goal-owner',gen_random_uuid(),null,null,'Second',
    '{"wasteKg":100000000,"butts":100,"personHours":null,"carbonKg":1}',
    '{"collection":"fixture"}',jsonb_build_object('kind','report','id',r2,'version',1,'fingerprint',f),'Adoption');
  insert into goal_fixture values(o,a,p,r,ga,gb);
end $$;
create function pg_temp.goal_sources(a uuid, q bigint) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('actionId',a,'revision',private.collection_distribution_source(a)->>'revision',
    'decisions',(select coalesce(jsonb_object_agg(p.id::text,coalesce(d.revision,0)),'{}'::jsonb)
      from public.action_participants p left join lateral (select revision from public.action_collection_part_decisions
        where participant_id=p.id order by revision desc limit 1) d on true where p.action_id=a),
    'wasteKg',q,'butts',100))
$$;
create function pg_temp.goal_command(g uuid, q jsonb, req uuid) returns jsonb language sql as $$
  select jsonb_build_object('operation','allocate','goalId',g,'metric','wasteKg','quantity',q,'requestId',req,'reason','Test')
$$;
select ok((select relrowsecurity from pg_class where oid='public.environmental_goal_allocations'::regclass),'allocations use RLS');
select ok(not has_table_privilege('authenticated','public.environmental_goal_allocations','SELECT'),'private allocations');
select ok(not has_function_privilege('authenticated','public.sync_environmental_goal_balance(text,text,text,jsonb,jsonb)','EXECUTE'),'no browser write');
select ok(has_function_privilege('service_role','public.sync_environmental_goal_balance(text,text,text,jsonb,jsonb)','EXECUTE'),'server RPC');
select throws_ok(format('select public.sync_environmental_goal_balance(%L,%L,%L,%L,null)','organization',org,'goal-member','[]'),
  '42501','goal_forbidden','member cannot manage organization goals') from goal_fixture;
select is((public.sync_environmental_goal_balance('organization',org::text,'goal-owner',pg_temp.goal_sources(action_id,100000000),null)
  #>>'{goals,0,progress,wasteKg}')::bigint,null::bigint,'adoption grants no progress') from goal_fixture;
select lives_ok(format('select public.sync_environmental_goal_balance(%L,%L,%L,%L,%L)',
  'organization',org,'goal-owner',pg_temp.goal_sources(action_id,100000000),
  pg_temp.goal_command(goal_a,'60000000','00000000-0000-4000-8000-000000000962')),'partial allocation') from goal_fixture;
select lives_ok(format('select public.sync_environmental_goal_balance(%L,%L,%L,%L,%L)',
  'organization',org,'goal-owner',pg_temp.goal_sources(action_id,100000000),
  pg_temp.goal_command(goal_a,'60000000','00000000-0000-4000-8000-000000000962')),'idempotent replay') from goal_fixture;
select is((select sum(quantity)::bigint from public.environmental_goal_allocations where goal_id=goal_a),60000000::bigint,'replay does not duplicate') from goal_fixture;
select throws_ok(format('select public.sync_environmental_goal_balance(%L,%L,%L,%L,%L)',
  'organization',org,'goal-owner',pg_temp.goal_sources(action_id,100000000),
  pg_temp.goal_command(goal_b,'50000000',gen_random_uuid())),'PT409','balance_conflict','cannot overspend across goals') from goal_fixture;
select lives_ok(format('select public.sync_environmental_goal_balance(%L,%L,%L,%L,%L)',
  'organization',org,'goal-owner',pg_temp.goal_sources(action_id,100000000),
  pg_temp.goal_command(goal_b,'"all"',gen_random_uuid())),'allocate remaining balance') from goal_fixture;
select is((select sum(quantity)::bigint from public.environmental_goal_allocations where goal_id=goal_b),40000000::bigint,'all uses remainder') from goal_fixture;
-- now() is constant within this test transaction. Establish the allocation
-- chronology explicitly so the newest-first correction does not depend on UUIDs.
update public.environmental_goal_allocations set created_at=now()-interval '1 minute'
  where goal_id=(select goal_a from goal_fixture);
select lives_ok(format('select public.sync_environmental_goal_balance(%L,%L,%L,%L,null)',
  'organization',org,'goal-owner',pg_temp.goal_sources(action_id,90000000)),'reconcile corrected source') from goal_fixture;
select is((select sum(quantity)::bigint from public.environmental_goal_allocations where goal_id in (goal_a,goal_b)),90000000::bigint,'only deficit removed') from goal_fixture;
select is((select sum(quantity)::bigint from public.environmental_goal_allocations where goal_id=goal_a),60000000::bigint,'older allocation preserved') from goal_fixture;
select ok(exists(select 1 from public.environmental_goal_events where goal_id=goal_b and operation='source_correction'),'correction audited') from goal_fixture;
select lives_ok(format('select public.sync_environmental_goal_balance(%L,%L,%L,%L,null)',
  'organization',org,'goal-owner',pg_temp.goal_sources(action_id,null)),'unknown quantity reconciles') from goal_fixture;
select is((select coalesce(sum(quantity),0)::bigint from public.environmental_goal_allocations where goal_id in (goal_a,goal_b)),0::bigint,'unknown quantity withdraws all allocations') from goal_fixture;
select ok(exists(select 1 from public.environmental_goal_events where goal_id=goal_a and operation='source_correction'),'withdrawal is audited') from goal_fixture;
select ok((public.sync_environmental_goal_balance('organization',org::text,'goal-owner',pg_temp.goal_sources(action_id,null),null)->'sources')
  @> '[{"metric":"wasteKg","state":"active","quantity":null}]'::jsonb,'unknown active source remains distinct') from goal_fixture;
select ok((public.sync_environmental_goal_balance('organization',org::text,'goal-owner',pg_temp.goal_sources(action_id,100000000),null)->'sources')
  @> '[{"metric":"wasteKg","state":"active","quantity":100000000}]'::jsonb,'restored proof becomes active') from goal_fixture;
select is((select coalesce(sum(quantity),0)::bigint from public.environmental_goal_allocations where goal_id in (goal_a,goal_b)),0::bigint,'restoration does not recreate allocations') from goal_fixture;
select lives_ok(format('select public.sync_environmental_goal_balance(%L,%L,%L,%L,%L)',
  'organization',org,'goal-owner',pg_temp.goal_sources(action_id,100000000),pg_temp.goal_command(goal_a,'10000000',gen_random_uuid())),'restored source can be allocated') from goal_fixture;
update public.actions set moderation_visibility='hidden' where id=(select action_id from goal_fixture);
select ok((public.sync_environmental_goal_balance('organization',org::text,'goal-owner','[]'::jsonb,null)->'sources')
  @> '[{"metric":"wasteKg","state":"ineligible","quantity":0}]'::jsonb,'ineligible source retained as history') from goal_fixture;
select is((select coalesce(sum(quantity),0)::bigint from public.environmental_goal_allocations where goal_id in (goal_a,goal_b)),0::bigint,'ineligible source withdraws allocations') from goal_fixture;
select ok(exists(select 1 from public.environmental_goal_events where goal_id=goal_a and operation='source_correction'),'ineligible correction remains audited') from goal_fixture;
update public.actions set moderation_visibility='visible' where id=(select action_id from goal_fixture);
select lives_ok(format('select public.refresh_environmental_goal_action(%L,%L,%L,%L,%L,%L)',
  action_id,'goal-owner',org,private.collection_distribution_source(action_id)->>'revision',
  pg_temp.goal_sources(action_id,100000000)->0->'decisions',
  jsonb_build_object('known',jsonb_build_object('wasteKg',true,'butts',true),'values',
    jsonb_build_object('organization:'||org,jsonb_build_object('wasteKg',100000000,'butts',100)))),
  'decision refresh leaves historical sources untouched') from goal_fixture;
select is((select source_revision from public.environmental_goal_sources where owner_kind='organization'
  and owner_key=org::text and action_id=goal_fixture.action_id and metric='wasteKg'),'ineligible',
  'only a full source sync can reactivate historical evidence') from goal_fixture;
select lives_ok(format('select public.sync_environmental_goal_balance(%L,%L,%L,%L,%L)',
  'organization',org,'goal-owner',pg_temp.goal_sources(action_id,100000000),pg_temp.goal_command(goal_a,'10000000',gen_random_uuid())),'requalified source can be allocated again') from goal_fixture;
select lives_ok(format('select public.set_environmental_goal_publication(%L,%L,1)','goal-owner',goal_a),'owner publishes explicitly') from goal_fixture;
select is(jsonb_array_length(public.read_public_environmental_goals(org,null)),1,'only published goal visible') from goal_fixture;
select lives_ok(format('select public.set_environmental_goal_publication(%L,%L,null)','goal-owner',goal_a),'publication revoked') from goal_fixture;
select is(jsonb_array_length(public.read_public_environmental_goals(org,null)),0,'revocation immediately hides goal') from goal_fixture;
select throws_ok(format('select public.admin_environmental_goal_audit(%L,%L)','goal-member',goal_a),
  '42501','admin_required','non-admin cannot inspect other goals') from goal_fixture;
insert into public.user_roles(user_id,role) values('goal-admin','admin');
select is(public.admin_environmental_goal_audit('goal-admin',goal_a)->>'title','First','admin can inspect named goal') from goal_fixture;
select lives_ok(format('select public.admin_revoke_environmental_allocation(%L,%L,%L,1000000,%L,%L)',
  'goal-admin',goal_a,(select id from public.environmental_goal_allocations where goal_id=goal_a and quantity>0),
  gen_random_uuid(),'Correction'),'admin can revoke with reason') from goal_fixture;
select ok(jsonb_array_length(public.read_environmental_goal_allocation_sources('organization',org::text,'goal-owner'))>0,
  'authorized owner reads existing allocation references') from goal_fixture;
select ok(exists(select 1 from jsonb_array_elements(public.read_environmental_goal_allocation_sources('organization',org::text,'goal-owner')) x
  where x->>'actionId'=action_id::text and x->>'metric'='wasteKg' and (x->>'quantity')::bigint>0),
  'allocation references retain the physical action and quantity') from goal_fixture;
select throws_ok(format('select public.read_environmental_goal_allocation_sources(%L,%L,%L)','organization',org,'outsider'),
  '42501','goal_forbidden','outsiders cannot read allocation sources') from goal_fixture;
select * from finish();
rollback;
