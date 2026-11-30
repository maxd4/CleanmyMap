begin;
select plan(8);
select ok(not has_function_privilege('authenticated','public.enqueue_gamification_daily_celebration(text,uuid)','EXECUTE'),'authenticated cannot enqueue');
select ok(not has_function_privilege('anon','public.enqueue_gamification_daily_celebration(text,uuid)','EXECUTE'),'anon cannot enqueue');
select ok(has_function_privilege('service_role','public.enqueue_gamification_daily_celebration(text,uuid)','EXECUTE'),'service role may enqueue');
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role","sub":"system"}',true);
select set_config('request.jwt.claim.role','service_role',true);
insert into public.app_notifications(id,user_id,type,title,content,payload) values
('70000000-0000-4000-8000-000000000201','economy-test-owner','gamification_reconciliation','Receipt','Test',
'{"kind":"gamification_reconciliation_receipt","reconciliationId":"economy-test-1","receipt":{"userId":"economy-test-owner","hasUserVisibleChanges":true,"reasonCategory":"other","xp":{"delta":0.5}}}'::jsonb),
('70000000-0000-4000-8000-000000000202','economy-test-owner','gamification_reconciliation','Receipt','Test',
'{"kind":"gamification_reconciliation_receipt","reconciliationId":"economy-test-2","receipt":{"userId":"economy-test-owner","hasUserVisibleChanges":true,"reasonCategory":"other","xp":{"delta":1}}}'::jsonb),
('70000000-0000-4000-8000-000000000203','economy-test-owner','gamification_reconciliation','Receipt','Test',
'{"kind":"gamification_reconciliation_receipt","reconciliationId":"economy-test-3","receipt":{"userId":"economy-test-owner","hasUserVisibleChanges":true,"reasonCategory":"rules_update","xp":{"delta":1}}}'::jsonb);
select is(public.enqueue_gamification_daily_celebration('economy-test-other','70000000-0000-4000-8000-000000000201'),false,'foreign receipt cannot create a celebration');
select is(public.enqueue_gamification_daily_celebration('economy-test-owner','70000000-0000-4000-8000-000000000203'),false,'rules update is not a celebration');
select is(public.enqueue_gamification_daily_celebration('economy-test-owner','70000000-0000-4000-8000-000000000201'),true,'first legitimate receipt creates one celebration');
select is(public.enqueue_gamification_daily_celebration('economy-test-owner','70000000-0000-4000-8000-000000000202'),false,'second receipt same day does not duplicate');
select is((select count(*)::integer from public.app_notifications where user_id='economy-test-owner' and payload->>'kind'='gamification_daily_celebration'),1,'one proactive row');
select * from finish();
rollback;
