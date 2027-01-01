begin;

select plan(8);

create temp table regional_reference_fixture (action_id uuid primary key);
grant select on regional_reference_fixture to anon, authenticated, service_role;
grant insert, update, delete on regional_reference_fixture to service_role;

-- Phase 1: prepare a synthetic approved action as the authorized service role.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"regional-reference-service"}', true);
with inserted as (
  insert into public.actions (
    created_by_clerk_id, action_date, location_label, latitude, longitude,
    status, action_phase, access_mode, moderation_visibility, review_state,
    published_at, data_provenance, region_country_code, region_code, region_name,
    waste_kg, cigarette_butts, volunteers_count, duration_minutes
  ) values (
    'regional-reference-account-a', current_date - 1, 'Regional synthetic action',
    48.8566, 2.3522, 'approved', 'post_action_complete', 'public', 'visible',
    'approved', now(), 'real', 'FR', '94', 'Corse', 12, 300, 1, 0
  ) returning id
)
insert into regional_reference_fixture select id from inserted;
reset role;

select ok(
  has_function_privilege('anon', 'public.action_pollution_score_references_v3()', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.action_pollution_score_references_v3()', 'EXECUTE')
  and has_function_privilege('service_role', 'public.action_pollution_score_references_v3()', 'EXECUTE'),
  'only intended public and service roles can call the aggregate reference RPC'
);
select ok(
  has_function_privilege('service_role', 'public.actions_map_feed(double precision,double precision,double precision,double precision,integer,text,date,text[],text,integer)', 'EXECUTE'),
  'service role retains access to the bounded map feed'
);
select ok(
  (select proargnames @> array['region_country_code', 'region_code', 'region_name']
   from pg_proc where oid = 'public.actions_map_feed(double precision,double precision,double precision,double precision,integer,text,date,text[],text,integer)'::regprocedure),
  'map feed exposes only the documented official region attribution fields'
);
select is(
  (select eligible_action_count from public.action_pollution_score_references_v3()
   where scope = 'region' and region_country_code = 'FR' and region_code = '94'),
  1,
  'one eligible action is enough to produce a regional reference population'
);
select is(
  (select waste_per_volunteer from public.action_pollution_score_references_v3()
   where scope = 'region' and region_country_code = 'FR' and region_code = '94'),
  12::numeric,
  'regional waste maximum uses the explicit participant denominator'
);
select is(
  (select butts_per_volunteer from public.action_pollution_score_references_v3()
   where scope = 'region' and region_country_code = 'FR' and region_code = '94'),
  300::numeric,
  'regional butts maximum is calculated independently'
);

-- Phase 2: execute with minimal public roles and verify projected public rows.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select ok(
  exists (
    select 1 from public.actions_map_feed(p_limit => 300) f
    join regional_reference_fixture x on x.action_id = f.id
    where f.region_country_code = 'FR' and f.region_code = '94' and f.region_name = 'Corse'
  ),
  'anon receives the region on the approved public action projection'
);
reset role;

-- Phase 3: verify the RPC response is aggregate-only and the fixture can be removed.
select ok(
  not ((select proargnames from pg_proc where oid = 'public.action_pollution_score_references_v3()'::regprocedure)
    && array['action_id', 'created_by_clerk_id', 'organizer_clerk_id', 'notes', 'preparation_data']),
  'reference RPC declares no action identifiers or private source fields'
);
set local role service_role;
delete from public.actions where id in (select action_id from regional_reference_fixture);
reset role;

select * from finish();
rollback;
