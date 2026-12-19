begin;
select plan(8);
insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase)
values ('f419b880-704c-4a63-bb95-6f009330b093','collection-price-owner',current_date,'Test collection','approved','post_action_complete');

select ok(not has_table_privilege('authenticated','private.action_collection_prices','SELECT'), 'authenticated cannot read prices');
select ok(not has_function_privilege('authenticated','public.action_collection_private_price(uuid,text,boolean,jsonb)','EXECUTE'), 'authenticated cannot call trusted RPC');
select ok(has_function_privilege('service_role','public.action_collection_private_price(uuid,text,boolean,jsonb)','EXECUTE'), 'service role can call RPC');
select throws_ok($$select public.action_collection_private_price('f419b880-704c-4a63-bb95-6f009330b093','other-actor',false,null)$$,
  '42501', 'action_forbidden', 'foreign actor cannot read');
select is(public.action_collection_private_price('f419b880-704c-4a63-bb95-6f009330b093','collection-price-owner',false,null)->>'status',
  'unknown', 'missing price is unknown');
select is(public.action_collection_private_price('f419b880-704c-4a63-bb95-6f009330b093','collection-price-owner',true,
  '{"status":"free","amountCents":null}')->>'status', 'free', 'free is explicit');
select is(public.action_collection_private_price('f419b880-704c-4a63-bb95-6f009330b093','collection-price-owner',true,
  '{"status":"paid","amountCents":1250}')->>'amountCents', '1250', 'paid amount is retained');
select throws_ok($$select public.action_collection_private_price('f419b880-704c-4a63-bb95-6f009330b093','collection-price-owner',true,
  '{"status":"paid","amountCents":0}')$$, '22023', 'invalid_price', 'zero paid amount is rejected');
select * from finish();
rollback;
