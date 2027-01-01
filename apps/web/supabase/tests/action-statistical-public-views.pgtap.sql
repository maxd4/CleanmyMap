begin;

select plan(73);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"statistical-public-views-test"}', true);

select ok(
  not has_table_privilege('anon', 'public.action_map_statistical_source', 'select'),
  'anon has no direct SELECT privilege on the map statistical view'
);
select ok(
  not has_table_privilege('authenticated', 'public.action_map_statistical_source', 'select'),
  'authenticated has no direct SELECT privilege on the map statistical view'
);
select ok(
  not has_table_privilege('anon', 'public.action_pollution_score_reference_population', 'select'),
  'anon has no direct SELECT privilege on the pollution reference view'
);
select ok(
  not has_table_privilege('authenticated', 'public.action_pollution_score_reference_population', 'select'),
  'authenticated has no direct SELECT privilege on the pollution reference view'
);

create temp table pollution_reference_before as
select scope, waste_source_count, butts_source_count, eligible_action_count
from public.action_pollution_score_references_v2();
create temp table collection_reference_before as
select waste_per_collector, butts_per_collector, waste_source_count,
  butts_source_count, eligible_action_count, formula_version
from public.action_collection_reference_averages_v2();
-- The baseline is aggregate test data only. Grant its temporary table to the
-- simulated browser roles; never grant them access to the source tables/views.
grant select on pollution_reference_before to anon, authenticated;
grant select on collection_reference_before to anon, authenticated;

insert into public.actions (
  id, created_by_clerk_id, action_date, location_label, department_code,
  department_name, status, action_phase, moderation_visibility, access_mode,
  review_state, published_at, data_provenance, action_context, action_context_source,
  waste_kg, cigarette_butts, volunteers_count, children_count, adult_count,
  retired_count, duration_minutes, collectors_count, latitude, longitude, notes, preparation_data,
  derived_geometry_kind, derived_geometry_geojson, geometry_source, geometry_confidence
) values (
  '00000000-0000-0000-0000-000000000705', 'statistical-public-views-test',
  current_date - 1, 'Public statistical view', '75', 'Paris', 'approved',
  'post_action_complete', 'visible', 'public', 'approved',
  timezone('utc', now()), 'real', 'citizen', 'explicit', 20, 100, 10, 2, 7, 1, 30,
  2, 48.8566, 2.3522,
  E'Texte public de collecte\n[CMM-META]{"associationName":"Association publique","groupJoinEnabled":true,"placeType":"park","departureLocationLabel":"Départ public","routeStyle":"direct","routeAdjustmentMessage":"Passage public","submissionMode":"complete","wasteMeasurementMethod":"balance_au_sol","cigaretteButtsKg":1.2,"wasteBreakdown":{"recyclablesKg":2.5,"privateWaste":"private-breakdown"},"createdByClerkId":"private-notes-identity","organizerEmail":"private-organizer@example.test","logisticsNotes":"private-logistics","invite_link":"private-invite","hidden":"private-hidden","test":"private-test","internal":"private-internal"}',
   '{"geometryMethod":"gpx_import","routeTargetDistanceKm":1.5,"routeObservedDistanceKm":1.25,"observedCoverage":{"type":"MultiLineString","coordinates":[[[2.35,48.85,"private-coordinate-metadata"],[2.36,48.86,{"private":"private-coordinate-object"}], ["private-malformed-line"]]],"traceCount":1.5,"individualDistancesKm":[1.25,-2,"private-distance"],"sources":["gps_tracking","private-source"],"coverageVersion":"private-coverage-version","privateOrganizer":"private-preparation-organizer","internal":"private-preparation-internal"},"logisticsNotes":"private-preparation","preparationChecklist":"private-checklist","organizer":{"clerkId":"private-prep-identity","email":"private-organizer@example.test"}}'::jsonb,
  'polyline', '{"type":"LineString","coordinates":[[2.35,48.85],[2.36,48.86]]}', 'gpx_import', 1
);

insert into public.trash_spotter_spots (
  id, created_by_clerk_id, user_id, label, spot_type, latitude, longitude, status, notes
) values (
  '00000000-0000-0000-0000-000000000707', 'private-spot-identity', 'private-spot-user',
  'Public synthetic spot', 'spot', 48.857, 2.353, 'validated',
  E'Texte public du lieu\n[cmm-meta]{"associationName":"Association publique","organizerPhone":"private-organizer-phone","internal":"private-internal","invite_link":"private-invite","hidden":"private-hidden","test":"private-test"}'
);

select ok(
  (select notes like '%private-notes-identity%' and preparation_data::text like '%private-preparation%'
      and preparation_data -> 'observedCoverage' -> 'coordinates' = '[[[2.35,48.85],[2.36,48.86]]]'::jsonb
   from public.actions where id = '00000000-0000-0000-0000-000000000705'),
  'synthetic source fixture retains private notes while geometry triggers rebuild canonical coverage'
);
select ok(
  (select notes like '%private-organizer-phone%' and created_by_clerk_id = 'private-spot-identity'
    and user_id = 'private-spot-user'
   from public.trash_spotter_spots where id = '00000000-0000-0000-0000-000000000707'),
  'synthetic spot fixture contains private organizer and identity data before projection'
);

-- Cancellation is a terminal tombstone, so keep its exclusion check on a
-- dedicated approved action instead of reusing the statistical fixture.
insert into public.actions (
  id, created_by_clerk_id, action_date, location_label, status, action_phase,
  moderation_visibility, access_mode, review_state, published_at
, volunteers_count) values (
  '00000000-0000-0000-0000-000000000706', 'statistical-public-views-test',
  current_date - 1, 'Cancelled statistical view fixture', 'approved',
  'post_action_complete', 'visible', 'public', 'approved', timezone('utc', now())
, 1);

select is(
  (select count(*) from public.action_statistical_versions
   where action_id = '00000000-0000-0000-0000-000000000705'
     and is_current),
  1::bigint,
  'the public action owns one current validated statistical snapshot'
);

reset role;
set local role postgres;
select lives_ok(
  $$select public.public_action_map_observed_coverage(
      (select preparation_data -> 'observedCoverage' from public.actions
       where id = '00000000-0000-0000-0000-000000000705')
    )$$,
  'the SQL coverage projection handles malformed synthetic distance metadata'
);
select is(
  public.public_action_map_observed_coverage(
    '{"type":"MultiLineString","coordinates":[[[2.35,48.85,{"private":"nested-coordinate"}],[2.36,48.86,["private-array"]],["malformed-point"],{"private":"malformed-line"}]],"traceCount":1.5,"privateOrganizer":"private-value"}'::jsonb
  ),
  '{"type":"MultiLineString","coordinates":[[[2.35,48.85],[2.36,48.86]]],"coverageVersion":"observed-traces-v1"}'::jsonb,
  'the SQL coverage allowlist keeps numeric coordinate pairs and drops nested or malformed metadata'
);
select is(
  public.public_action_map_observed_coverage(
    '{"type":"MultiLineString","coordinates":{"private":"malformed-container"},"privateOrganizer":"private-value"}'::jsonb
  ),
  null::jsonb,
  'malformed coverage coordinates without valid lines are omitted from the public projection'
);
select lives_ok(
  $$select coalesce(sum(length(coalesce(public.public_action_map_notes(notes), ''))), 0)
      from (
        select notes from public.actions
        union all
        select notes from public.trash_spotter_spots
      ) as map_notes$$,
  'the SQL notes projection handles every seeded map row'
);
select lives_ok(
  $$select coalesce(sum(length(coalesce(public.public_action_map_preparation(preparation_data)::text, ''))), 0)
      from public.actions$$,
  'the SQL preparation projection handles every seeded action row'
);
select lives_ok(
  $$select coalesce(sum(length(coalesce(public.public_action_map_observed_coverage(preparation_data -> 'observedCoverage')::text, ''))), 0)
      from public.actions$$,
  'the SQL coverage projection handles every seeded action row'
);
create temp table collection_reference_with_fixture as
select waste_per_collector, butts_per_collector, waste_source_count,
  butts_source_count, eligible_action_count, formula_version
from public.action_collection_reference_averages_v2();
grant select on collection_reference_with_fixture to anon, authenticated;
set local role service_role;

set local role anon;
select throws_ok(
  $$select action_id from public.action_map_statistical_source limit 1$$,
  '42501', null,
  'anon cannot read the map statistical view directly'
);
select throws_ok(
  $$select scope from public.action_pollution_score_reference_population limit 1$$,
  '42501', null,
  'anon cannot read the pollution reference view directly'
);
select throws_ok(
  $$select action_id from public.action_statistical_versions limit 1$$,
  '42501', null,
  'anon cannot read raw statistical snapshots'
);
select is(
  (select formula_version from public.action_pollution_score_references_v2()
   where scope = 'global'),
  'pollution-score-references-v2'::text,
  'the public v2 pollution references expose the stable formula version'
);
select ok(
  exists (
    select 1 from public.actions_map_feed(
      null, null, null, null, 12, null, null, array['action'], null, 80
    ) where id = '00000000-0000-0000-0000-000000000705'
  ),
  'anon can use the filtered map RPC for the public action'
);
select ok(has_function_privilege('anon', 'public.actions_map_feed(double precision,double precision,double precision,double precision,integer,text,date,text[],text,integer)', 'execute'), 'anon retains public map RPC access');
select ok(not has_function_privilege('anon', 'public.public_action_map_notes(text)', 'execute'), 'anon cannot call the private notes projection helper');
select ok(not has_function_privilege('anon', 'public.public_action_map_observed_coverage(jsonb)', 'execute'), 'anon cannot call the private observed-coverage projection helper');
select ok(
  (select notes like '%Texte public de collecte%' and notes like '%"associationName": "Association publique"%'
    and notes like '%"groupJoinEnabled": true%' and notes like '%"routeStyle": "direct"%'
    and notes not like '%private-%' and notes not like '%organizerEmail%' and notes not like '%"internal"%'
    and notes not like '%"invite_link"%' and notes not like '%"hidden"%' and notes not like '%"test"%'
   from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  'anon RPC retains public text and allowlisted fields while excluding private metadata'
);
select ok(
  (select public_preparation_data = '{"geometryMethod":"gpx_import","routeTargetDistanceKm":1.5,"routeObservedDistanceKm":1.25}'::jsonb
     and public_preparation_data::text not like '%private-%'
   from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  'anon RPC retains allowlisted preparation fields and excludes private preparation metadata'
);
select is(
  (select observed_coverage -> 'coordinates' from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  '[[[2.35,48.85],[2.36,48.86]]]'::jsonb,
  'anon RPC retains only public numeric coordinate pairs'
);
select is(
  (select observed_coverage -> 'traceCount' from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  '1'::jsonb,
  'anon RPC returns the canonical integer trace count rebuilt from accepted geometry'
);
select is(
  (select observed_coverage -> 'individualDistancesKm' from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  '[1.25]'::jsonb,
  'anon RPC retains only non-negative numeric distances'
);
select is(
  (select observed_coverage -> 'sources' from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  '["gpx_import"]'::jsonb,
  'anon RPC retains allowlisted geometry sources'
);
select is(
  (select observed_coverage ->> 'coverageVersion' from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  'observed-traces-v1',
  'anon RPC forces the canonical coverage version'
);
select ok(
  (select observed_coverage::text not like '%private-%' from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  'anon RPC excludes nested private coverage metadata'
);
select ok(
  (select notes like '%Texte public du lieu%' and notes like '%Association publique%'
    and notes not like '%private-%' and notes not like '%organizerPhone%'
    and notes not like '%"internal"%' and notes not like '%"invite_link"%'
    and notes not like '%"hidden"%' and notes not like '%"test"%'
   from public.actions_map_feed(null, null, null, null, 12, null, null, array['spot'], null, 80)
   where id = '00000000-0000-0000-0000-000000000707'),
  'anon spot RPC retains public text while excluding private metadata'
);
select ok(
  (select eligible_action_count from public.action_pollution_score_references_v2()
   where scope = 'global') >
  (select eligible_action_count from pollution_reference_before where scope = 'global'),
  'anon can use the filtered pollution reference RPC'
);
select ok(
  (select eligible_action_count from public.action_collection_reference_averages_v2()) >
  (select eligible_action_count from collection_reference_before),
  'anon can call the current collection reference RPC directly'
);
select ok(
  has_function_privilege('authenticated', 'public.action_collection_reference_averages_v2()', 'execute'),
  'authenticated retains direct access to the aggregate collection reference'
);
select throws_ok(
  $$select action_id from public.action_map_statistical_source limit 1$$,
  '42501', null,
  'the map view remains closed after its public RPC is used'
);

set local role authenticated;
select throws_ok(
  $$select action_id from public.action_map_statistical_source limit 1$$,
  '42501', null,
  'authenticated cannot read the map statistical view directly'
);
select throws_ok(
  $$select scope from public.action_pollution_score_reference_population limit 1$$,
  '42501', null,
  'authenticated cannot read the pollution reference view directly'
);
select throws_ok(
  $$select action_id from public.action_statistical_versions limit 1$$,
  '42501', null,
  'authenticated cannot read raw statistical snapshots'
);
select ok(
  exists (
    select 1 from public.actions_map_feed(
      null, null, null, null, 12, null, null, array['action'], null, 80
    ) where id = '00000000-0000-0000-0000-000000000705'
  ),
  'authenticated can use the filtered map RPC'
);
select lives_ok(
  $$select * from public.action_collection_reference_averages_v2()$$,
  'authenticated can call the aggregate collection reference directly'
);
select lives_ok(
  $$select * from public.action_pollution_score_references_v2()$$,
  'authenticated can call the aggregate pollution reference directly'
);
select ok(has_function_privilege('authenticated', 'public.actions_map_feed(double precision,double precision,double precision,double precision,integer,text,date,text[],text,integer)', 'execute'), 'authenticated retains public map RPC access');
select ok(not has_function_privilege('authenticated', 'public.public_action_map_notes(text)', 'execute'), 'authenticated cannot call the private notes projection helper');
select ok(not has_function_privilege('authenticated', 'public.public_action_map_observed_coverage(jsonb)', 'execute'), 'authenticated cannot call the private observed-coverage projection helper');
select ok(
  (select notes like '%Texte public de collecte%' and notes not like '%private-%'
    and notes not like '%organizerEmail%' and notes not like '%"internal"%'
    and notes not like '%"invite_link"%' and notes not like '%"hidden"%' and notes not like '%"test"%'
   from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  'authenticated RPC excludes private action note metadata'
);
select is(
  (select observed_coverage -> 'coordinates' from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  '[[[2.35,48.85],[2.36,48.86]]]'::jsonb,
  'authenticated RPC retains only public numeric coordinate pairs'
);
select is(
  (select observed_coverage -> 'traceCount' from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  '1'::jsonb,
  'authenticated RPC returns the canonical integer trace count rebuilt from accepted geometry'
);
select is(
  (select observed_coverage -> 'individualDistancesKm' from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  '[1.25]'::jsonb,
  'authenticated RPC retains only non-negative numeric distances'
);
select is(
  (select observed_coverage -> 'sources' from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  '["gpx_import"]'::jsonb,
  'authenticated RPC retains allowlisted geometry sources'
);
select is(
  (select observed_coverage ->> 'coverageVersion' from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  'observed-traces-v1',
  'authenticated RPC forces the canonical coverage version'
);
select ok(
  (select observed_coverage::text not like '%private-%' from public.actions_map_feed(null, null, null, null, 12, null, null, array['action'], null, 80)
   where id = '00000000-0000-0000-0000-000000000705'),
  'authenticated RPC excludes nested private coverage metadata'
);
select ok(
  (select notes like '%Texte public du lieu%' and notes not like '%private-%'
    and notes not like '%organizerPhone%' and notes not like '%"internal"%'
    and notes not like '%"invite_link"%' and notes not like '%"hidden"%' and notes not like '%"test"%'
   from public.actions_map_feed(null, null, null, null, 12, null, null, array['spot'], null, 80)
   where id = '00000000-0000-0000-0000-000000000707'),
  'authenticated RPC excludes private spot note metadata'
);

set local role service_role;
update public.actions
set moderation_visibility = 'hidden'
where id = '00000000-0000-0000-0000-000000000705';

set local role anon;
select ok(
  not exists (
    select 1 from public.actions_map_feed(
      null, null, null, null, 12, null, null, array['action'], null, 80
    ) where id = '00000000-0000-0000-0000-000000000705'
  ),
  'hidden actions are excluded from the map RPC'
);
select is(
  (select eligible_action_count from public.action_pollution_score_references_v2()
   where scope = 'global'),
  (select eligible_action_count from pollution_reference_before where scope = 'global'),
  'hidden actions are excluded from pollution references without deleting snapshots'
);
select is(
  (select eligible_action_count from public.action_collection_reference_averages_v2()),
  (select eligible_action_count from collection_reference_before),
  'hidden actions are excluded from collection references without deleting snapshots'
);

set local role service_role;
update public.actions
set moderation_visibility = 'visible', access_mode = 'invite_link'
where id = '00000000-0000-0000-0000-000000000705';
set local role anon;
select ok(
  not exists (
    select 1 from public.actions_map_feed(
      null, null, null, null, 12, null, null, array['action'], null, 80
    ) where id = '00000000-0000-0000-0000-000000000705'
  ),
  'invite-link actions are excluded from the map RPC'
);
select is(
  (select eligible_action_count from public.action_pollution_score_references_v2()
   where scope = 'global'),
  (select eligible_action_count from pollution_reference_before where scope = 'global'),
  'invite-link actions are excluded from pollution references'
);
select is(
  (select eligible_action_count from public.action_collection_reference_averages_v2()),
  (select eligible_action_count from collection_reference_before),
  'invite-link actions are excluded from collection references'
);

set local role service_role;
update public.actions
set access_mode = 'public', status = 'rejected', review_state = 'rejected'
where id = '00000000-0000-0000-0000-000000000705';
set local role anon;
select ok(
  not exists (
    select 1 from public.actions_map_feed(
      null, null, null, null, 12, null, null, array['action'], null, 80
    ) where id = '00000000-0000-0000-0000-000000000705'
  ),
  'rejected actions are excluded from the map RPC'
);
select is(
  (select eligible_action_count from public.action_pollution_score_references_v2()
   where scope = 'global'),
  (select eligible_action_count from pollution_reference_before where scope = 'global'),
  'rejected actions are excluded from pollution references'
);
select is(
  (select eligible_action_count from public.action_collection_reference_averages_v2()),
  (select eligible_action_count from collection_reference_before),
  'rejected actions are excluded from collection references'
);

set local role service_role;
update public.actions
set status = 'cancelled', review_state = 'approved',
    cancelled_at = timezone('utc', now()),
    cancelled_by_clerk_id = 'statistical-public-views-test',
    cancellation_reason = 'other',
    cancelled_from_status = 'approved'
where id = '00000000-0000-0000-0000-000000000706';
set local role anon;
select ok(
  not exists (
    select 1 from public.actions_map_feed(
      null, null, null, null, 12, null, null, array['action'], null, 80
    ) where id = '00000000-0000-0000-0000-000000000706'
  ),
  'cancelled actions are excluded from the map RPC'
);

set local role service_role;
update public.actions
set status = 'pending', action_phase = 'post_action_draft', review_state = 'draft',
    published_at = null, waste_kg = 999, cigarette_butts = 9999,
    volunteers_count = 1, children_count = null, adult_count = null,
    retired_count = null, duration_minutes = 999, collectors_count = 1,
    moderation_visibility = 'visible', access_mode = 'public'
where id = '00000000-0000-0000-0000-000000000705';
set local role service_role;
select ok(
  (select waste_kg = 20 and collectors_count = 2 from public.action_statistical_versions
   where action_id = '00000000-0000-0000-0000-000000000705' and is_current),
  'a pending edit leaves the published quantity and collector denominator unchanged'
);
set local role anon;
select is(
  (select eligible_action_count from public.action_pollution_score_references_v2()
   where scope = 'global'),
  (select eligible_action_count from pollution_reference_before where scope = 'global') + 1,
  'a pending edit keeps the previous published measurement in references'
);
select is(
  (select waste_per_collector from public.action_collection_reference_averages_v2()),
  (select waste_per_collector from collection_reference_with_fixture),
  'pending edits cannot replace the published quantity in collector references'
);

set local role service_role;
update public.actions
set status = 'approved', action_phase = 'post_action_complete', review_state = 'approved',
    published_at = timezone('utc', now()), data_provenance = 'real',
    action_context = 'citizen', waste_kg = 20, cigarette_butts = 100,
    volunteers_count = 10, children_count = 2, adult_count = 7,
    retired_count = 1, duration_minutes = 30
where id = '00000000-0000-0000-0000-000000000705';
select is(
  (select count(*) from public.action_statistical_versions
   where action_id = '00000000-0000-0000-0000-000000000705' and is_current),
  1::bigint,
  'rehabilitation leaves exactly one authoritative statistical snapshot'
);
select is(
  (select count(*) from public.action_statistical_versions
   where action_id = '00000000-0000-0000-0000-000000000705'),
  3::bigint,
  'rehabilitation records normalized preparation and the changed collector denominator in a new snapshot'
);

set local role anon;
select ok(
  exists (
    select 1 from public.actions_map_feed(
      null, null, null, null, 12, null, null, array['action'], null, 80
    ) where id = '00000000-0000-0000-0000-000000000705'
  ),
  'the rehabilitated action returns to the filtered map RPC'
);
select ok(
  (select eligible_action_count from public.action_pollution_score_references_v2()
   where scope = 'global') >
  (select eligible_action_count from pollution_reference_before where scope = 'global'),
  'the rehabilitated action returns to pollution references'
);

set local role service_role;
update public.actions
set data_provenance = 'test'
where id = '00000000-0000-0000-0000-000000000705';
set local role anon;
select ok(
  not exists (
    select 1 from public.actions_map_feed(
      null, null, null, null, 12, null, null, array['action'], null, 80
    ) where id = '00000000-0000-0000-0000-000000000705'
  ),
  'test provenance is excluded from the map RPC even after publication'
);
select is(
  (select eligible_action_count from public.action_pollution_score_references_v2()
   where scope = 'global'),
  (select eligible_action_count from pollution_reference_before where scope = 'global'),
  'test provenance is excluded from pollution references'
);
select is(
  (select eligible_action_count from public.action_collection_reference_averages_v2()),
  (select eligible_action_count from collection_reference_before),
  'test provenance is excluded from collection references'
);
set local role service_role;
select is(
  (select count(*) from public.action_statistical_versions
   where action_id = '00000000-0000-0000-0000-000000000705' and is_current),
  1::bigint,
  'revocation preserves one authoritative current snapshot'
);
select is(
  (select count(*) from public.action_statistical_versions
   where action_id = '00000000-0000-0000-0000-000000000705'),
  3::bigint,
  'revocation preserves the original, geometry-normalized and rehabilitated historical snapshots'
);

select * from finish();
rollback;
