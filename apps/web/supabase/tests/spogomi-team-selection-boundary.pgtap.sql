begin;
select plan(13);

select has_table('public','spogomi_team_selection_config','collective selection configuration table exists');
select has_table('public','spogomi_team_applications','applications are separate from individual admissions');
select has_table('public','spogomi_team_application_decisions','human decision history is persisted');
select table_privs_are('public','spogomi_team_applications','anon',array[]::text[],'anonymous users cannot read dossiers');
select table_privs_are('public','spogomi_team_applications','authenticated',array[]::text[],'authenticated clients cannot query dossiers directly');
select table_privs_are('public','spogomi_team_application_decisions','authenticated',array[]::text[],'authenticated clients cannot query decision history directly');
select function_privs_are('public','spogomi_submit_team_application',array['uuid','uuid','text','text','jsonb','jsonb','text','text','boolean'],'service_role',array['EXECUTE'],'server can submit collective applications');
select function_privs_are('public','spogomi_submit_team_application',array['uuid','uuid','text','text','jsonb','jsonb','text','text','boolean'],'authenticated',array[]::text[],'client cannot submit around authenticated server route');
select function_privs_are('public','spogomi_decide_team_application',array['uuid','uuid','text','text','text','bigint','text','text'],'authenticated',array[]::text[],'client cannot write organizer decisions');
select function_privs_are('public','spogomi_convert_team_application',array['uuid','uuid','text','bigint'],'authenticated',array[]::text[],'client cannot convert selections into the roster');
select is((select public from storage.buckets where id='spogomi-team-applications'),false,'application challenge photos use a private storage bucket');
select ok(position('for update' in lower(pg_get_functiondef('public.spogomi_decide_team_application(uuid,uuid,text,text,text,bigint,text,text)'::regprocedure)))>0,'selection decisions lock the event while checking capacity');
select ok(position('maximum_selected_teams' in pg_get_functiondef('public.spogomi_decide_team_application(uuid,uuid,text,text,text,bigint,text,text)'::regprocedure))>0,'selection capacity is read from per-edition configuration');
select ok(position('status in (''selected'',''converted'')' in pg_get_functiondef('public.spogomi_decide_team_application(uuid,uuid,text,text,text,bigint,text,text)'::regprocedure))>0,'converted teams continue consuming the selection capacity');
select ok(position('p_decision=''selected'' and p_team_challenge_decision<>''approved''' in pg_get_functiondef('public.spogomi_decide_team_application(uuid,uuid,text,text,text,bigint,text,text)'::regprocedure))>0,'a selected application requires a persisted explicit Team challenge approval');
select ok(position('spogomi_create_team_for_division' in pg_get_functiondef('public.spogomi_convert_team_application(uuid,uuid,text,bigint)'::regprocedure))>0 and position('spogomi_create_manual_place_for_division' in pg_get_functiondef('public.spogomi_convert_team_application(uuid,uuid,text,bigint)'::regprocedure))>0,'conversion composes existing team and place owners');

select * from finish();
rollback;
