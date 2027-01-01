begin;

select plan(10);

create temp table actions_map_feed_fixture (
  public_pending_action_id uuid not null,
  school_pending_action_id uuid not null
);
grant select on actions_map_feed_fixture to anon, authenticated, service_role;
grant insert, update, delete on actions_map_feed_fixture to service_role;

-- Phase 1: fixture preparation under the authorized service role.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"map-feed-service"}', true);

with public_action as (
  insert into public.actions (
    created_by_clerk_id, action_date, location_label, latitude, longitude,
    status, action_phase, published_at, event_start_at, action_timezone,
    event_start_time, event_end_time, department_code, department_name,
    action_context, action_context_source, moderation_visibility, access_mode, notes, preparation_data
  , volunteers_count) values (
    'map-feed-account-a', date '2999-01-02', 'Map feed public fixture', 48.8566, 2.3522,
    'pending', 'pre_action', now(), timestamptz '2999-01-02 10:00:00+00',
    'Europe/Paris', time '11:00', time '12:00', '75', 'Paris', 'citizen', 'explicit',
    'visible', 'public', 'Map feed public note', '{"privateFixture":true}'::jsonb
  , 1) returning id
), school_action as (
  insert into public.actions (
    created_by_clerk_id, action_date, location_label, latitude, longitude,
    status, action_phase, published_at, event_start_at, action_timezone,
    action_context, action_context_source, moderation_visibility, access_mode
  , volunteers_count) values (
    'map-feed-account-a', date '2999-01-02', 'Map feed school fixture', 48.8567, 2.3523,
    'pending', 'pre_action', now(), timestamptz '2999-01-02 10:00:00+00',
    'Europe/Paris', 'school', 'explicit', 'visible', 'public'
  , 1) returning id
)
insert into actions_map_feed_fixture
select public_action.id, school_action.id from public_action cross join school_action;

reset role;

select ok(
  has_function_privilege('anon', 'public.actions_map_feed(double precision,double precision,double precision,double precision,integer,text,date,text[],text,integer)', 'EXECUTE'),
  'anon retains execute access to the bounded public map RPC'
);
select ok(
  has_function_privilege('authenticated', 'public.actions_map_feed(double precision,double precision,double precision,double precision,integer,text,date,text[],text,integer)', 'EXECUTE'),
  'authenticated retains execute access to the bounded public map RPC'
);
select ok(
  has_function_privilege('service_role', 'public.actions_map_feed(double precision,double precision,double precision,double precision,integer,text,date,text[],text,integer)', 'EXECUTE'),
  'service_role retains execute access to the bounded public map RPC'
);
select ok(
  (select proargnames @> array['action_phase', 'published_at', 'department_code', 'department_name', 'action_timezone', 'event_start_at', 'event_start_time', 'event_end_time']
   from pg_proc where oid = 'public.actions_map_feed(double precision,double precision,double precision,double precision,integer,text,date,text[],text,integer)'::regprocedure),
  'RPC output exposes the documented public temporal and department fields'
);
select ok(
  not ((select proargnames from pg_proc where oid = 'public.actions_map_feed(double precision,double precision,double precision,double precision,integer,text,date,text[],text,integer)'::regprocedure) && array['created_by_clerk_id', 'organizer_clerk_id', 'hidden_reason', 'cancellation_reason']),
  'RPC output does not declare private identifiers or reasons'
);

-- Phase 2: execute with the minimum public roles and account identities.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select ok(
  exists (select 1 from public.actions_map_feed(p_limit => 300) f join actions_map_feed_fixture x on f.id = x.public_pending_action_id
    where f.status = 'pending' and f.action_phase = 'pre_action' and f.published_at is not null
      and f.department_code = '75' and f.department_name = 'Paris' and f.action_timezone = 'Europe/Paris'
      and f.event_start_time = time '11:00' and f.event_end_time = time '12:00'
      and f.notes = 'Map feed public note' and f.public_preparation_data = '{}'::jsonb),
  'anon reads only the sanitized public future action projection'
);
select ok(
  not exists (select 1 from public.actions_map_feed(p_limit => 300) f join actions_map_feed_fixture x on f.id = x.school_pending_action_id),
  'anon cannot receive coordinates for a future school pre-action'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"map-feed-account-a"}', true);
select ok(
  exists (select 1 from public.actions_map_feed(p_limit => 300) f join actions_map_feed_fixture x on f.id = x.public_pending_action_id),
  'authenticated account A reads the public projection'
);

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"map-feed-account-b"}', true);
select ok(
  exists (select 1 from public.actions_map_feed(p_limit => 300) f join actions_map_feed_fixture x on f.id = x.public_pending_action_id),
  'authenticated account B receives the same explicitly public projection'
);

-- Phase 3: verify fixture persistence and authorized service access.
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"map-feed-service"}', true);
select ok(
  exists (select 1 from public.actions a join actions_map_feed_fixture x on a.id = x.public_pending_action_id
    where a.preparation_data = '{"privateFixture":true}'::jsonb),
  'service_role retains normal access to the private source row'
);

select * from finish();
rollback;
