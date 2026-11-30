begin;
select plan(19);

set local role postgres;

select ok(
  not has_function_privilege('anon', 'private.apply_brigade_verte_action_reconciliation(jsonb)', 'EXECUTE'),
  'anonymous callers cannot execute the reconciliation helper'
);

select ok(
  not has_function_privilege('authenticated', 'private.apply_brigade_verte_action_reconciliation(jsonb)', 'EXECUTE'),
  'authenticated callers cannot execute the reconciliation helper'
);

select ok(
  not has_function_privilege('service_role', 'private.apply_brigade_verte_action_reconciliation(jsonb)', 'EXECUTE'),
  'service callers cannot execute the owner-only reconciliation helper'
);

create temporary table cmm_brigade_verte_fixture_targets (
  action_id uuid primary key,
  action_date date not null,
  volunteers_count integer not null,
  waste_kg numeric,
  cigarette_butts integer not null,
  collectors_count integer not null,
  fixture_note text not null
) on commit drop;

insert into cmm_brigade_verte_fixture_targets values
  ('d0000000-0000-4000-8000-000000000001', '2026-02-14', 15, null, 3750, 15, 'fixture-1'),
  ('d0000000-0000-4000-8000-000000000002', '2026-03-06', 10, null, 750, 10, 'fixture-2'),
  ('d0000000-0000-4000-8000-000000000003', '2026-03-21', 20, 20, 6250, 20, 'fixture-3'),
  ('d0000000-0000-4000-8000-000000000004', '2026-04-11', 10, null, 1875, 10, 'fixture-4'),
  ('d0000000-0000-4000-8000-000000000005', '2026-04-22', 10, 20, 1250, 10, 'fixture-5');

select is((select count(*)::integer from cmm_brigade_verte_fixture_targets), 5,
  'five complete synthetic reconciliation targets are staged');

do $$
declare
  v_sqlstate text;
  v_constraint text;
  v_table text;
begin
  begin
    insert into public.actions (
      id, created_by_clerk_id, actor_name, action_date, location_label,
      waste_kg, cigarette_butts, volunteers_count, duration_minutes,
      status, action_phase, moderation_visibility, organizer_type,
      organizer_id, organizer_name, collectors_count, data_provenance, notes
    )
    select
      fixture.action_id,
      'synthetic-reconciliation-fixture',
      'Synthetic fixture actor',
      fixture.action_date,
      'Synthetic public route ' || fixture.fixture_note,
      fixture.waste_kg,
      fixture.cigarette_butts,
      fixture.volunteers_count,
      90,
      'approved',
      'post_action_complete',
      'visible',
      null,
      null,
      null,
      null,
      'test',
      '[cmm-meta]{"associationName":"La Brigade Verte Paris","fixtureMarker":"' || fixture.fixture_note || '"}' || E'\nSynthetic notes preserved.'
    from cmm_brigade_verte_fixture_targets as fixture;
  exception when others then
    get stacked diagnostics
      v_sqlstate = returned_sqlstate,
      v_constraint = constraint_name,
      v_table = table_name;
    raise notice 'BRIGADE_FIXTURE_INSERT_DIAGNOSTIC sqlstate=% constraint=% table=%',
      v_sqlstate, coalesce(v_constraint, 'none'), coalesce(v_table, 'none');
    raise;
  end;
end;
$$;

select is((select count(*)::integer from public.actions
  where id between 'd0000000-0000-4000-8000-000000000001'::uuid
    and 'd0000000-0000-4000-8000-000000000005'::uuid), 5,
  'five synthetic source actions satisfy the canonical action contract');

insert into public.action_organizers (
  action_id, organizer_clerk_id, organizer_label, organizer_handle, is_primary
)
select action_id, 'synthetic-existing-organizer', 'Existing synthetic organizer', 'existing-fixture', true
from cmm_brigade_verte_fixture_targets;

select is((select count(*)::integer from public.action_organizers as organizer
  join cmm_brigade_verte_fixture_targets as fixture using (action_id)
  where organizer.organizer_clerk_id = 'synthetic-existing-organizer'), 5,
  'each synthetic source action retains its existing organizer relation');

-- Pin the statistical projection to a synthetic immutable version. The
-- reconciliation must update its source action metadata without rewriting the
-- measurement snapshot.
insert into public.action_statistical_versions (
  action_id, version_number, source_updated_at, publication_kind, status,
  action_phase, review_state, access_mode, moderation_visibility,
  data_provenance, action_date, location_label, waste_kg,
  cigarette_butts, volunteers_count, duration_minutes, notes
)
select action_id, 1, now(), 'approved_published', 'approved',
  'post_action_complete', 'approved', 'public', 'visible',
  'test', action_date, 'Synthetic immutable projection', waste_kg,
  cigarette_butts, volunteers_count, 90, 'Synthetic statistical snapshot'
from cmm_brigade_verte_fixture_targets
where action_id = 'd0000000-0000-4000-8000-000000000001';

select is(
  private.apply_brigade_verte_action_reconciliation((
    select jsonb_agg(jsonb_build_object(
      'action_id', action_id,
      'expected_action_date', action_date,
      'expected_volunteers_count', volunteers_count,
      'expected_waste_kg', waste_kg,
      'expected_cigarette_butts', cigarette_butts,
      'collectors_count', collectors_count
    ) order by action_id)
    from cmm_brigade_verte_fixture_targets
  )),
  5,
  'five synthetic preconditions reconcile with expected counts'
);

select is(
  (select count(*)::integer
   from public.actions as action
   join cmm_brigade_verte_fixture_targets as fixture on fixture.action_id = action.id
   where action.organizer_type = 'association'
     and action.organizer_id = 'association-brigade-verte-paris'
     and action.organizer_name = 'Brigade Verte Paris'
     and action.collectors_count = fixture.collectors_count),
  5,
  'all five actions use the one canonical association and accepted collector defaults'
);

select results_eq(
  $$select action.id::text, action.collectors_count::text
    from public.actions as action
    join cmm_brigade_verte_fixture_targets as fixture on fixture.action_id = action.id
    order by action.id$$,
  $$select action_id::text, collectors_count::text
    from cmm_brigade_verte_fixture_targets
    order by action_id$$,
  'each synthetic action receives its individually approved historical collector value'
);

select is(
  (select count(*)::integer
   from public.actions as action
   join cmm_brigade_verte_fixture_targets as fixture on fixture.action_id = action.id
   where (regexp_match(action.notes, '(?m)^\[cmm-meta\]([^\r\n]*)'))[1]::jsonb ->> 'associationName' = 'Brigade Verte Paris'
     and (regexp_match(action.notes, '(?m)^\[cmm-meta\]([^\r\n]*)'))[1]::jsonb ->> 'collectorsCountProvenance' = 'historical_default_accepted'
     and (regexp_match(action.notes, '(?m)^\[cmm-meta\]([^\r\n]*)'))[1]::jsonb ->> 'fixtureMarker' = fixture.fixture_note
     and action.notes like '%Synthetic notes preserved.%'),
  5,
  'canonical metadata is merged while unrelated notes and metadata survive'
);

select is(
  (select count(*)::integer
   from public.actions as action
   join cmm_brigade_verte_fixture_targets as fixture on fixture.action_id = action.id
   where action.created_by_clerk_id = 'synthetic-reconciliation-fixture'
     and action.actor_name = 'Synthetic fixture actor'
     and action.action_date = fixture.action_date
     and action.volunteers_count = fixture.volunteers_count
     and action.waste_kg is not distinct from fixture.waste_kg
     and action.cigarette_butts = fixture.cigarette_butts
     and action.status = 'approved'
     and action.action_phase = 'post_action_complete'
     and action.moderation_visibility = 'visible'),
  5,
  'creator identity, state, public visibility and measured values remain unchanged'
);

select is(
  (select count(*)::integer
   from public.action_organizers as organizer
   join cmm_brigade_verte_fixture_targets as fixture using (action_id)
   where organizer.organizer_clerk_id = 'synthetic-existing-organizer'
     and organizer.organizer_label = 'Existing synthetic organizer'
     and organizer.organizer_handle = 'existing-fixture'
     and organizer.is_primary),
  5,
  'all existing action organizer relations remain intact'
);

select is(
  (select count(*)::integer
   from public.action_statistical_versions as version
   where version.action_id = 'd0000000-0000-4000-8000-000000000001'
     and version.version_number = 1
     and version.is_current
     and version.data_provenance = 'test'
     and version.action_date = '2026-02-14'
     and version.location_label = 'Synthetic immutable projection'
     and version.cigarette_butts = 3750
     and version.volunteers_count = 15
     and version.notes = 'Synthetic statistical snapshot'),
  1,
  'immutable public statistical projection remains unchanged'
);

select is(
  private.apply_brigade_verte_action_reconciliation((
    select jsonb_agg(jsonb_build_object(
      'action_id', action_id,
      'expected_action_date', action_date,
      'expected_volunteers_count', volunteers_count,
      'expected_waste_kg', waste_kg,
      'expected_cigarette_butts', cigarette_butts,
      'collectors_count', collectors_count
    ) order by action_id)
    from cmm_brigade_verte_fixture_targets
  )),
  0,
  'reapplying an identical reconciliation is idempotent'
);

insert into public.actions (
  id, created_by_clerk_id, actor_name, action_date, location_label,
  waste_kg, cigarette_butts, volunteers_count, duration_minutes,
  status, action_phase, moderation_visibility, data_provenance, notes
) values
  ('d0000000-0000-4000-8000-000000000006', 'synthetic-reconciliation-fixture', 'Synthetic fixture actor', '2026-05-01', 'Synthetic conflict candidate', 1, 1, 2, 60, 'approved', 'post_action_complete', 'visible', 'test', '[cmm-meta]{"associationName":"Other Association"}'),
  ('d0000000-0000-4000-8000-000000000007', 'synthetic-reconciliation-fixture', 'Synthetic fixture actor', '2026-05-02', 'Synthetic valid batch member', 1, 1, 2, 60, 'approved', 'post_action_complete', 'visible', 'test', '[cmm-meta]{"associationName":"La Brigade Verte Paris","fixtureMarker":"must remain"}');

select throws_ok(
  $$select private.apply_brigade_verte_action_reconciliation('[
    {"action_id":"d0000000-0000-4000-8000-000000000007","expected_action_date":"2026-05-02","expected_volunteers_count":2,"expected_waste_kg":1,"expected_cigarette_butts":1,"collectors_count":2},
    {"action_id":"d0000000-0000-4000-8000-000000000006","expected_action_date":"2026-05-01","expected_volunteers_count":2,"expected_waste_kg":1,"expected_cigarette_butts":1,"collectors_count":2}
  ]'::jsonb)$$,
  '23514',
  'brigade_verte_reconciliation_metadata_conflict:d0000000-0000-4000-8000-000000000006',
  'a conflicting historical organizer blocks the entire batch'
);

select is(
  (select count(*)::integer from public.actions
   where id in ('d0000000-0000-4000-8000-000000000006','d0000000-0000-4000-8000-000000000007')
     and organizer_id is null and collectors_count is null),
  2,
  'a historical conflict leaves every action in that batch unchanged'
);

insert into public.actions (
  id, created_by_clerk_id, actor_name, action_date, location_label,
  waste_kg, cigarette_butts, volunteers_count, duration_minutes,
  status, action_phase, moderation_visibility, data_provenance,
  organizer_type, organizer_id, organizer_name, collectors_count, notes
) values
  ('d0000000-0000-4000-8000-000000000008', 'synthetic-reconciliation-fixture', 'Synthetic fixture actor', '2026-05-03', 'Synthetic rollback first', 1, 1, 2, 60, 'approved', 'post_action_complete', 'visible', 'test', null, null, null, null, '[cmm-meta]{"associationName":"La Brigade Verte Paris"}'),
  ('d0000000-0000-4000-8000-000000000009', 'synthetic-reconciliation-fixture', 'Synthetic fixture actor', '2026-05-04', 'Synthetic rollback second', 1, 1, 2, 60, 'approved', 'post_action_complete', 'visible', 'test', null, null, null, null, '[cmm-meta]{"associationName":"La Brigade Verte Paris"}');

create function pg_temp.abort_second_reconciliation_update()
returns trigger
language plpgsql
as $$
begin
  if new.id = 'd0000000-0000-4000-8000-000000000009'::uuid then
    raise exception 'synthetic_reconciliation_rollback' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger cmm_abort_second_reconciliation_update
before update of collectors_count on public.actions
for each row execute function pg_temp.abort_second_reconciliation_update();

select throws_ok(
  $$select private.apply_brigade_verte_action_reconciliation('[
    {"action_id":"d0000000-0000-4000-8000-000000000008","expected_action_date":"2026-05-03","expected_volunteers_count":2,"expected_waste_kg":1,"expected_cigarette_butts":1,"collectors_count":2},
    {"action_id":"d0000000-0000-4000-8000-000000000009","expected_action_date":"2026-05-04","expected_volunteers_count":2,"expected_waste_kg":1,"expected_cigarette_butts":1,"collectors_count":2}
  ]'::jsonb)$$,
  '23514',
  'synthetic_reconciliation_rollback',
  'a failure after the first row update rolls back the whole batch'
);

drop trigger cmm_abort_second_reconciliation_update on public.actions;

select is(
  (select count(*)::integer from public.actions
   where id in ('d0000000-0000-4000-8000-000000000008','d0000000-0000-4000-8000-000000000009')
     and organizer_type is null and organizer_id is null and organizer_name is null
     and collectors_count is null
     and (regexp_match(notes, '(?m)^\[cmm-meta\]([^\r\n]*)'))[1]::jsonb ->> 'associationName' = 'La Brigade Verte Paris'),
  2,
  'rollback preserves the original metadata and organizer values on all rows'
);

select is(
  (select count(*)::integer
   from public.actions as action
   join cmm_brigade_verte_fixture_targets as fixture on fixture.action_id = action.id
   where action.organizer_id = 'association-brigade-verte-paris'
     and action.collectors_count = fixture.collectors_count),
  5,
  'the canonical directory identifier is referenced without inserting another directory row'
);

select * from finish();
rollback;
