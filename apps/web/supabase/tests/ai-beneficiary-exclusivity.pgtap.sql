begin;
select plan(13);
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
          (d_multi,'ai-excl-owner','ACTIVE',false,'v1','f1','2026-01-01T00:00:00.000Z'::timestamptz,'2026-02-01T00:00:00.000Z'::timestamptz,decl_json,snap),
          (d_pers,'ai-excl-owner','ACTIVE',true,'v1','f1','2026-01-01T00:00:00.000Z'::timestamptz,'2026-02-01T00:00:00.000Z'::timestamptz,decl_json,snap);

  insert into public.personal_ai_organization_links(declaration_id,organization_id,linked_by_clerk_id)
    values(d_double,oa,'ai-excl-owner'),
          (d_multi,oa,'ai-excl-owner'),
          (d_multi,ob,'ai-excl-owner');

  fp := public.read_environmental_goal_source('personal','ai-excl-owner','ai-excl-owner','declaration',d_pers,null)->>'fingerprint';
  g_prev := public.adopt_environmental_goal('personal','ai-excl-owner','ai-excl-owner',gen_random_uuid(),null,null,'Previous personal goal',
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

select is((select count(*)::integer from public.personal_ai_owner_resolution_audit where declaration_id=decl_double),1,
  'resolution audit records exactly one resolution event') from ai_excl_fixture;

select ok(exists(select 1 from public.environmental_goals where id=prev_goal and owner_kind='personal'),
  'previously adopted goal and its history remain preserved') from ai_excl_fixture;

select * from finish();
rollback;
