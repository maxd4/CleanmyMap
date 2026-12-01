begin;
select plan(28);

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

select ok(
  not has_function_privilege('anon', 'private.normalize_brigade_verte_action_metadata(uuid[])', 'EXECUTE'),
  'anonymous callers cannot execute the metadata normalization helper'
);

select ok(
  not has_function_privilege('authenticated', 'private.normalize_brigade_verte_action_metadata(uuid[])', 'EXECUTE'),
  'authenticated callers cannot execute the metadata normalization helper'
);

select ok(
  not has_function_privilege('service_role', 'private.normalize_brigade_verte_action_metadata(uuid[])', 'EXECUTE'),
  'service callers cannot execute the metadata normalization helper'
);

select set_config('request.jwt.claims', '{"role":"service_role","sub":"synthetic-reconciliation-fixture"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
select is(auth.role(), 'service_role', 'synthetic server-owned action fixtures carry the service role context');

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

insert into public.actions (
  id, created_by_clerk_id, actor_name, action_date, location_label,
  waste_kg, cigarette_butts, volunteers_count, duration_minutes,
  status, action_phase, moderation_visibility, published_at, organizer_type,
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
  null,
  'unknown',
  '[cmm-meta]{"associationName":"La Brigade Verte Paris","fixtureMarker":"' || fixture.fixture_note || '"}'
    || E'\n[cmm-meta]{"associationName":"La Brigade Verte Paris"}'
    || E'\nSynthetic notes preserved.'
from cmm_brigade_verte_fixture_targets as fixture;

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

-- Model the real legacy-approved, unpublished historical actions: their
-- provenance is unknown, and statistical versions must remain immutable.
insert into public.action_statistical_versions (
  action_id, version_number, source_updated_at, publication_kind, status,
  action_phase, review_state, access_mode, moderation_visibility,
  data_provenance, action_date, location_label, waste_kg,
  cigarette_butts, volunteers_count, duration_minutes, notes
)
select action_id, 1, now(), 'legacy_approved_unpublished', 'approved',
  'post_action_complete', 'approved', 'public', 'visible',
  'unknown', action_date, 'Synthetic immutable projection', waste_kg,
  cigarette_butts, volunteers_count, 90, 'Historical statistical snapshot'
from cmm_brigade_verte_fixture_targets;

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
     and regexp_count(action.notes, '(?m)^\[cmm-meta\]') = 1
     and action.notes like '%Synthetic notes preserved.%'),
  5,
  'canonical metadata is merged while unrelated notes and metadata survive'
);

select is(
  (select count(*)::integer
   from public.actions as action
   join cmm_brigade_verte_fixture_targets as fixture on fixture.action_id = action.id
   join public.public_impact_action_contributions as contribution on contribution.action_id = action.id
   where action.created_by_clerk_id = 'synthetic-reconciliation-fixture'
     and action.actor_name = 'Synthetic fixture actor'
     and action.action_date = fixture.action_date
     and action.volunteers_count = fixture.volunteers_count
     and action.waste_kg is not distinct from fixture.waste_kg
     and action.cigarette_butts = fixture.cigarette_butts
     and action.status = 'approved'
     and action.action_phase = 'post_action_complete'
     and action.moderation_visibility = 'visible'
     and contribution.eligible_non_temporal
     and contribution.action_date = fixture.action_date
     and contribution.waste_kg = coalesce(fixture.waste_kg, 0)
     and contribution.cigarette_butts = fixture.cigarette_butts
     and contribution.participants_total = fixture.volunteers_count
     and contribution.duration_minutes = 90),
  5,
  'source measurements and their Public Impact projection remain unchanged'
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

select results_eq(
  $$select version.action_id::text, version.version_number::text,
      version.publication_kind::text, version.is_current::text,
      version.data_provenance::text, version.action_date::text,
      coalesce(version.waste_kg::text, '<NULL>'),
      version.cigarette_butts::text, version.volunteers_count::text
    from public.action_statistical_versions as version
    join cmm_brigade_verte_fixture_targets as fixture on fixture.action_id = version.action_id
    order by version.action_id, version.version_number$$,
  $$select action_id::text, '1', 'legacy_approved_unpublished', 'true',
      'unknown', action_date::text, coalesce(waste_kg::text, '<NULL>'),
      cigarette_butts::text, volunteers_count::text
    from cmm_brigade_verte_fixture_targets
    order by action_id$$,
  'all five legacy statistical snapshots remain unchanged and current'
);

update public.actions as action
set notes = '[cmm-meta]' || jsonb_build_object(
      'associationName', 'La Brigade Verte Paris',
      'historicalUniqueFixtureKey', 'preserve-' || fixture.fixture_note
    )::text || E'\n' || action.notes
from cmm_brigade_verte_fixture_targets as fixture
where fixture.action_id = action.id;

update public.actions
set notes = '[cmm-meta]' || jsonb_build_object(
      'fixtureMarker', 'conflicting-value'
    )::text || E'\n' || notes
where id = 'd0000000-0000-4000-8000-000000000005';

select throws_ok(
  $$select private.normalize_brigade_verte_action_metadata(array[
    'd0000000-0000-4000-8000-000000000001'::uuid,
    'd0000000-0000-4000-8000-000000000002'::uuid,
    'd0000000-0000-4000-8000-000000000003'::uuid,
    'd0000000-0000-4000-8000-000000000004'::uuid,
    'd0000000-0000-4000-8000-000000000005'::uuid
  ])$$,
  '23514',
  'brigade_verte_metadata_conflict:d0000000-0000-4000-8000-000000000005:fixtureMarker',
  'a contradictory historical metadata value aborts normalization'
);

select is(
  (select count(*)::integer
   from public.actions as action
   join cmm_brigade_verte_fixture_targets as fixture on fixture.action_id = action.id
   where (length(action.notes) - length(replace(action.notes, '[cmm-meta]', ''))) / 10
     = case when action.id = 'd0000000-0000-4000-8000-000000000005' then 3 else 2 end),
  5,
  'a conflicting batch leaves every source note unchanged'
);

update public.actions
set notes = regexp_replace(notes, '^\[cmm-meta\][^\r\n]*\r?\n?', '', '')
where id = 'd0000000-0000-4000-8000-000000000005';

select is(
  private.normalize_brigade_verte_action_metadata(array[
    'd0000000-0000-4000-8000-000000000001'::uuid,
    'd0000000-0000-4000-8000-000000000002'::uuid,
    'd0000000-0000-4000-8000-000000000003'::uuid,
    'd0000000-0000-4000-8000-000000000004'::uuid,
    'd0000000-0000-4000-8000-000000000005'::uuid
  ]),
  5,
  'normalization merges accepted aliases and preserves unique metadata keys'
);

select is(
  (select count(*)::integer
   from public.actions as action
   join cmm_brigade_verte_fixture_targets as fixture on fixture.action_id = action.id
   where (length(action.notes) - length(replace(action.notes, '[cmm-meta]', ''))) / 10 = 1
     and (regexp_match(action.notes, '(?m)^\[cmm-meta\]([^\r\n]*)'))[1]::jsonb ->> 'associationName' = 'Brigade Verte Paris'
     and (regexp_match(action.notes, '(?m)^\[cmm-meta\]([^\r\n]*)'))[1]::jsonb ->> 'collectorsCountProvenance' = 'historical_default_accepted'
     and (regexp_match(action.notes, '(?m)^\[cmm-meta\]([^\r\n]*)'))[1]::jsonb ->> 'historicalUniqueFixtureKey' = 'preserve-' || fixture.fixture_note
     and action.notes like '%Synthetic notes preserved.%'),
  5,
  'one canonical marker retains the union of metadata and original notes'
);

select is(
  private.normalize_brigade_verte_action_metadata(array[
    'd0000000-0000-4000-8000-000000000001'::uuid,
    'd0000000-0000-4000-8000-000000000002'::uuid,
    'd0000000-0000-4000-8000-000000000003'::uuid,
    'd0000000-0000-4000-8000-000000000004'::uuid,
    'd0000000-0000-4000-8000-000000000005'::uuid
  ]),
  0,
  'repeating metadata normalization is idempotent'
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
  ('d0000000-0000-4000-8000-000000000006', 'synthetic-reconciliation-fixture', 'Synthetic fixture actor', '2026-05-01', 'Synthetic conflict candidate', 1, 1, 2, 60, 'approved', 'post_action_complete', 'visible', 'test', '[cmm-meta]{"associationName":"Other Association"}' || E'\n[cmm-meta]{"associationName":"La Brigade Verte Paris"}'),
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
