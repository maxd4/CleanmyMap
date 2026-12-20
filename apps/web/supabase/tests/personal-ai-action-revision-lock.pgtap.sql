begin;
select plan(22);
select set_config('request.jwt.claims','{"role":"service_role","sub":"ia001-owner"}',true);
create function pg_temp.ai_declaration() returns jsonb language sql as $$
  select jsonb_build_object(
      'normalizationVersion', 'personal-ai-declaration-v1', 'provider', 'MANUAL', 'source', 'MANUAL',
      'sourceVersion', null, 'provenance', 'USER_DECLARED', 'granularity', 'UNKNOWN',
      'periodStartUtc', '2026-01-01T00:00:00.000Z', 'periodEndUtc', '2026-02-01T00:00:00.000Z',
      'modelRaw', null, 'modelCanonical', null, 'operator', null, 'execution', 'CLOUD',
      'inferenceRegion', null, 'access', 'API', 'requestCount', null,
      'tokens', jsonb_build_object('inputTotal', null, 'inputUncached', null, 'cacheRead', null, 'cacheWrite', null,
        'outputVisible', null, 'outputReasoning', null, 'outputTotal', null, 'reasoningRelation', 'UNKNOWN', 'logicalTotal', null),
      'modality', jsonb_build_object('images', null, 'audioMinutes', null, 'videoSeconds', null),
      'energy', jsonb_build_object('kwh', null, 'boundary', null, 'evidence', null, 'averageWatts', null, 'durationSeconds', null, 'idleWatts', null)
    )
$$;

create temporary table ia001_fixture as
select id from public.save_personal_ai_declaration_for_owner(
  'ia001-owner',null,pg_temp.ai_declaration(),null,
  '{"physicalTotals":{"operationalKgCo2e":1},"methodologyTrace":{}}','method-v1','factor-v1',null);
create function pg_temp.ia001_create(p_actor text,p_request text,p_revision jsonb)
returns table(action_id uuid,replayed boolean) language sql as $$
  select * from public.create_action_with_relations(
    jsonb_build_object('created_by_clerk_id',p_actor,'actor_name','AI Owner',
      'organizer_type','spontaneous','organizer_id',p_actor,'organizer_name','AI Owner',
      'client_request_id',p_request,'action_date',current_date+10,'location_label','AI fixture',
      'waste_kg',0,'cigarette_butts',0,'volunteers_count',1,'duration_minutes',0,
      'status','pending','action_phase','pre_action','access_mode','public',
      '_personal_ai_link',jsonb_build_object('declaration_id',(select id from ia001_fixture),
        'projection','{"version":"personal-ai-cleanwalk-link-v1"}'::jsonb,'expected_revision',p_revision)),
    '[]','[]',p_actor,p_request,'fingerprint-'||p_request,false);
$$;
create function pg_temp.ia001_revision() returns jsonb language sql as $$
  select jsonb_build_object('snapshot',snapshot,'method',methodology_version,'factor',factor_version)
  from public.personal_ai_declarations where id=(select id from ia001_fixture)
$$;
create temporary table ia001_old as select pg_temp.ia001_revision() as revision;
select ok(has_function_privilege('service_role','public.personal_ai_action_revision_lock_enabled()','EXECUTE'),'server capability available');
select ok(not has_function_privilege('authenticated','public.personal_ai_action_revision_lock_enabled()','EXECUTE'),'browser capability denied');
update public.personal_ai_declarations set snapshot=jsonb_set(snapshot,'{physicalTotals,operationalKgCo2e}','2')
  where id=(select id from ia001_fixture);
select throws_ok($$select * from pg_temp.ia001_create('ia001-owner','stale',(select revision from ia001_old))$$,
  'PT409',null,'changed scientific snapshot rejects attachment');
select is((select count(*)::int from public.actions where created_by_clerk_id='ia001-owner' and client_request_id='stale'),0,'no action after stale revision');
select is((select count(*)::int from public.personal_ai_action_links where declaration_id=(select id from ia001_fixture)),0,'no partial link');
select is((select scoped_snapshot from public.personal_ai_declarations where id=(select id from ia001_fixture)),false,'failed attachment does not freeze declaration');
select throws_ok($$select * from pg_temp.ia001_create('other-owner','foreign',pg_temp.ia001_revision())$$,
  '42501',null,'other owner cannot attach');
select throws_ok($$select * from pg_temp.ia001_create('ia001-owner','missing',null)$$,
  'PT409',null,'missing revision fails closed');
select throws_ok($$select * from pg_temp.ia001_create('ia001-owner','method',pg_temp.ia001_revision() || '{"method":"changed"}')$$,
  'PT409',null,'method revision mismatch rejects attachment');
select throws_ok($$select * from pg_temp.ia001_create('ia001-owner','factor',pg_temp.ia001_revision() || '{"factor":"changed"}')$$,
  'PT409',null,'factor revision mismatch rejects attachment');
select lives_ok($$select * from pg_temp.ia001_create('ia001-owner','valid',pg_temp.ia001_revision())$$,'current revision attaches');
select is((select count(*)::int from public.personal_ai_action_links where declaration_id=(select id from ia001_fixture)),1,'one link');
select is((select replayed from pg_temp.ia001_create('ia001-owner','valid',pg_temp.ia001_revision())),true,'retry returns original action');
select is((select count(*)::int from public.actions where created_by_clerk_id='ia001-owner' and client_request_id='valid'),1,'retry creates no duplicate');
select ok(not (select projection ? 'expected_revision' from public.personal_ai_action_links where declaration_id=(select id from ia001_fixture)),'private revision is not stored in projection');
select is((select projection->>'version' from public.personal_ai_action_links where declaration_id=(select id from ia001_fixture)),
  'personal-ai-action-reference-v2','new link is a private reference');
select ok(not (select projection ? 'goals' from public.personal_ai_action_links where declaration_id=(select id from ia001_fixture)),
  'reference cannot directly credit scientific goals');
select throws_ok($$insert into public.personal_ai_action_links(action_id,declaration_id,owner_clerk_id,projection)
  select action_id,declaration_id,owner_clerk_id,'{"version":"personal-ai-cleanwalk-link-v1"}'::jsonb
  from public.personal_ai_action_links where declaration_id=(select id from ia001_fixture)$$,
  '22023',null,'direct legacy credit cannot be inserted');
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"ia001-owner"}',true);
select is((select count(*)::int from public.personal_ai_declarations where owner_clerk_id='ia001-owner'),1,'authenticated owner can read the persisted declaration');
select set_config('request.jwt.claims','{"role":"authenticated","sub":"ia001-other"}',true);
select is((select count(*)::int from public.personal_ai_declarations where owner_clerk_id='ia001-owner'),0,'another authenticated session cannot read the declaration');
reset role;
select set_config('request.jwt.claims','{"role":"service_role","sub":"ia001-owner"}',true);
select throws_ok($$update public.personal_ai_declarations set snapshot='{}' where id=(select id from ia001_fixture)$$,
  '23514',null,'attached historical snapshot remains immutable');
update public.personal_ai_declarations set status='EXCLUDED' where id=(select id from ia001_fixture);
select throws_ok($$select * from pg_temp.ia001_create('ia001-owner','revoked',pg_temp.ia001_revision())$$,
  '42501',null,'excluded declaration cannot be attached');
select * from finish();
rollback;
