-- PostgreSQL-only two-session proof. Connections target the ephemeral proof database.
begin;
create extension if not exists dblink with schema extensions;
set local search_path = public, extensions, pg_catalog, pg_temp;
select plan(7);
create function pg_temp.ai_declaration() returns jsonb language sql as $$
  select jsonb_build_object(
      'normalizationVersion', 'personal-ai-declaration-v1', 'provider', 'MANUAL', 'source', 'MANUAL',
      'sourceVersion', null, 'provenance', 'USER_DECLARED', 'granularity', 'UNKNOWN',
      'periodStartUtc', '2026-01-01T00:00:00.000Z', 'periodEndUtc', '2026-02-01T00:00:00.000Z',
      'modelRaw', null, 'modelCanonical', null, 'operator', null, 'execution', 'CLOUD',
      'inferenceRegion', null, 'access', 'API', 'requestCount', null,
      'tokens', jsonb_build_object('inputTotal', null, 'inputUncached', null, 'cacheRead', null, 'cacheWrite', null,
        'outputVisible', null, 'outputReasoning', null, 'outputTotal', null, 'reasoningRelation', 'UNKNOWN', 'logicalTotal', null),
      'modality', jsonb_build_object('images', null, 'audioMinutes', null, 'videoSeconds', null),
      'energy', jsonb_build_object('kwh', null, 'boundary', null, 'evidence', null, 'averageWatts', null, 'durationSeconds', null, 'idleWatts', null)
    )
$$;


-- Use the ephemeral database's TCP address so PostgreSQL authenticates the
-- connection with the local Supabase test password. No privileged dblink grant.
do $$ begin
  if inet_server_addr() is null or not (
    inet_server_addr() <<= '10.0.0.0/8'::inet or
    inet_server_addr() <<= '172.16.0.0/12'::inet or
    inet_server_addr() <<= '192.168.0.0/16'::inet
  ) then raise exception 'private ephemeral database address required'; end if;
end $$;
select dblink_connect('ia001a',format('host=%s port=%s dbname=%s user=%s password=%s application_name=ia001-proof-a',
  host(inet_server_addr()),current_setting('port'),current_database(),current_user,'postgres'));
select dblink_connect('ia001b',format('host=%s port=%s dbname=%s user=%s password=%s application_name=ia001-proof-b',
  host(inet_server_addr()),current_setting('port'),current_database(),current_user,'postgres'));
select dblink_exec('ia001a', 'set request.jwt.claims = ''{"role":"service_role","sub":"ia001-concurrency-owner"}''');
select dblink_exec('ia001b', 'set request.jwt.claims = ''{"role":"service_role","sub":"ia001-concurrency-owner"}''');
select dblink_exec('ia001b', 'set statement_timeout = ''12s''');
select dblink_exec('ia001b', 'set lock_timeout = ''8s''');
create temporary table ia001_remote as
select id from dblink('ia001a',format(
  'select id from public.save_personal_ai_declaration_for_owner(%L,null,%L::jsonb,null,%L::jsonb,%L,%L,null)',
  'ia001-concurrency-owner',pg_temp.ai_declaration()::text,
  '{"physicalTotals":{"operationalKgCo2e":1},"methodologyTrace":{}}','method-v1','factor-v1'
)) as x(id uuid);
create temporary table ia001_request as
select format(
  'select * from public.create_action_with_relations(%L::jsonb, ''[]''::jsonb, ''[]''::jsonb, %L, %L, %L, false)',
  jsonb_build_object('created_by_clerk_id','ia001-concurrency-owner','actor_name','AI Owner',
    'organizer_type','spontaneous','organizer_id','ia001-concurrency-owner','organizer_name','AI Owner',
    'client_request_id','ia001-concurrent','action_date',current_date+10,'location_label','AI fixture',
    'waste_kg',0,'cigarette_butts',0,'volunteers_count',1,'duration_minutes',0,
    'status','pending','action_phase','pre_action','access_mode','public',
    '_personal_ai_link',jsonb_build_object('declaration_id',id,
      'projection','{"version":"personal-ai-cleanwalk-link-v1"}'::jsonb,
      'expected_revision','{"snapshot":{"physicalTotals":{"operationalKgCo2e":1},"methodologyTrace":{}},"method":"method-v1","factor":"factor-v1"}'::jsonb)),
  'ia001-concurrency-owner','ia001-concurrent','ia001-fingerprint'
) as query from ia001_remote;
select dblink_exec('ia001a','begin');
select dblink_exec('ia001a',format(
  'update public.personal_ai_declarations set snapshot=jsonb_set(snapshot,''{physicalTotals,operationalKgCo2e}'',''2'') where id=%L',id
)) from ia001_remote;
select is(dblink_send_query('ia001b',(select query from ia001_request)),1,'attachment starts in session B');
create function pg_temp.ia001_wait_for_lock() returns boolean language plpgsql as $$
begin
  for i in 1..60 loop
    if exists(select 1 from pg_stat_activity where application_name='ia001-proof-b' and wait_event_type='Lock') then return true; end if;
    perform pg_sleep(0.05);
    perform pg_stat_clear_snapshot();
  end loop;
  return false;
end $$;
select ok(pg_temp.ia001_wait_for_lock(),'attachment waits for the concurrent declaration edit');
select dblink_exec('ia001a','commit');
select throws_ok($$select * from dblink_get_result('ia001b') as x(action_id uuid,replayed boolean)$$,
  'PT409',null,'stale revision is rejected after the edit commits');
select is((select x.revision from ia001_remote r cross join lateral dblink('ia001a',format(
  'select snapshot #>> ''{physicalTotals,operationalKgCo2e}'' from public.personal_ai_declarations where id=%L',r.id))
  as x(revision text)),'2','the concurrent edit remains committed');
select is((select n from dblink('ia001a',
  'select count(*) from public.actions where created_by_clerk_id=''ia001-concurrency-owner'' and client_request_id=''ia001-concurrent''')
  as x(n bigint)),0::bigint,'no action was committed');
select is((select x.n from ia001_remote r cross join lateral dblink('ia001a',format(
  'select count(*) from public.personal_ai_action_links where declaration_id=%L',r.id)) as x(n bigint)),
  0::bigint,'no link was committed');
select is((select x.frozen from ia001_remote r cross join lateral dblink('ia001a',format(
  'select scoped_snapshot from public.personal_ai_declarations where id=%L',r.id)) as x(frozen boolean)),
  false,'the declaration was not frozen by the rejected attachment');
select dblink_exec('ia001a',format('delete from public.personal_ai_declarations where id=%L',id)) from ia001_remote;
select dblink_disconnect('ia001a');
select dblink_disconnect('ia001b');
select * from finish();
rollback;
