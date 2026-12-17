begin;
select plan(21);

select function_privs_are('public', 'list_authorized_action_discussions', array['timestamp with time zone','uuid','integer'], 'anon', array[]::text[], 'anon cannot execute list_authorized_action_discussions');
select function_privs_are('public', 'list_authorized_action_discussions', array['timestamp with time zone','uuid','integer'], 'authenticated', array['EXECUTE'], 'authenticated can execute list_authorized_action_discussions');
select function_privs_are('public', 'list_admin_action_discussions', array['text','timestamp with time zone','uuid','integer'], 'anon', array[]::text[], 'anon cannot execute list_admin_action_discussions');
select function_privs_are('public', 'list_admin_action_discussions', array['text','timestamp with time zone','uuid','integer'], 'authenticated', array[]::text[], 'authenticated cannot execute list_admin_action_discussions');
select function_privs_are('public', 'list_admin_action_discussions', array['text','timestamp with time zone','uuid','integer'], 'service_role', array['EXECUTE'], 'service_role can execute list_admin_action_discussions');

reset role;
set local role postgres;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"act-disc-owner"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);

insert into public.profiles (id, display_name, role_label, active_role_label) values
  ('act-disc-owner', 'Owner', 'coordinateur', 'coordinateur'),
  ('act-disc-confirmed', 'Confirmed', 'benevole', 'benevole'),
  ('act-disc-pending', 'Pending', 'benevole', 'benevole'),
  ('act-disc-excluded', 'Excluded', 'benevole', 'benevole'),
  ('act-disc-withdrawn', 'Withdrawn', 'benevole', 'benevole'),
  ('act-disc-legacy-member', 'LegacyMember', 'benevole', 'benevole'),
  ('act-disc-phase-mismatch', 'PhaseMismatch', 'benevole', 'benevole'),
  ('act-disc-admin', 'Admin', 'admin', 'admin'),
  ('act-disc-max-excluded', 'MaxExcluded', 'max', 'max')
on conflict (id) do update set active_role_label = excluded.active_role_label;

insert into public.actions (
  id, created_by_clerk_id, actor_name, organizer_name, organizer_type, action_date, location_label,
  status, cancelled_at, cancelled_by_clerk_id, cancelled_from_status,
  published_at, moderation_visibility, access_mode, action_phase, volunteers_count, duration_minutes,
  preparation_data
) values
  (
    'd1000000-0000-4000-8000-000000000001', 'act-disc-owner', 'Owner', 'CleanAssoc', 'association',
    current_date - 5, 'Parc Monceau', 'cancelled', now() - interval '5 days', 'act-disc-owner', 'approved',
    now() - interval '6 days', 'visible', 'public',
    'post_action_complete', 12, 90, '{"actionTitle":"Nettoyage Monceau"}'::jsonb
  ),
  (
    'd1000000-0000-4000-8000-000000000002', 'act-disc-owner', 'Owner', 'CleanAssoc', 'association',
    current_date + 5, 'Canal Saint-Martin', 'approved', null, null, null,
    now() - interval '1 day', 'visible', 'invite_link',
    'post_action_complete', 8, 60, '{"actionTitle":"Collecte Canal"}'::jsonb
  ),
  (
    'd1000000-0000-4000-8000-000000000003', 'act-disc-owner', 'Owner', null, null,
    current_date + 10, 'Bercy', 'pending', null, null, null,
    now() - interval '1 day', 'visible', 'public',
    'pre_action', 0, 45, '{}'::jsonb
  );

insert into public.action_conversations (id, action_id, updated_at) values
  ('e1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', now() - interval '3 minutes'),
  ('e1000000-0000-4000-8000-000000000002', 'd1000000-0000-4000-8000-000000000002', now() - interval '2 minutes'),
  ('e1000000-0000-4000-8000-000000000003', 'd1000000-0000-4000-8000-000000000003', now() - interval '1 minute')
on conflict (action_id) do update set updated_at = excluded.updated_at;

insert into public.action_participants (action_id, user_id, participation_status) values
  ('d1000000-0000-4000-8000-000000000001', 'act-disc-confirmed', 'confirmed'),
  ('d1000000-0000-4000-8000-000000000002', 'act-disc-confirmed', 'confirmed'),
  ('d1000000-0000-4000-8000-000000000003', 'act-disc-phase-mismatch', 'confirmed'),
  ('d1000000-0000-4000-8000-000000000001', 'act-disc-pending', 'pending'),
  ('d1000000-0000-4000-8000-000000000001', 'act-disc-excluded', 'confirmed'),
  ('d1000000-0000-4000-8000-000000000001', 'act-disc-withdrawn', 'cancelled')
on conflict (action_id, user_id) do update set participation_status = excluded.participation_status;

insert into public.action_registrations (action_id, user_id, registration_status) values
  ('d1000000-0000-4000-8000-000000000003', 'act-disc-confirmed', 'confirmed'),
  ('d1000000-0000-4000-8000-000000000001', 'act-disc-phase-mismatch', 'confirmed')
on conflict (action_id, user_id) do update set registration_status = excluded.registration_status;

insert into public.action_conversation_members (conversation_id, user_id, access_source)
select c.id, 'act-disc-legacy-member', 'action_participant'
from public.action_conversations c
where c.action_id = 'd1000000-0000-4000-8000-000000000001'
on conflict (conversation_id, user_id) do nothing;

insert into public.action_conversation_exclusions (conversation_id, user_id, excluded_by_user_id, active)
select c.id, u.user_id, 'act-disc-owner', true
from public.action_conversations c
cross join (values ('act-disc-excluded'), ('act-disc-max-excluded')) as u(user_id)
where c.action_id = 'd1000000-0000-4000-8000-000000000001'
on conflict (conversation_id, user_id) do update set active = true;

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"act-disc-confirmed"}', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

-- Direct actions RLS must still hide cancelled & invitation actions from non-owner participant.
select is((select count(*) from public.actions where id in ('d1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000002')), 0::bigint, 'direct actions RLS still hides cancelled and invitation actions from non-owner participant');

-- Yet list_authorized_action_discussions projects all 3 authorized conversations including metadata.
select is(jsonb_array_length(public.list_authorized_action_discussions(null, null, 50)->'items'), 3, 'confirmed participant receives all 3 authorized discussions across both phases');
select is((select el->>'actionTitle' from jsonb_array_elements(public.list_authorized_action_discussions(null, null, 50)->'items') el where el->>'id' = 'd1000000-0000-4000-8000-000000000001'), 'Nettoyage Monceau', 'cancelled discussion preserves actionTitle');
select is((select el->>'associationName' from jsonb_array_elements(public.list_authorized_action_discussions(null, null, 50)->'items') el where el->>'id' = 'd1000000-0000-4000-8000-000000000001'), 'CleanAssoc', 'cancelled discussion preserves associationName');
select is((select (el->>'volunteersCount')::int from jsonb_array_elements(public.list_authorized_action_discussions(null, null, 50)->'items') el where el->>'id' = 'd1000000-0000-4000-8000-000000000001'), 12, 'cancelled discussion preserves volunteersCount');
select is((select (el->>'durationMinutes')::int from jsonb_array_elements(public.list_authorized_action_discussions(null, null, 50)->'items') el where el->>'id' = 'd1000000-0000-4000-8000-000000000001'), 90, 'cancelled discussion preserves durationMinutes');

-- Keyset pagination: limit 2 returns 2 items + nextCursor, page 2 returns remaining 1 item.
select ok(
  (
    with p1 as (select public.list_authorized_action_discussions(null, null, 2) as res),
    p2 as (
      select public.list_authorized_action_discussions(
        (res->'nextCursor'->>'updatedAt')::timestamptz,
        (res->'nextCursor'->>'id')::uuid,
        2
      ) as res2 from p1
    )
    select jsonb_array_length((select res->'items' from p1)) = 2
      and (select res->>'nextCursor' from p1) is not null
      and jsonb_array_length((select res2->'items' from p2)) = 1
      and (select res2->>'nextCursor' from p2) is null
  ),
  'keyset pagination returns 2 items then remaining 1 item without overlap'
);

-- Unpaired cursor returns NULL.
select is(public.list_authorized_action_discussions(now(), null, 50), null, 'unpaired keyset cursor returns NULL');

-- Pending, excluded, withdrawn, legacy member-only, and phase-mismatched participants receive 0 discussions.
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"act-disc-pending"}', true);
select is(jsonb_array_length(public.list_authorized_action_discussions(null, null, 50)->'items'), 0, 'pending participant is denied conversation access');

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"act-disc-excluded"}', true);
select is(jsonb_array_length(public.list_authorized_action_discussions(null, null, 50)->'items'), 0, 'excluded participant is denied conversation access');

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"act-disc-withdrawn"}', true);
select is(jsonb_array_length(public.list_authorized_action_discussions(null, null, 50)->'items'), 0, 'withdrawn participant is denied conversation access');

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"act-disc-legacy-member"}', true);
select is(jsonb_array_length(public.list_authorized_action_discussions(null, null, 50)->'items'), 0, 'standalone action_conversation_members row no longer grants access');

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"act-disc-phase-mismatch"}', true);
select is(jsonb_array_length(public.list_authorized_action_discussions(null, null, 50)->'items'), 0, 'phase-mismatched registration or participation does not grant access');

-- Stale/projected admin role in public.profiles NEVER grants direct authenticated SQL access (SECURITY-02).
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"act-disc-admin"}', true);
select is(jsonb_array_length(public.list_authorized_action_discussions(null, null, 50)->'items'), 0, 'projected profile admin role does not bypass authenticated discussion RLS');

-- Verified server-side admin/max boundary (service_role) sees available discussions, while exclusions still block max.
reset role;
set local role service_role;
select ok(jsonb_array_length(public.list_admin_action_discussions('act-disc-admin', null, null, 50)->'items') >= 3, 'server-verified admin RPC sees available action discussions');
select is((select count(*) from jsonb_array_elements(public.list_admin_action_discussions('act-disc-max-excluded', null, null, 50)->'items') el where el->>'id' = 'd1000000-0000-4000-8000-000000000001'), 0::bigint, 'active exclusion still overrides max role in server admin RPC');

select * from finish();
rollback;
