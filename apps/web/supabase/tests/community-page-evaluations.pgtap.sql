begin;
select plan(23);

select has_table('public', 'community_page_evaluations', 'structured page evaluations have their own table');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.community_page_evaluations'::regclass),
  'evaluation table has row level security enabled'
);
select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'public.community_page_evaluations'::regclass
      and conname = 'community_page_evaluations_pkey'
      and pg_get_constraintdef(oid) like '%(page_id, submitted_by_user_id)%'
  ),
  'one row is keyed by page and account'
);
select ok(not has_table_privilege('anon', 'public.community_page_evaluations', 'select'), 'anon cannot read evaluation rows');
select ok(not has_table_privilege('authenticated', 'public.community_page_evaluations', 'select'), 'authenticated cannot read evaluation rows directly');
select ok(not has_table_privilege('anon', 'public.community_page_evaluations', 'insert,update,delete'), 'anon cannot mutate evaluation rows directly');
select ok(not has_table_privilege('authenticated', 'public.community_page_evaluations', 'insert,update,delete'), 'authenticated cannot mutate evaluation rows directly');
select ok(has_table_privilege('service_role', 'public.community_page_evaluations', 'select'), 'service_role can read evaluation rows server-side');
select ok(has_table_privilege('service_role', 'public.community_page_evaluations', 'insert,update,delete'), 'service_role can write evaluation rows server-side');
select has_column('public', 'community_bug_reports', 'context_page_id', 'feedback records retain a stable controlled page id');
select has_column('public', 'community_bug_reports', 'context_revision', 'feedback records retain the resolved context revision');
select has_column('public', 'community_bug_reports', 'submission_key', 'feedback records support an idempotency key');
select ok(
  exists (
    select 1 from pg_constraint
    where conrelid = 'public.community_bug_reports'::regclass
      and conname = 'community_bug_reports_submission_idempotency_unique'
  ),
  'feedback submission keys are unique per account'
);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"page-evaluation-proof"}', true);
insert into public.community_page_evaluations (
  page_id, submitted_by_user_id, utility_score, requested_priority, declared_frequency
) values ('page-actions-new', 'evaluation-owner-1', 0, 'high', 'never');
select is(
  (select utility_score from public.community_page_evaluations
    where page_id = 'page-actions-new' and submitted_by_user_id = 'evaluation-owner-1'),
  0::smallint,
  'zero utility remains a valid numeric response'
);
select throws_ok(
  $$insert into public.community_page_evaluations (page_id, submitted_by_user_id, utility_score) values ('page-actions-new', 'evaluation-owner-2', 11)$$,
  '23514', null, 'utility scores above ten are rejected'
);
select throws_ok(
  $$insert into public.community_page_evaluations (page_id, submitted_by_user_id, requested_priority) values ('page-actions-new', 'evaluation-owner-3', 'urgent')$$,
  '23514', null, 'unknown priorities are rejected'
);
select throws_ok(
  $$insert into public.community_page_evaluations (page_id, submitted_by_user_id, declared_frequency) values ('page-actions-new', 'evaluation-owner-4', 'yearly')$$,
  '23514', null, 'unknown frequencies are rejected'
);
select throws_ok(
  $$insert into public.community_page_evaluations (page_id, submitted_by_user_id) values ('page-actions-new', 'evaluation-owner-5')$$,
  '23514', null, 'an empty evaluation is rejected'
);
select throws_ok(
  $$insert into public.community_page_evaluations (page_id, submitted_by_user_id, utility_score) values ('page-actions-new', 'evaluation-owner-1', 1)$$,
  '23505', null, 'a second row for the same account and page is rejected'
);
insert into public.community_page_evaluations (page_id, submitted_by_user_id, requested_priority)
  values ('page-actions-new', 'evaluation-owner-2', 'medium');
select is(
  (select count(*)::integer from public.community_page_evaluations where page_id = 'page-actions-new'),
  2,
  'one page can contain separate account responses'
);
insert into public.community_page_evaluations (page_id, submitted_by_user_id, utility_score)
  values ('page-actions-new', 'evaluation-owner-1', 7)
  on conflict (page_id, submitted_by_user_id) do update
    set utility_score = excluded.utility_score, updated_at = now();
select is(
  (select count(*)::integer from public.community_page_evaluations where page_id = 'page-actions-new' and submitted_by_user_id = 'evaluation-owner-1'),
  1,
  'atomic edit preserves a single row for the account and page'
);
select is(
  (select utility_score::integer from public.community_page_evaluations where page_id = 'page-actions-new' and submitted_by_user_id = 'evaluation-owner-1'),
  7,
  'atomic edit replaces the previous evaluation values'
);
delete from public.community_page_evaluations
where page_id = 'page-actions-new' and submitted_by_user_id = 'evaluation-owner-1';
select is(
  (select count(*)::integer from public.community_page_evaluations where page_id = 'page-actions-new' and submitted_by_user_id = 'evaluation-owner-1'),
  0,
  'withdrawal removes the account evaluation'
);

select * from finish();
rollback;
