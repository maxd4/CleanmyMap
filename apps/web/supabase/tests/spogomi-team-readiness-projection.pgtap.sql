begin;
select plan(5);

select has_function('public','spogomi_world_cup_division_team_validations',array['uuid','uuid'],'division readiness RPC exists');
select function_privs_are('public','spogomi_world_cup_division_team_validations',array['uuid','uuid'],'service_role',array['EXECUTE'],'server can read the readiness projection');
select function_privs_are('public','spogomi_world_cup_division_team_validations',array['uuid','uuid'],'authenticated',array[]::text[],'authenticated browser clients cannot read the private readiness projection directly');
select ok(position('spogomi_world_cup_team_validation' in pg_get_functiondef('public.spogomi_world_cup_division_team_validations(uuid,uuid)'::regprocedure))>0,'projection delegates to the canonical per-team proof contract');
select ok(position('division_type=''world_cup''' in pg_get_functiondef('public.spogomi_world_cup_division_team_validations(uuid,uuid)'::regprocedure))>0,'projection rejects other divisions');

select * from finish();
rollback;
