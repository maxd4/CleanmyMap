begin;
select plan(4);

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

select * from finish();
rollback;
