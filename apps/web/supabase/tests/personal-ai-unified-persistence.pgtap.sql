begin;
select plan(8);

create temporary table unified_fixture as
select '{
  "normalizationVersion":"personal-ai-declaration-v1","provider":"OPENAI","source":"MANUAL",
  "sourceVersion":null,"provenance":"USER_DECLARED","granularity":"AGGREGATE",
  "periodStartUtc":null,"periodEndUtc":null,"modelRaw":null,"modelCanonical":"openai/gpt-5.4",
  "operator":null,"execution":"CLOUD","inferenceRegion":"US","access":"API","requestCount":100000,
  "tokens":{"inputTotal":995000000,"inputUncached":15000000,"cacheRead":980000000,"cacheWrite":0,
    "outputVisible":null,"outputReasoning":null,"outputTotal":5000000,"reasoningRelation":"INCLUDED","logicalTotal":1000000000},
  "modality":{"images":null,"audioMinutes":null,"videoSeconds":null},
  "energy":{"kwh":null,"boundary":null,"evidence":null,"averageWatts":null,"durationSeconds":null,"idleWatts":null},
  "tokenPercentages":{"inputUncached":1.5,"cacheRead":98,"cacheWrite":0,"outputVisible":null,"outputReasoning":null},
  "derivedTokenFields":["inputUncached"],"hypotheticalTokenFields":["inputUncached","cacheRead","cacheWrite"],
  "apiPricing":{"operator":null,"region":"GLOBAL","mode":"STANDARD","timeBand":null,"basis":"CURRENT_LIST",
    "priceAsOf":null,"cacheKind":null,"thinkingMode":null,"cacheWrite1h":null,"cacheTtl":null,
    "cacheTokenHours":null,"uniformRequestInputTokens":null,"subscription":null,"paid":null},
  "physicalRefinement":{"version":"cache-aware-v1","batchSize":1,"kvPrecisionBits":16,
    "allowReferenceShape":true,"allowUniformContext":true,"assumedContextTokens":32000}
}'::jsonb as declaration, '{"scientificTrace":{"method":"CLEANMYMAP_CACHE_HYBRID"},"physicalTotals":{"facilityEnergyKwh":42},"methodologyTrace":{"version":"test-v1"}}'::jsonb as snapshot;
create temporary table saved_unified as
select id from public.save_personal_ai_declaration_for_owner(
  'unified-pgtap-owner', null, (select declaration from unified_fixture), null,
  (select snapshot from unified_fixture), 'test-v1', 'test-factors', null);
select is((select d.declaration from public.personal_ai_declarations d join saved_unified s using(id)),
  (select declaration from unified_fixture), 'save and read preserve counters and metadata');
select is((select d.snapshot from public.personal_ai_declarations d join saved_unified s using(id)),
  (select snapshot from unified_fixture), 'snapshot preserved');
select lives_ok($$select * from public.save_personal_ai_declaration_for_owner('unified-pgtap-owner',
  (select id from saved_unified), (select declaration from unified_fixture), null,
  (select snapshot from unified_fixture), 'test-v1', 'test-factors', null)$$, 'owner can reedit');
select throws_ok($$select * from public.save_personal_ai_declaration_for_owner('other-owner',
  (select id from saved_unified), (select declaration from unified_fixture), null,
  (select snapshot from unified_fixture), 'test-v1', 'test-factors', null)$$, '42501', null, 'other owner cannot edit');
select ok(not public.personal_ai_unified_metadata_valid((select declaration from unified_fixture) ||
  '{"tokenPercentages":{"cacheRead":101}}'), 'reject invalid percentage');
select ok(not public.personal_ai_unified_metadata_valid((select declaration from unified_fixture) ||
  '{"physicalRefinement":{"version":"invalid"}}'), 'reject invalid refinement');
select ok(not public.personal_ai_unified_metadata_valid((select declaration from unified_fixture) ||
  '{"apiPricing":{"unexpected":true}}'), 'reject unexpected pricing keys');
select ok(not has_function_privilege('authenticated',
  'public.save_personal_ai_declaration_for_owner(text,uuid,jsonb,jsonb,jsonb,text,text,text)', 'EXECUTE'),
  'owner explicit RPC remains private');
select * from finish();
rollback;
