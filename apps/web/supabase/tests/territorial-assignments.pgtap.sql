begin;

select plan(26);

select has_table('public', 'territorial_assignments', 'territorial mandate relation exists');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.territorial_assignments'::regclass),
  'territorial mandate relation has RLS enabled'
);
select ok(not has_table_privilege('anon', 'public.territorial_assignments', 'SELECT'), 'anonymous users cannot read mandates');
select ok(not has_table_privilege('authenticated', 'public.territorial_assignments', 'SELECT'), 'authenticated users cannot read mandates directly');
select ok(not has_table_privilege('authenticated', 'public.territorial_assignments', 'INSERT'), 'authenticated users cannot create mandates directly');
select ok(not has_table_privilege('authenticated', 'public.territorial_assignments', 'UPDATE'), 'authenticated users cannot revoke mandates directly');
select ok(not has_table_privilege('authenticated', 'public.territorial_assignments', 'DELETE'), 'authenticated users cannot delete mandate history');
select ok(has_table_privilege('service_role', 'public.territorial_assignments', 'SELECT'), 'authorized server can resolve assignments');
select ok(has_column_privilege('service_role', 'public.territorial_assignments', 'clerk_user_id', 'INSERT'), 'authorized server can record assignments');
select ok(has_column_privilege('service_role', 'public.territorial_assignments', 'revoked_at', 'UPDATE'), 'authorized server can record revocations');
select ok(not has_table_privilege('service_role', 'public.territorial_assignments', 'DELETE'), 'mandate history cannot be deleted');
select has_column('public', 'territorial_assignments', 'clerk_user_id', 'mandates bind to Clerk account identifiers');
select has_column('public', 'territorial_assignments', 'territory_type', 'territory type is persisted');
select has_column('public', 'territorial_assignments', 'territory_code', 'normalized territory code is persisted');
select has_column('public', 'territorial_assignments', 'assigned_by_clerk_id', 'assignment actor is audited');
select has_column('public', 'territorial_assignments', 'valid_from', 'mandate start time is persisted');
select has_column('public', 'territorial_assignments', 'valid_until', 'mandate expiry is persisted');
select has_column('public', 'territorial_assignments', 'revoked_at', 'mandate revocation time is persisted');
select has_column('public', 'territorial_assignments', 'revoked_by_clerk_id', 'revocation actor is audited');
select has_index('public', 'territorial_assignments', 'territorial_assignments_one_unrevoked_mandate', 'unrevoked mandates are unique per account and territory');

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"territorial-assignment-test"}', true);

select lives_ok(
  $$insert into public.territorial_assignments (
    clerk_user_id, territory_type, territory_code, assigned_by_clerk_id
  ) values ('territorial-test-user', 'paris_arrondissement', '4', 'territorial-test-admin')$$,
  'server can record a normalized auditable mandate'
);
select throws_ok(
  $$insert into public.territorial_assignments (
    clerk_user_id, territory_type, territory_code, assigned_by_clerk_id
  ) values ('territorial-test-user', 'paris_arrondissement', '04', 'territorial-test-admin')$$,
  '23514',
  null,
  'non-normalized territory codes are rejected'
);
select lives_ok(
  $$update public.territorial_assignments
    set revoked_at = now(), revoked_by_clerk_id = 'territorial-test-admin'
    where clerk_user_id = 'territorial-test-user'$$,
  'server can revoke a mandate with actor and timestamp'
);
select lives_ok(
  $$insert into public.territorial_assignments (
    clerk_user_id, territory_type, territory_code, assigned_by_clerk_id
  ) values ('territorial-test-user', 'paris_arrondissement', '4', 'territorial-test-admin-2')$$,
  'a revoked mandate can be replaced without erasing its history'
);
select throws_ok(
  $$update public.territorial_assignments
    set revoked_at = null, revoked_by_clerk_id = null
    where clerk_user_id = 'territorial-test-user' and revoked_at is not null$$,
  '23514',
  'territorial assignment revocation is irreversible',
  'a revoked mandate cannot be reactivated'
);
select throws_ok(
  $$delete from public.territorial_assignments where clerk_user_id = 'territorial-test-user'$$,
  '42501',
  null,
  'server callers cannot erase mandate history'
);

reset role;
select * from finish();
rollback;
