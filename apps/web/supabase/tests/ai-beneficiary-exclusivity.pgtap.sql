begin;
select plan(48);
select set_config('request.jwt.claims','{"role":"service_role","sub":"ai-excl-owner"}',true);
select set_config('request.jwt.claim.role','service_role',true);

create temp table ai_excl_fixture(
  org_a uuid,
  org_b uuid,
  decl_double uuid,
  decl_multi uuid,
  decl_exclusive_personal uuid,
  prev_goal uuid
);

do $$
declare
  oa uuid := gen_random_uuid();
  ob uuid := gen_random_uuid();
  d_double uuid := gen_random_uuid();
  d_multi uuid := gen_random_uuid();
  d_pers uuid := gen_random_uuid();
  g_prev uuid;
  fp text;
  snap jsonb := '{"physicalTotals":{"operationalKgCo2e":100},"methodologyTrace":{}}'::jsonb;
  decl_json jsonb := jsonb_build_object(
    'normalizationVersion', 'personal-ai-declaration-v1',
    'provider', 'MANUAL',
    'source', 'MANUAL',
    'sourceVersion', null,
    'provenance', 'USER_DECLARED',
    'granularity', 'UNKNOWN',
    'periodStartUtc', '2026-01-01T00:00:00.000Z',
    'periodEndUtc', '2026-02-01T00:00:00.000Z',
    'modelRaw', null,
    'modelCanonical', null,
    'operator', null,
    'execution', 'CLOUD',
    'inferenceRegion', null,
    'access', 'API',
    'requestCount', null,
    'tokens', jsonb_build_object(
      'inputTotal', null, 'inputUncached', null, 'cacheRead', null, 'cacheWrite', null,
      'outputVisible', null, 'outputReasoning', null, 'outputTotal', null,
      'reasoningRelation', 'UNKNOWN', 'logicalTotal', null
    ),
    'modality', jsonb_build_object('images', null, 'audioMinutes', null, 'videoSeconds', null),
    'energy', jsonb_build_object(
      'kwh', null, 'boundary', null, 'evidence', null,
      'averageWatts', null, 'durationSeconds', null, 'idleWatts', null
    )
  );
begin
  insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
    values('00000000-0000-4000-8000-000000000981','ai-excl-owner','Org A','entreprise','ai-excl-a','Contact','email','a@example.test','Test','accepted','accepted'),
          ('00000000-0000-4000-8000-000000000982','ai-excl-owner','Org B','association','ai-excl-b','Contact','email','b@example.test','Test','accepted','accepted');
  insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
    values('ai-excl-entry-a','00000000-0000-4000-8000-000000000981','accepted',now(),'reviewer','{"name":"Org A","organizerDirectoryId":"ai-excl-ref-a"}'),
          ('ai-excl-entry-b','00000000-0000-4000-8000-000000000982','accepted',now(),'reviewer','{"name":"Org B","organizerDirectoryId":"ai-excl-ref-b"}');
  insert into public.organizations(id,partner_entry_id,organizer_ref,verified_by_clerk_id)
    values(oa,'ai-excl-entry-a','ai-excl-ref-a','reviewer'),(ob,'ai-excl-entry-b','ai-excl-ref-b','reviewer');
  insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
    values(oa,'ai-excl-owner','owner','active'),(ob,'ai-excl-owner','member','revoked');

  insert into public.personal_ai_declarations(id,owner_clerk_id,status,personal_visibility,methodology_version,factor_version,period_start_utc,period_end_utc,declaration,snapshot)
    values(d_double,'ai-excl-owner','ACTIVE',true,'v1','f1','2026-01-01T00:00:00.000Z'::timestamptz,'2026-02-01T00:00:00.000Z'::timestamptz,decl_json,snap),
          (d_multi,'ai-excl-owner','ACTIVE',false,'v1','f1','2026-02-01T00:00:00.000Z'::timestamptz,'2026-03-01T00:00:00.000Z'::timestamptz,decl_json || '{"periodStartUtc":"2026-02-01T00:00:00.000Z","periodEndUtc":"2026-03-01T00:00:00.000Z"}'::jsonb,snap),
          (d_pers,'ai-excl-owner','ACTIVE',true,'v1','f1','2026-03-01T00:00:00.000Z'::timestamptz,'2026-04-01T00:00:00.000Z'::timestamptz,decl_json || '{"periodStartUtc":"2026-03-01T00:00:00.000Z","periodEndUtc":"2026-04-01T00:00:00.000Z"}'::jsonb,snap);

  insert into public.personal_ai_organization_links(declaration_id,organization_id,linked_by_clerk_id)
    values(d_double,oa,'ai-excl-owner'),
          (d_multi,oa,'ai-excl-owner'),
          (d_multi,ob,'ai-excl-owner');

  fp := public.read_environmental_goal_source('personal','ai-excl-owner','ai-excl-owner','declaration',d_pers,null)->>'fingerprint';
  g_prev := public.adopt_environmental_goal('personal','ai-excl-owner','ai-excl-owner','00000000-0000-4000-8000-000000000983',null,null,'Previous personal goal',
    '{"wasteKg":10000000,"butts":10,"personHours":null,"carbonKg":100}',
    '{"collection":"fixture"}',jsonb_build_object('kind','declaration','id',d_pers,'version',null,'fingerprint',fp),'Initial adoption');

  insert into ai_excl_fixture values(oa,ob,d_double,d_multi,d_pers,g_prev);
end $$;

select throws_ok(format('select public.read_environmental_goal_source(%L,%L,%L,%L,%L,null)','organization',org_a,'ai-excl-owner','declaration',decl_double),
  '42501','source_forbidden','double-beneficiary declaration (personal_visibility=true + 1 org link) cannot feed org goal') from ai_excl_fixture;

select throws_ok(format('select public.read_environmental_goal_source(%L,%L,%L,%L,%L,null)','personal','ai-excl-owner','ai-excl-owner','declaration',decl_double),
  '42501','source_forbidden','double-beneficiary declaration cannot feed personal goal') from ai_excl_fixture;

select throws_ok(format('select public.adopt_environmental_goal(%L,%L,%L,%L,null,null,%L,%L,%L,%L,%L)',
  'organization',org_a,'ai-excl-owner',gen_random_uuid(),'Blocked','{"wasteKg":1000,"butts":1}','{"collection":"fixture"}',
  jsonb_build_object('kind','declaration','id',decl_double,'version',null,'fingerprint','deadbeef')::text,'Should fail'),
  '42501','source_forbidden','adopt_environmental_goal rejects ambiguous declaration before goal creation') from ai_excl_fixture;

select throws_ok(format('select public.read_environmental_goal_source(%L,%L,%L,%L,%L,null)','organization',org_a,'ai-excl-owner','declaration',decl_multi),
  '42501','source_forbidden','multi-org declaration cannot feed org goal before resolution') from ai_excl_fixture;

select throws_ok(format('select public.resolve_legacy_personal_ai_owner(%L,%L,%L,%L)','ai-excl-owner',decl_multi,org_b,'Revoked org'),
  '42501','organization_forbidden','cannot resolve legacy declaration to an organization with revoked membership') from ai_excl_fixture;

select throws_ok(format('select public.resolve_legacy_personal_ai_owner(%L,%L,null,%L)','ai-excl-owner',decl_exclusive_personal,'Already personal'),
  'PT409','already_resolved','cannot re-resolve an already exclusive personal declaration') from ai_excl_fixture;

select lives_ok(format('select public.resolve_legacy_personal_ai_owner(%L,%L,%L,%L)','ai-excl-owner',decl_double,org_a,'Explicit org choice'),
  'ambiguous double-beneficiary declaration resolves to active org') from ai_excl_fixture;

select throws_ok(format('select public.resolve_legacy_personal_ai_owner(%L,%L,null,%L)','ai-excl-owner',decl_double,'Second switch'),
  'PT409','already_resolved','repeated resolution on resolved declaration is rejected') from ai_excl_fixture;

select throws_ok(format('select public.read_environmental_goal_source(%L,%L,%L,%L,%L,null)','personal','ai-excl-owner','ai-excl-owner','declaration',decl_double),
  '42501','source_forbidden','resolved-to-org declaration remains forbidden for personal goals') from ai_excl_fixture;

select ok((public.read_environmental_goal_source('organization',org_a::text,'ai-excl-owner','declaration',decl_double,null)->>'fingerprint') is not null,
  'resolved-to-org declaration can feed organization goal') from ai_excl_fixture;

select lives_ok(format('select public.adopt_environmental_goal(%L,%L,%L,%L,null,null,%L,%L,%L,%L,%L)',
  'organization',org_a,'ai-excl-owner',gen_random_uuid(),'Org goal after resolution',
  '{"wasteKg":10000000,"butts":10,"personHours":null,"carbonKg":100}','{"collection":"fixture"}',
  jsonb_build_object('kind','declaration','id',decl_double,'version',null,
    'fingerprint',public.read_environmental_goal_source('organization',org_a::text,'ai-excl-owner','declaration',decl_double,null)->>'fingerprint')::text,
  'Valid adoption after resolution'),'adopt_environmental_goal succeeds once exclusively resolved') from ai_excl_fixture;
select throws_ok(format('select public.set_environmental_goal_publication(%L,%L,1)','ai-excl-owner',
  (select id from public.environmental_goals where organization_id=org_a and owner_kind='organization' limit 1)),
  '42501','individual_source_private','an individual historical goal cannot be published') from ai_excl_fixture;
select ok(not exists(select 1 from jsonb_array_elements(public.sync_environmental_goal_balance(
  'organization',org_a::text,'ai-excl-owner','[]'::jsonb,null)->'goals') g
  where g->>'title'='Org goal after resolution'),
  'organization balance hides historical individual goals') from ai_excl_fixture;

select is((select count(*)::integer from public.personal_ai_owner_resolution_audit where declaration_id=decl_double),1,
  'resolution audit records exactly one resolution event') from ai_excl_fixture;

select ok(exists(select 1 from public.environmental_goals where id=prev_goal and owner_kind='personal'),
  'previously adopted goal and its history remain preserved') from ai_excl_fixture;

select ok(not has_function_privilege('service_role','private.environmental_goal_source(text,text,text,text,uuid,integer)','EXECUTE'),
  'source helper is internal even for service role');
select ok(not has_function_privilege('service_role','private.personal_ai_declaration_exclusively_owned_by(public.personal_ai_declarations,text,text,text)','EXECUTE'),
  'ownership helper is internal even for service role');
select lives_ok(format('select public.resolve_legacy_personal_ai_owner(%L,%L,%L,%L)','ai-excl-owner',decl_multi,org_a,'Choose active organization'),
  'multi-organization declaration can be assigned to an active membership') from ai_excl_fixture;
select throws_ok(format('select public.resolve_legacy_personal_ai_owner(%L,%L,%L,%L)','ai-excl-owner',decl_multi,org_b,'Concurrent choice'),
  'PT409','already_resolved','a later competing resolution cannot overwrite the first') from ai_excl_fixture;
select is((select count(*)::integer from public.personal_ai_organization_links where declaration_id=decl_multi),1,
  'only one organization retains the reassigned declaration') from ai_excl_fixture;
select throws_ok(format('select public.read_environmental_goal_source(%L,%L,%L,%L,%L,null)','organization',org_b,'ai-excl-owner','declaration',decl_multi),
  '42501','goal_forbidden','revoked membership cannot read a reassigned source') from ai_excl_fixture;
select is((select count(*)::integer from public.personal_ai_owner_resolution_audit where declaration_id=decl_multi),1,
  'rejected competing resolution does not append another audit event') from ai_excl_fixture;
select ok(exists(select 1 from public.environmental_goal_versions where goal_id=prev_goal),
  'previous adoption retains its version history') from ai_excl_fixture;

create function pg_temp.replay_personal_goal(p_request uuid, p_reason text) returns uuid language sql as $$
  select public.adopt_environmental_goal('personal','ai-excl-owner','ai-excl-owner',p_request,null,null,'Previous personal goal',
    '{"wasteKg":10000000,"butts":10,"personHours":null,"carbonKg":100}', '{"collection":"fixture"}',
    jsonb_build_object('kind','declaration','id',decl_exclusive_personal,'version',null,'fingerprint',
      public.read_environmental_goal_source('personal','ai-excl-owner','ai-excl-owner','declaration',decl_exclusive_personal,null)->>'fingerprint'),
    p_reason) from ai_excl_fixture
$$;
select is(pg_temp.replay_personal_goal('00000000-0000-4000-8000-000000000983','Initial adoption'),prev_goal,
  'identical adoption replay returns the original goal') from ai_excl_fixture;
select throws_ok($$select pg_temp.replay_personal_goal('00000000-0000-4000-8000-000000000983','Changed reason')$$,
  '23505','request_reused','changed replay is rejected');
select throws_ok($$select pg_temp.replay_personal_goal(gen_random_uuid(),'Initial adoption')$$,
  '23505','plan_already_adopted','a second goal cannot consolidate the same source');
select is((select count(*)::integer from public.environmental_goal_versions where goal_id=prev_goal),1,
  'replay preserves the single original version') from ai_excl_fixture;

select lives_ok(format('select public.adopt_environmental_goal(%L,%L,%L,%L,%L,1,%L,%L,%L,%L,%L)',
  'personal','ai-excl-owner','ai-excl-owner',gen_random_uuid(),prev_goal,'Revised footprint',
  '{"contract":"ai-environmental-goal-v2","scope":"operational","carbonKg":100,"waterLiters":null}',
  '{"collection":"fixture"}',jsonb_build_object('kind','declaration','id',decl_exclusive_personal,'version',null,
    'fingerprint',public.read_environmental_goal_source('personal','ai-excl-owner','ai-excl-owner','declaration',decl_exclusive_personal,null)->>'fingerprint')::text,
  'Selected footprint'), 'revise from the stored footprint') from ai_excl_fixture;
select ok((select targets ? 'carbonKg' and not targets ? 'wasteKg' and not targets ? 'butts'
  from public.environmental_goal_versions where goal_id=prev_goal and version=2),
  'collection quantities are not effective targets') from ai_excl_fixture;
select throws_ok(format('select public.adopt_environmental_goal(%L,%L,%L,%L,%L,2,%L,%L,%L,%L,%L)',
  'personal','ai-excl-owner','ai-excl-owner',gen_random_uuid(),prev_goal,'Invalid',
  '{"contract":"ai-environmental-goal-v2","scope":"operational","carbonKg":101,"waterLiters":null}',
  '{}',jsonb_build_object('kind','declaration','id',decl_exclusive_personal,'version',null,
    'fingerprint',public.read_environmental_goal_source('personal','ai-excl-owner','ai-excl-owner','declaration',decl_exclusive_personal,null)->>'fingerprint')::text,'Invalid'),
  '22023','target_source_mismatch','cannot change the historical carbon target') from ai_excl_fixture;
insert into public.personal_ai_scientific_revisions(id,owner_clerk_id,declaration_id,idempotency_key,
  previous_methodology_version,previous_factor_version,methodology_version,factor_version,previous_snapshot,revised_snapshot)
  select '00000000-0000-4000-8000-000000000984','ai-excl-owner',d.id,gen_random_uuid(),'v1','f1','v2','f2',
    d.snapshot,'{"physicalTotals":{"operationalKgCo2e":80},"methodologyTrace":{}}'
  from public.personal_ai_declarations d,ai_excl_fixture f where d.id=f.decl_exclusive_personal;
select is((public.read_environmental_goal_revision('personal','ai-excl-owner','ai-excl-owner','declaration',
  decl_exclusive_personal,null,'00000000-0000-4000-8000-000000000984')#>>'{data,snapshot,physicalTotals,operationalKgCo2e}')::numeric,
  80::numeric,'scientific revision provides its own snapshot') from ai_excl_fixture;
select throws_ok(format('select public.read_environmental_goal_revision(%L,%L,%L,%L,%L,null,%L)',
  'personal','ai-excl-owner','ai-excl-owner','declaration',decl_exclusive_personal,'00000000-0000-4000-8000-000000000985'),
  '42501','source_forbidden','unknown scientific revision is denied') from ai_excl_fixture;
select lives_ok(format('select public.adopt_environmental_goal(%L,%L,%L,%L,%L,2,%L,%L,%L,%L,%L)',
  'personal','ai-excl-owner','ai-excl-owner',gen_random_uuid(),prev_goal,'Scientific revision',
  '{"contract":"ai-environmental-goal-v2","scope":"operational","carbonKg":80,"waterLiters":null}',
  '{}',jsonb_build_object('kind','declaration','id',decl_exclusive_personal,'version',null,
    'revisionId','00000000-0000-4000-8000-000000000984','fingerprint',
    public.read_environmental_goal_revision('personal','ai-excl-owner','ai-excl-owner','declaration',decl_exclusive_personal,
      null,'00000000-0000-4000-8000-000000000984')->>'fingerprint')::text,'New scientific version'),
  'a goal can adopt an owned scientific revision') from ai_excl_fixture;
select is((select (snapshot#>>'{physicalTotals,operationalKgCo2e}')::numeric from public.personal_ai_declarations
  where id=decl_exclusive_personal),100::numeric,'original scientific footprint remains unchanged') from ai_excl_fixture;
select ok(not has_function_privilege('authenticated','public.reassign_personal_ai_beneficiary(text,uuid,uuid,uuid,text)','EXECUTE'),
  'browser cannot reassign directly');
select throws_ok(format('select public.reassign_personal_ai_beneficiary(%L,%L,null,%L,%L)',
  'other-author',decl_exclusive_personal,org_a,'Unauthorized'),'42501',null,'another author cannot reassign') from ai_excl_fixture;
select lives_ok(format('select public.reassign_personal_ai_beneficiary(%L,%L,null,%L,%L)',
  'ai-excl-owner',decl_exclusive_personal,org_a,'Confirmed destination'),'owner reassigns without copying') from ai_excl_fixture;
select ok((select not effective and public_version is null from public.environmental_goals where id=prev_goal),
  'old goal retires after reassignment') from ai_excl_fixture;
select is((select count(*)::integer from public.environmental_goal_versions where goal_id=prev_goal),3,
  'historical goal versions remain') from ai_excl_fixture;
select is((public.read_organization_ai_footprint(org_a,'ai-excl-owner')->>'carbonKg')::numeric,null::numeric,
  'no individual footprint is exposed without a checked aggregate release') from ai_excl_fixture;

-- A separate organization exercises aggregate releases and subtraction privacy.
insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
  select org_b,'ai-excl-manager','owner','active' from ai_excl_fixture;
insert into public.personal_ai_declarations(id,owner_clerk_id,status,personal_visibility,methodology_version,
  factor_version,period_start_utc,period_end_utc,declaration,snapshot)
  select x.id::uuid,x.owner,'ACTIVE',false,'v1','f1',d.period_start_utc,d.period_end_utc,d.declaration,
    '{"physicalTotals":{"operationalKgCo2e":5,"totalWaterLiters":2},"methodologyTrace":{}}'::jsonb
  from ai_excl_fixture f join public.personal_ai_declarations d on d.id=f.decl_exclusive_personal
  cross join (values ('00000000-0000-4000-8000-000000000986','ai-excl-a'),
    ('00000000-0000-4000-8000-000000000987','ai-excl-b'),
    ('00000000-0000-4000-8000-000000000988','ai-excl-c'),
    ('00000000-0000-4000-8000-000000000989','ai-excl-d')) x(id,owner);
insert into public.personal_ai_organization_links(declaration_id,organization_id,linked_by_clerk_id)
  select d.id,f.org_b,d.owner_clerk_id from ai_excl_fixture f cross join public.personal_ai_declarations d
  where d.id in ('00000000-0000-4000-8000-000000000986','00000000-0000-4000-8000-000000000987',
    '00000000-0000-4000-8000-000000000988','00000000-0000-4000-8000-000000000989');
create temp table ai_release_fixture as
  select public.write_organization_environmental_report(org_b,'ai-excl-manager',null,'Aggregate proof',
    'authorized_declarations',true,null) report_id from ai_excl_fixture;
select is((public.read_organization_ai_footprint(org_b,'ai-excl-manager')->>'carbonKg')::numeric,20::numeric,
  'distinct authors release the combined carbon footprint') from ai_excl_fixture;
select is((public.read_organization_ai_footprint(org_b,'ai-excl-manager')->>'waterLiters')::numeric,8::numeric,
  'complete water measurements are aggregated separately') from ai_excl_fixture;
select ok(not (public.read_organization_ai_footprint(org_b,'ai-excl-manager') ?| array['snapshot','owner','declarationId']),
  'the aggregate contains no individual snapshot or owner identifier') from ai_excl_fixture;
select throws_ok(format('select public.read_organization_ai_footprint(%L,%L)',org_b,'outsider'),
  '42501','organization_forbidden','an outsider cannot read the aggregate') from ai_excl_fixture;
update public.personal_ai_declarations set status='EXCLUDED'
  where id='00000000-0000-4000-8000-000000000986';
select is((public.read_organization_ai_footprint(org_b,'ai-excl-manager')->>'carbonKg')::numeric,null::numeric,
  'a changed individual source cannot be inferred by a live aggregate') from ai_excl_fixture;
select throws_ok(format('select public.write_organization_environmental_report(%L,%L,%L,%L,%L,true,1)',
  org_b,'ai-excl-manager',report_id,'Aggregate proof','authorized_declarations'),
  '23514','insufficient_release_cohort','a one-author change cannot be released by subtraction')
  from ai_excl_fixture cross join ai_release_fixture;
select is((select (v.aggregate->>'carbonKg')::numeric from public.organization_environmental_report_versions v
  where v.report_id=f.report_id and v.version=1),20::numeric,'the historical release remains unchanged') from ai_release_fixture f;
select ok((select status='EXCLUDED' and snapshot#>>'{physicalTotals,operationalKgCo2e}'='5' from public.personal_ai_declarations
  where id='00000000-0000-4000-8000-000000000986'),'exclusion preserves the historical source snapshot');

select * from finish();
rollback;
