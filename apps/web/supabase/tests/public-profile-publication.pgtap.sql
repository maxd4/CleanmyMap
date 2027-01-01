begin;
select plan(8);

select ok(has_function_privilege('service_role', 'public.read_public_member_profile_v2(text, integer)', 'EXECUTE'), 'service_role can read the bounded public profile projection');
select ok(not has_function_privilege('anon', 'public.read_public_member_profile_v2(text, integer)', 'EXECUTE'), 'anonymous clients cannot call the profile projection directly');
select ok(not has_function_privilege('authenticated', 'public.read_public_member_profile_v2(text, integer)', 'EXECUTE'), 'authenticated clients cannot call the profile projection directly');

select set_config('request.jwt.claims', '{"role":"service_role","sub":"cc006-profile-fixture"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
set local role service_role;

insert into public.profiles(id, display_name, role_label, display_name_mode, handle)
values ('cc006-public-profile-member', 'CC006 member', 'benevole', 'pseudo', 'cc006_member')
on conflict (id) do nothing;
insert into public.profile_publication_preferences(user_id, page_enabled, share_activity)
values ('cc006-public-profile-member', true, true)
on conflict (user_id) do update set page_enabled = true, share_activity = true;

insert into public.actions(
  id, created_by_clerk_id, action_date, location_label, status, action_phase,
  published_at, event_start_at, event_start_time, access_mode, moderation_visibility,
  volunteers_count, type
)
values
  ('00000000-0000-4000-8000-000000000901', 'cc006-owner', current_date - 1, 'Public fixture', 'approved', 'post_action_complete', now() - interval '1 day', now() - interval '1 day', '09:00', 'public', 'visible', 1, 'cleanup'),
  ('00000000-0000-4000-8000-000000000902', 'cc006-owner', current_date - 2, 'Private fixture', 'approved', 'post_action_complete', now() - interval '2 days', now() - interval '2 days', '09:00', 'private', 'visible', 1, 'private_cleanup'),
  ('00000000-0000-4000-8000-000000000903', 'cc006-owner', current_date - 3, 'Revoked fixture', 'approved', 'post_action_complete', now() - interval '3 days', now() - interval '3 days', '09:00', 'public', 'visible', 1, 'revoked_cleanup'),
  ('00000000-0000-4000-8000-000000000904', 'cc006-owner', current_date - 4, 'Ineligible fixture', 'approved', 'post_action_complete', now() - interval '4 days', now() - interval '4 days', '09:00', 'public', 'visible', 1, 'ineligible_cleanup'),
  ('00000000-0000-4000-8000-000000000905', 'cc006-owner', current_date - 5, 'Cancelled fixture', 'approved', 'post_action_complete', now() - interval '5 days', now() - interval '5 days', '09:00', 'public', 'visible', 1, 'cancelled_cleanup'),
  ('00000000-0000-4000-8000-000000000906', 'cc006-owner', current_date - 6, 'No consent fixture', 'approved', 'post_action_complete', now() - interval '6 days', now() - interval '6 days', '09:00', 'public', 'visible', 1, 'no_consent_cleanup'),
  ('00000000-0000-4000-8000-000000000907', 'cc006-owner', current_date - 7, 'Pending fixture', 'approved', 'post_action_complete', now() - interval '7 days', now() - interval '7 days', '09:00', 'public', 'visible', 1, 'pending_cleanup');
update public.actions set cancelled_at = now() where id = '00000000-0000-4000-8000-000000000905';
insert into public.action_participants(action_id, user_id, participation_status)
values
  ('00000000-0000-4000-8000-000000000901', 'cc006-public-profile-member', 'confirmed'),
  ('00000000-0000-4000-8000-000000000902', 'cc006-public-profile-member', 'confirmed'),
  ('00000000-0000-4000-8000-000000000903', 'cc006-public-profile-member', 'confirmed'),
  ('00000000-0000-4000-8000-000000000904', 'cc006-public-profile-member', 'confirmed'),
  ('00000000-0000-4000-8000-000000000905', 'cc006-public-profile-member', 'confirmed'),
  ('00000000-0000-4000-8000-000000000906', 'cc006-public-profile-member', 'confirmed'),
  ('00000000-0000-4000-8000-000000000907', 'cc006-public-profile-member', 'pending');
insert into public.action_participant_visibility_consents(action_id, user_id, consented_at, age_eligible, revoked_at)
values
  ('00000000-0000-4000-8000-000000000901', 'cc006-public-profile-member', now(), true, null),
  ('00000000-0000-4000-8000-000000000902', 'cc006-public-profile-member', now(), true, null),
  ('00000000-0000-4000-8000-000000000903', 'cc006-public-profile-member', now(), true, now()),
  ('00000000-0000-4000-8000-000000000904', 'cc006-public-profile-member', now(), false, null),
  ('00000000-0000-4000-8000-000000000905', 'cc006-public-profile-member', now(), true, null),
  ('00000000-0000-4000-8000-000000000907', 'cc006-public-profile-member', now(), true, null);
reset role;

select is(
  (select activity_confirmed_actions from public.read_public_member_profile_v2('cc006_member', 0)),
  1,
  'only the active consented public completed action is counted'
);
select is(
  (select activity_actions from public.read_public_member_profile_v2('cc006_member', 0)),
  jsonb_build_array(jsonb_build_object('date', current_date - 1, 'type', 'cleanup')),
  'the list returns minimal action facts after filtering private, revoked, and age-ineligible rows'
);
select is(
  (select activity_actions from public.read_public_member_profile_v2('cc006_member', 101)),
  '[]'::jsonb,
  'page input is clamped beyond the maximum page'
);
select is(
  (select activity_actions_has_more from public.read_public_member_profile_v2('cc006_member', 0)),
  false,
  'the last page has no continuation marker'
);
select is(
  (select gamification_level from public.read_public_member_profile_v2('cc006_member', 0)),
  null::integer,
  'gamification stays absent when its independent choice is disabled'
);
select * from finish();
rollback;
