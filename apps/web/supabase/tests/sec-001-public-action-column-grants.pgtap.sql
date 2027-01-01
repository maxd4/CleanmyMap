begin;

select plan(33);

create temp table sec001_public_fixture (
  public_action_id uuid not null,
  private_action_id uuid not null,
  public_spot_id uuid not null,
  cleaned_spot_id uuid not null
);
grant select on sec001_public_fixture to anon, authenticated, service_role;
grant insert, update, delete on sec001_public_fixture to service_role;

-- Phase 1: create fixtures with the authorized service role.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"sec001-service"}', true);

with public_action as (
  insert into public.actions (
    created_by_clerk_id, action_date, location_label, latitude, longitude,
    status, action_phase, moderation_visibility, access_mode, notes,
    preparation_data, published_at
  , volunteers_count) values (
    'sec001-account-a', current_date, 'SEC-001 public fixture', 48.8566, 2.3522,
    'approved', 'post_action_complete', 'visible', 'public', 'private action note',
    '{"privateFixture":true}'::jsonb, now()
  , 1) returning id
), private_action as (
  insert into public.actions (
    created_by_clerk_id, action_date, location_label, status, action_phase,
    moderation_visibility, access_mode, notes, preparation_data
  , volunteers_count) values (
    'sec001-account-a', current_date, 'SEC-001 private fixture', 'pending',
    'pre_action', 'hidden', 'invite_link', 'private owner note',
    '{"ownerOnly":true}'::jsonb
  , 1) returning id
), public_spot as (
  insert into public.trash_spotter_spots (
    user_id, created_by_clerk_id, creation_request_id, label, spot_type,
    latitude, longitude, status, notes, observed_at
  ) values (
    'sec001-account-a', 'sec001-account-a', gen_random_uuid(),
    'SEC-001 validated fixture', 'spot', 48.8566, 2.3522,
    'validated', 'private signalement note', current_date
  ) returning id
), cleaned_spot as (
  insert into public.trash_spotter_spots (
    user_id, created_by_clerk_id, creation_request_id, label, spot_type,
    latitude, longitude, status, observed_at
  ) values (
    'sec001-account-a', 'sec001-account-a', gen_random_uuid(),
    'SEC-001 cleaned fixture', 'clean_place', 48.8567, 2.3523,
    'cleaned', current_date
  ) returning id
)
insert into sec001_public_fixture
select public_action.id, private_action.id, public_spot.id, cleaned_spot.id
from public_action cross join private_action cross join public_spot cross join cleaned_spot;

insert into public.action_organizers (
  action_id, organizer_clerk_id, organizer_label, organizer_handle, is_primary
)
select public_action_id, 'sec001-account-a', 'Public organizer', 'public-organizer', true
from sec001_public_fixture;

reset role;

select ok(
  not exists (
    select 1
    from unnest(array[
      'notes', 'preparation_data', 'creation_origin', 'created_by_clerk_id',
      'hidden_by_clerk_id', 'hidden_reason', 'cancelled_by_clerk_id',
      'cancellation_reason', 'client_request_id', 'client_request_fingerprint',
      'school_context_confirmed_by_clerk_id', 'review_decided_by_clerk_id',
      'review_reason', 'review_operation_id',
      'cleanmymap_collaboration_confirmed_by_clerk_id'
    ]) as private_column(column_name)
    cross join (values ('anon'), ('authenticated')) as client_role(role_name)
    where has_column_privilege(
      client_role.role_name, 'public.actions', private_column.column_name, 'SELECT'
    )
  ),
  'browser roles have no SELECT ACL for any audited private action column'
);
select ok(
  not exists (
    select 1
    from unnest(array[
      'created_by_clerk_id', 'user_id', 'notes', 'creation_request_id'
    ]) as private_column(column_name)
    cross join (values ('anon'), ('authenticated')) as client_role(role_name)
    where has_column_privilege(
      client_role.role_name, 'public.trash_spotter_spots', private_column.column_name, 'SELECT'
    )
  ),
  'browser roles have no SELECT ACL for private signalement columns'
);

-- Phase 2: prove anonymous and two distinct authenticated JWTs at minimal roles.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(
  (select count(*)::integer from public.actions a
   where a.id = (select public_action_id from sec001_public_fixture)),
  1,
  'anon can read the public action through the narrow column projection'
);
select is(
  (select count(*)::integer from public.action_organizers ao
   where ao.action_id = (select public_action_id from sec001_public_fixture)
     and ao.organizer_label = 'Public organizer'),
  1,
  'anon can read the public organizer label'
);
select is(
  (select count(*)::integer from public.trash_spotter_spots s
   where s.id in (
     (select public_spot_id from sec001_public_fixture),
     (select cleaned_spot_id from sec001_public_fixture)
   ) and s.status in ('validated', 'cleaned')),
  2,
  'anon can read validated and cleaned signalement public projections'
);
select is(
  (select count(*)::integer from public.actions_map_feed(p_limit => 300) f
   where f.id = (select public_action_id from sec001_public_fixture)),
  1,
  'anon can read the existing actions_map_feed projection'
);
select throws_ok(
  $$select notes from public.actions where id = (select public_action_id from sec001_public_fixture)$$,
  '42501', null, 'anon cannot read action notes'
);
select throws_ok(
  $$select preparation_data from public.actions where id = (select public_action_id from sec001_public_fixture)$$,
  '42501', null, 'anon cannot read action preparation data'
);
select throws_ok(
  $$select created_by_clerk_id from public.actions where id = (select public_action_id from sec001_public_fixture)$$,
  '42501', null, 'anon cannot read action creator identity'
);
select throws_ok(
  $$select organizer_clerk_id from public.action_organizers where action_id = (select public_action_id from sec001_public_fixture)$$,
  '42501', null, 'anon cannot read organizer identity'
);
select throws_ok(
  $$select notes from public.trash_spotter_spots where id = (select public_spot_id from sec001_public_fixture)$$,
  '42501', null, 'anon cannot read signalement notes'
);
select throws_ok(
  $$select created_by_clerk_id from public.trash_spotter_spots where id = (select public_spot_id from sec001_public_fixture)$$,
  '42501', null, 'anon cannot read signalement creator identity'
);
select throws_ok(
  $$select creation_request_id from public.trash_spotter_spots where id = (select public_spot_id from sec001_public_fixture)$$,
  '42501', null, 'anon cannot read signalement request identity'
);
select throws_ok(
  $$insert into public.trash_spotter_spots (label, spot_type, status) values ('forbidden', 'spot', 'new')$$,
  '42501', null, 'anon cannot insert signalements'
);
select throws_ok(
  $$update public.trash_spotter_spots set label = 'forged' where id = (select public_spot_id from sec001_public_fixture)$$,
  '42501', null, 'anon cannot update signalements'
);
select throws_ok(
  $$delete from public.trash_spotter_spots where id = (select public_spot_id from sec001_public_fixture)$$,
  '42501', null, 'anon cannot delete signalements'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"sec001-account-a"}', true);
select is(
  (select count(*)::integer from public.actions a
   where a.id = (select public_action_id from sec001_public_fixture)),
  1,
  'authenticated account A reads the public action projection'
);
select is(
  (select count(*)::integer from public.actions a
   where a.id = (select private_action_id from sec001_public_fixture)
     and a.action_phase = 'pre_action'),
  1,
  'authenticated account A retains owner access to its safe action projection'
);
select is(
  (select count(*)::integer from public.trash_spotter_spots s
   where s.id = (select public_spot_id from sec001_public_fixture)
     and s.status = 'validated'),
  1,
  'authenticated account A can read a validated signalement public projection'
);
select is(
  (select count(*)::integer from public.action_organizers ao
   where ao.action_id = (select public_action_id from sec001_public_fixture)
     and ao.organizer_label = 'Public organizer'),
  1,
  'authenticated account A can read the public organizer projection'
);
select is(
  (select count(*)::integer from public.actions_map_feed(p_limit => 300) f
   where f.id = (select public_action_id from sec001_public_fixture)),
  1,
  'authenticated account A can read the existing actions_map_feed projection'
);
select throws_ok(
  $$select preparation_data from public.actions where id = (select private_action_id from sec001_public_fixture)$$,
  '42501', null, 'authenticated account A cannot read private preparation data'
);
select throws_ok(
  $$select organizer_clerk_id from public.action_organizers where action_id = (select public_action_id from sec001_public_fixture)$$,
  '42501', null, 'authenticated account A cannot read organizer identity'
);
select throws_ok(
  $$select user_id from public.trash_spotter_spots where id = (select public_spot_id from sec001_public_fixture)$$,
  '42501', null, 'authenticated account A cannot read signalement ownership'
);
select throws_ok(
  $$update public.trash_spotter_spots set notes = 'forged' where id = (select public_spot_id from sec001_public_fixture)$$,
  '42501', null, 'authenticated account A cannot update signalements'
);
select throws_ok(
  $$insert into public.trash_spotter_spots (label, spot_type, status) values ('forbidden', 'spot', 'new')$$,
  '42501', null, 'authenticated account A cannot insert signalements'
);
select throws_ok(
  $$delete from public.trash_spotter_spots where id = (select public_spot_id from sec001_public_fixture)$$,
  '42501', null, 'authenticated account A cannot delete signalements'
);
select throws_ok(
  $$select creation_request_id from public.trash_spotter_spots where id = (select public_spot_id from sec001_public_fixture)$$,
  '42501', null, 'authenticated account A cannot read signalement request identity'
);

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"sec001-account-b"}', true);
select throws_ok(
  $$select created_by_clerk_id from public.actions where id = (select private_action_id from sec001_public_fixture)$$,
  '42501', null, 'authenticated account B cannot read private action identity'
);
select throws_ok(
  $$delete from public.trash_spotter_spots where id = (select public_spot_id from sec001_public_fixture)$$,
  '42501', null, 'authenticated account B cannot delete account A signalements'
);
select throws_ok(
  $$select created_by_clerk_id from public.trash_spotter_spots where id = (select public_spot_id from sec001_public_fixture)$$,
  '42501', null, 'authenticated account B cannot read account A signalement identity'
);

-- Phase 3: restore the authorized service role and verify privileged access.
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"sec001-service"}', true);
select is(
  (select notes from public.actions where id = (select public_action_id from sec001_public_fixture)),
  'private action note'::text,
  'service_role retains access to private action fields'
);
update public.trash_spotter_spots
set notes = 'service update'
where id = (select public_spot_id from sec001_public_fixture);
select is(
  (select notes from public.trash_spotter_spots where id = (select public_spot_id from sec001_public_fixture)),
  'service update'::text,
  'service_role retains signalement writes'
);

select * from finish();
rollback;
