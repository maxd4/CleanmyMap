begin;
set local search_path = pgtap, extensions, public;
select plan(8);
select set_config('request.jwt.claims','{"role":"service_role","sub":"collection-price-owner"}',true);
select set_config('request.jwt.claim.role','service_role',true);
insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,organizer_type,organizer_name,volunteers_count)
values ('f419b880-704c-4a63-bb95-6f009330b093','collection-price-owner',current_date+1,'Test collection','pending','pre_action','association','Principal',0);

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
