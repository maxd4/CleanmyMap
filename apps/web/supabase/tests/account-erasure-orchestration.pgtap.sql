begin;

select plan(29);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"account-erasure-test-setup"}', true);

insert into public.profiles (id, display_name, role_label, display_name_mode, metadata, leaderboard_public_opt_in)
values ('account-erasure-test-owner', 'Erasure Test Owner', 'benevole', 'full_name', '{}'::jsonb, false);

select is(
  (select created from public.request_account_erasure('account-erasure-test-owner', 'mobile')),
  true,
  'the first authenticated server request creates the durable frozen workflow'
);
select is(
  (select created from public.request_account_erasure('account-erasure-test-owner', 'mobile')),
  false,
  'a repeated request reuses the active workflow'
);
select is(
  (select count(*)::integer from public.account_erasure_requests where user_clerk_id = 'account-erasure-test-owner'),
  1,
  'one active workflow exists per account'
);
select is(
  (select created from public.request_account_erasure('account-erasure-test-other', 'mobile')),
  true,
  'a second synthetic account receives its own isolated workflow'
);
select throws_ok(
  $$select * from public.request_account_erasure('account-erasure-test-invalid-source', 'invalid')$$,
  '22023', null,
  'the request RPC rejects an unsupported source'
);
select throws_ok(
  $$select * from public.request_account_erasure('   ', 'mobile')$$,
  '22023', null,
  'the request RPC rejects a blank Clerk id'
);
select throws_ok(
  $$insert into public.profiles (id, display_name, role_label) values ('account-erasure-test-other', 'Late Recreated Profile', 'benevole')$$,
  '42501', null,
  'a frozen account cannot recreate a missing profile'
);
select ok(
  not has_table_privilege('authenticated', 'public.account_erasure_requests', 'SELECT')
    and not has_table_privilege('anon', 'public.account_erasure_requests', 'SELECT'),
  'browser roles have no direct read privilege'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"account-erasure-test-owner"}', true);
select throws_ok(
  $$select id from public.account_erasure_requests$$,
  '42501', null,
  'an authenticated account cannot read erasure requests'
);
select throws_ok(
  $$update public.account_erasure_requests set state = 'cancelled' where user_clerk_id = 'account-erasure-test-other'$$,
  '42501', null,
  'account A cannot cancel account B erasure request directly'
);
select throws_ok(
  $$update public.profiles set display_name = 'Late Session' where id = 'account-erasure-test-owner'$$,
  '42501', null,
  'a frozen owner cannot write its profile through an old session'
);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"account-erasure-test-service"}', true);
set local role postgres;
select throws_ok(
  $$update public.account_erasure_requests set request_source = 'web' where user_clerk_id = 'account-erasure-test-owner'$$,
  '23514', null,
  'the original request source is immutable'
);
select throws_ok(
  $$update public.account_erasure_requests set user_clerk_id = 'account-erasure-test-renamed' where user_clerk_id = 'account-erasure-test-owner'$$,
  '23514', null,
  'the original Clerk identity is immutable'
);
set local role service_role;
select throws_ok(
  $$update public.account_erasure_requests set state = 'requested' where user_clerk_id = 'account-erasure-test-owner'$$,
  'PT409', null,
  'a transition to the same state is rejected as a conflict'
);
select throws_ok(
  $$update public.profiles set display_name = 'Late Service Sync' where id = 'account-erasure-test-owner'$$,
  '42501', null,
  'a privileged profile synchronizer cannot write a frozen profile'
);
select throws_ok(
  $$delete from public.profiles where id = 'account-erasure-test-owner'$$,
  '42501', null,
  'a frozen profile cannot be deleted'
);
select throws_ok(
  $$update public.account_erasure_requests set state = 'closed' where user_clerk_id = 'account-erasure-test-owner'$$,
  'PT409', null,
  'terminal closure cannot skip inventory and verification'
);
select lives_ok(
  $$update public.account_erasure_requests set state = 'frozen' where user_clerk_id = 'account-erasure-test-owner' and state = 'requested'$$,
  'the requested state can advance to frozen'
);
select lives_ok(
  $$update public.account_erasure_requests set state = 'cancelled' where user_clerk_id = 'account-erasure-test-owner' and state = 'frozen'$$,
  'an authorized pre-processing cancellation is a valid transition'
);
select ok(
  (select cancelled_at is not null from public.account_erasure_requests where user_clerk_id = 'account-erasure-test-owner'),
  'cancellation records its terminal timestamp'
);
select is(
  (select created from public.request_account_erasure('account-erasure-test-terminal', 'web')),
  true,
  'a synthetic terminal-transition account receives a durable workflow'
);
select lives_ok(
  $$update public.account_erasure_requests set state = 'frozen' where user_clerk_id = 'account-erasure-test-terminal' and state = 'requested'$$,
  'the terminal workflow advances from requested to frozen'
);
select lives_ok(
  $$update public.account_erasure_requests set state = 'inventoried' where user_clerk_id = 'account-erasure-test-terminal' and state = 'frozen'$$,
  'the terminal workflow advances from frozen to inventoried'
);
select lives_ok(
  $$update public.account_erasure_requests set state = 'processing' where user_clerk_id = 'account-erasure-test-terminal' and state = 'inventoried'$$,
  'the terminal workflow advances from inventoried to processing'
);
select lives_ok(
  $$update public.account_erasure_requests set state = 'verifying' where user_clerk_id = 'account-erasure-test-terminal' and state = 'processing'$$,
  'the terminal workflow advances from processing to verifying'
);
select lives_ok(
  $$update public.account_erasure_requests set state = 'closed' where user_clerk_id = 'account-erasure-test-terminal' and state = 'verifying'$$,
  'the terminal workflow closes after verification'
);
select ok(
  (select closed_at is not null from public.account_erasure_requests where user_clerk_id = 'account-erasure-test-terminal'),
  'closure records its terminal timestamp'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"account-erasure-test-owner"}', true);
select lives_ok(
  $$update public.profiles set display_name = 'Unfrozen Test Owner' where id = 'account-erasure-test-owner'$$,
  'a cancelled request no longer freezes ordinary profile writes'
);

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$select * from public.request_account_erasure('account-erasure-test-other', 'mobile')$$,
  '42501', null,
  'anonymous callers cannot open server erasure workflows'
);

select * from finish();
rollback;
