begin;

select plan(16);

create function pg_temp.policy_query_has_auth_initplan(p_query text)
returns boolean
language plpgsql
as $$
declare
  v_plan jsonb;
begin
  execute 'explain (format json) ' || p_query into v_plan;
  return v_plan::text like '%InitPlan%';
end;
$$;

grant execute on function pg_temp.policy_query_has_auth_initplan(text)
  to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"clerk:rls-plan-owner"}', true);

select ok(pg_temp.policy_query_has_auth_initplan(
  'select * from public.action_media limit 1'),
  'action_media owner policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'select * from public.event_rsvps limit 1'),
  'event_rsvps owner read policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'update public.event_rsvps set status = status'),
  'event_rsvps owner write policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'select * from public.quiz_srs limit 1'),
  'quiz_srs owner read policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'update public.quiz_srs set id = id'),
  'quiz_srs owner write policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'select * from public.quiz_type_progress limit 1'),
  'quiz_type_progress owner policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'select * from public.app_notifications limit 1'),
  'app_notifications read policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'update public.app_notifications set read_at = read_at'),
  'app_notifications update policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'select * from public.personal_ai_declarations limit 1'),
  'personal_ai_declarations select policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'delete from public.personal_ai_declarations'),
  'personal_ai_declarations delete policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'select * from public.personal_ai_monthly_budgets limit 1'),
  'personal_ai_monthly_budgets owner policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'select * from public.personal_ai_scientific_revisions limit 1'),
  'personal_ai_scientific_revisions owner policy evaluates its Clerk JWT through an initplan');

select ok(
  not has_table_privilege('authenticated', 'public.personal_ai_declarations', 'insert'),
  'authenticated cannot reach the personal declaration insert policy'
);
select ok(
  not has_table_privilege('authenticated', 'public.personal_ai_declarations', 'update'),
  'authenticated cannot reach the personal declaration update policy'
);
select ok(
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'personal_ai_declarations'
      and policyname = 'personal_ai_declarations_owner_insert'
      and position('auth.jwt()' in with_check) > 0
      and position('select' in lower(with_check)) > 0
  ),
  'ungranted personal declaration insert policy retains its scalar JWT wrapper'
);
select ok(
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'personal_ai_declarations'
      and policyname = 'personal_ai_declarations_owner_update'
      and position('auth.jwt()' in qual) > 0
      and position('select' in lower(qual)) > 0
      and position('auth.jwt()' in with_check) > 0
      and position('select' in lower(with_check)) > 0
  ),
  'ungranted personal declaration update policy retains scalar JWT wrappers in USING and WITH CHECK'
);

select * from finish();
rollback;
