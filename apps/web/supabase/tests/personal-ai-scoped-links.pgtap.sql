begin;
select plan(16);
insert into public.partner_onboarding_requests(
  id,submitted_by_user_id,organization_name,organization_type,legal_identity,
  contact_name,contact_channel,contact_details,motivation,status,creator_state
) values ('00000000-0000-4000-8000-000000000311','ai-owner','AI scope fixture','entreprise',
  'ai-scope-legal','AI Owner','email','ai@example.test','Test fixture','accepted','accepted');
insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
values ('ai-scope-fixture','00000000-0000-4000-8000-000000000311','accepted',now(),'reviewer','{"name":"AI scope fixture"}');
select public.bootstrap_organization('ai-scope-fixture','ai-scope-ref','reviewer','00000000-0000-4000-8000-000000000312');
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
create function pg_temp.ai_save(p_actor text, p_request uuid, p_payload jsonb, p_personal boolean)
returns uuid language sql as $$
  select public.save_personal_ai_scoped(p_actor,p_request,p_payload,pg_temp.ai_declaration(),null,
    '{"physicalTotals":{},"methodologyTrace":{}}','method-v1','factor-v1',p_personal,
    array[(select id from public.organizations where partner_entry_id='ai-scope-fixture')])
$$;
select ok(not has_function_privilege('authenticated','public.save_personal_ai_scoped(text,uuid,jsonb,jsonb,jsonb,jsonb,text,text,boolean,uuid[])','EXECUTE'),'browser cannot write scoped reports');
select ok(not has_function_privilege('authenticated','public.read_personal_ai_scoped(text,uuid)','EXECUTE'),'browser cannot impersonate an organization reader');
select ok(not has_table_privilege('authenticated','public.personal_ai_action_links','SELECT'),'private action links are not publicly readable');
select throws_ok($$select pg_temp.ai_save('outsider','00000000-0000-4000-8000-000000000313','{}',false)$$,'42501',null,'outsider cannot link an organization');
select throws_ok($$select pg_temp.ai_save('ai-owner','00000000-0000-4000-8000-000000000313','{}',true)$$,'22023',null,'personal and organization ownership are exclusive');
select lives_ok($$select pg_temp.ai_save('ai-owner','00000000-0000-4000-8000-000000000313','{}',false)$$,'owner can save company-only report');
select is((select count(*)::int from public.personal_ai_link_requests where owner_clerk_id='ai-owner'),1,'one canonical request');
select is((select personal_visibility from public.personal_ai_declarations where owner_clerk_id='ai-owner'),false,'company-only report is absent from personal history');
select is(pg_temp.ai_save('ai-owner','00000000-0000-4000-8000-000000000313','{}',false),
  (select declaration_id from public.personal_ai_link_requests where owner_clerk_id='ai-owner'),'replay returns the original report');
select throws_ok($$select pg_temp.ai_save('ai-owner','00000000-0000-4000-8000-000000000313','{"changed":true}',false)$$,'23505',null,'conflicting replay is rejected');
select is((select count(*)::int from public.read_personal_ai_scoped('ai-owner',
  (select id from public.organizations where partner_entry_id='ai-scope-fixture'))),1,'authorized reader sees one shared snapshot');
select throws_ok($$select * from public.read_personal_ai_scoped('outsider',
  (select id from public.organizations where partner_entry_id='ai-scope-fixture'))$$,'42501',null,'outsider cannot read');
select throws_ok($$update public.personal_ai_declarations set factor_version='changed' where owner_clerk_id='ai-owner'$$,
  '23514',null,'shared scientific snapshot cannot be modified');
update public.organization_memberships set state='revoked' where clerk_user_id='ai-owner';
select throws_ok($$select * from public.read_personal_ai_scoped('ai-owner',
  (select id from public.organizations where partner_entry_id='ai-scope-fixture'))$$,'42501',null,'revocation immediately removes access');
select throws_ok($$select public.revoke_personal_ai_share('outsider',
  (select declaration_id from public.personal_ai_link_requests where owner_clerk_id='ai-owner'),
  (select id from public.organizations where partner_entry_id='ai-scope-fixture'))$$,'42501',null,'outsider cannot revoke a share');
select is(public.revoke_personal_ai_share('ai-owner',
  (select declaration_id from public.personal_ai_link_requests where owner_clerk_id='ai-owner'),
  (select id from public.organizations where partner_entry_id='ai-scope-fixture')),true,'owner can revoke after membership loss');
select * from finish();
rollback;
