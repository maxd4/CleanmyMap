begin;

select plan(10);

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

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"clerk:rls-plan-owner"}', true);

select ok(pg_temp.policy_query_has_auth_initplan(
  'select * from public.action_media limit 1'),
  'action_media owner policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'select * from public.event_rsvps limit 1'),
  'event_rsvps owner policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'select * from public.quiz_srs limit 1'),
  'quiz_srs owner policy evaluates its Clerk JWT through an initplan');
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
  'insert into public.personal_ai_declarations (owner_clerk_id, period_start_utc, period_end_utc, declaration, snapshot, methodology_version, factor_version) values (''clerk:rls-plan-owner'', now(), now() + interval ''1 day'', ''{}''::jsonb, ''{}''::jsonb, ''test'', ''test'')'),
  'personal_ai_declarations insert policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'update public.personal_ai_declarations set status = status'),
  'personal_ai_declarations update policy evaluates its Clerk JWT through an initplan');
select ok(pg_temp.policy_query_has_auth_initplan(
  'delete from public.personal_ai_declarations'),
  'personal_ai_declarations delete policy evaluates its Clerk JWT through an initplan');

select * from finish();
rollback;
