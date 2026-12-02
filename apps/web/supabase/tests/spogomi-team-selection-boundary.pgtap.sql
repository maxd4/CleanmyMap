begin;
select plan(23);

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
select has_table('public','spogomi_team_application_roster_members','conversion preserves declared-member to roster-place mapping');
select ok(position('public_visibility <> ''published''' in pg_get_functiondef('public.spogomi_guard_team_selection_application()'::regprocedure))>0 and position('state <> ''registration_open''' in pg_get_functiondef('public.spogomi_guard_team_selection_application()'::regprocedure))>0,'submission requires a published edition with registration open');
select ok(position('previous.status=''converted''' in pg_get_functiondef('public.spogomi_guard_team_selection_application()'::regprocedure))>0,'converted referrer cannot submit a second active dossier');
select ok(position('spogomi_team_selection_capacity_below_existing_selections' in pg_get_functiondef('public.spogomi_guard_team_selection_capacity_update()'::regprocedure))>0,'capacity cannot be reduced below persisted selections');
select ok(position('challenge_photo_delete_after' in pg_get_functiondef('public.spogomi_delete_expired_team_application_photos(integer)'::regprocedure))>0,'private challenge photos have bounded retention');
select function_privs_are('public','spogomi_delete_expired_team_application_photos',array['integer'],'authenticated',array[]::text[],'authenticated clients cannot purge private application photos');
select ok(position('status=''withdrawn''' in pg_get_functiondef('public.spogomi_withdraw_team_application(uuid,uuid,text)'::regprocedure))>0 and position('registration_status=''withdrawn''' in pg_get_functiondef('public.spogomi_withdraw_team_application(uuid,uuid,text)'::regprocedure))>0,'withdrawal releases selected capacity and converted roster places');

select * from finish();
rollback;
