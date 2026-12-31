begin;
select plan(9);

select ok(
  not has_column_privilege('anon', 'public.profiles', 'leaderboard_public_opt_in', 'INSERT'),
  'anon cannot insert leaderboard consent directly'
);
select ok(
  not has_column_privilege('authenticated', 'public.profiles', 'leaderboard_public_opt_in', 'INSERT'),
  'authenticated cannot insert leaderboard consent directly'
);

select ok(
  not has_column_privilege('anon', 'public.profiles', 'leaderboard_public_opt_in', 'UPDATE'),
  'anon cannot write leaderboard consent directly'
);
select ok(
  not has_column_privilege('authenticated', 'public.profiles', 'leaderboard_public_opt_in', 'UPDATE'),
  'authenticated cannot write leaderboard consent directly'
);
select ok(
  has_column_privilege('service_role', 'public.profiles', 'leaderboard_public_opt_in', 'UPDATE'),
  'server role can persist consent after canonical eligibility checks'
);
select ok(
  not has_column_privilege('authenticated', 'public.profiles', 'role_label', 'UPDATE'),
  'profile projection writes do not grant role mutation'
);

set local role authenticated;
select throws_ok(
  $$update public.profiles set leaderboard_public_opt_in = true where false$$,
  '42501',
  'authenticated direct consent update is rejected'
);
reset role;

set local role anon;
select throws_ok(
  $$update public.profiles set leaderboard_public_opt_in = true where false$$,
  '42501',
  'anon direct consent update is rejected'
);
reset role;

select is(
  (select count(*)::integer from public.profiles where leaderboard_public_opt_in is true),
  0,
  'migration replay leaves no public leaderboard consent enabled'
);

select * from finish();
rollback;
