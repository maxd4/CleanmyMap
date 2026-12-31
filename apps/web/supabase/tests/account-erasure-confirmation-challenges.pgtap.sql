begin;
select plan(11);

select has_table('public', 'account_erasure_confirmation_challenges', 'confirmation challenges have a dedicated table');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.account_erasure_confirmation_challenges'::regclass),
  'confirmation challenge table enforces row-level security'
);
select ok(has_table_privilege('service_role', 'public.account_erasure_confirmation_challenges', 'SELECT') is false,
  'service role cannot read challenge rows directly');
select ok(not has_table_privilege('anon', 'public.account_erasure_confirmation_challenges', 'SELECT')
  and not has_table_privilege('anon', 'public.account_erasure_confirmation_challenges', 'INSERT')
  and not has_table_privilege('anon', 'public.account_erasure_confirmation_challenges', 'UPDATE')
  and not has_table_privilege('anon', 'public.account_erasure_confirmation_challenges', 'DELETE'),
  'anonymous role has no direct challenge table access');
select ok(not has_table_privilege('authenticated', 'public.account_erasure_confirmation_challenges', 'SELECT')
  and not has_table_privilege('authenticated', 'public.account_erasure_confirmation_challenges', 'INSERT')
  and not has_table_privilege('authenticated', 'public.account_erasure_confirmation_challenges', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.account_erasure_confirmation_challenges', 'DELETE'),
  'authenticated role has no direct challenge table access');
select ok(has_function_privilege('service_role', 'public.prepare_account_erasure_confirmation(text,text,text,text)', 'EXECUTE'),
  'service role can prepare confirmation challenges');
select ok(has_function_privilege('service_role', 'public.confirm_account_erasure_confirmation(text,text,text,text,text)', 'EXECUTE'),
  'service role can confirm account-erasure requests');
select ok(has_function_privilege('service_role', 'public.cancel_account_erasure_confirmation(text,text,text,text)', 'EXECUTE'),
  'service role can cancel account-erasure requests');
select ok(not has_function_privilege('anon', 'public.prepare_account_erasure_confirmation(text,text,text,text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.prepare_account_erasure_confirmation(text,text,text,text)', 'EXECUTE'),
  'browser roles cannot prepare confirmation challenges');
select ok(not has_function_privilege('anon', 'public.confirm_account_erasure_confirmation(text,text,text,text,text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.confirm_account_erasure_confirmation(text,text,text,text,text)', 'EXECUTE'),
  'browser roles cannot confirm erasure requests');
select ok(not has_function_privilege('anon', 'public.cancel_account_erasure_confirmation(text,text,text,text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.cancel_account_erasure_confirmation(text,text,text,text)', 'EXECUTE'),
  'browser roles cannot cancel erasure requests');

select * from finish();
rollback;
