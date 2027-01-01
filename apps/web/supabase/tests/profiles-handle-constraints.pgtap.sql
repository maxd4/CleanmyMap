begin;

select plan(31);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"profiles-handle-test-setup"}', true);

insert into public.profiles (
  id, display_name, role_label, display_name_mode, metadata,
  leaderboard_public_opt_in, handle
)
values
  ('profiles-handle-owner-a', 'alice_2', 'benevole', 'pseudo', '{}'::jsonb, false, 'alice_2'),
  ('profiles-handle-owner-b', 'Bob Owner', 'benevole', 'full_name', '{}'::jsonb, false, 'bob_22'),
  ('profiles-handle-owner-c', 'frozen_3', 'benevole', 'pseudo', '{}'::jsonb, false, 'frozen_3'),
  ('profiles-handle-owner-d', 'New Member', 'benevole', 'pseudo', '{}'::jsonb, false, null);

select is(
  (select status from public.change_profile_handle('profiles-handle-owner-a', 'alice_2')),
  'unchanged'::text,
  'a same-handle save is a no-op'
);
select is(
  (select handle_changed_at from public.profiles where id = 'profiles-handle-owner-a'),
  null::timestamptz,
  'a no-op does not set the change timestamp'
);

select is(
  public.profile_handle_transition_expires_at('2024-01-31 10:15:00+00'::timestamptz),
  '2024-04-30 10:15:00+00'::timestamptz,
  'calendar expiry clamps the last day of a month in UTC'
);
select is(
  public.profile_handle_transition_expires_at('2024-02-29 10:15:00+00'::timestamptz),
  '2024-05-29 10:15:00+00'::timestamptz,
  'calendar expiry handles a leap-year date in UTC'
);

select lives_ok(
  $$select * from public.change_profile_handle('profiles-handle-owner-d', 'setup_user')$$,
  'initial handle setup is accepted without requiring an older identity'
);
select is(
  (select handle_changed_at from public.profiles where id = 'profiles-handle-owner-d'),
  null::timestamptz,
  'initial handle setup does not start the seven-day cooldown'
);
select throws_ok(
  $$insert into public.profiles (id, display_name, handle)
    values ('profiles-handle-reserved', 'Reserved', 'admin')$$,
  'PTH01', null,
  'initial handle setup rejects institutional reserved handles'
);

select lives_ok(
  $$select * from public.change_profile_handle('profiles-handle-owner-a', 'alice_new')$$,
  'the first effective handle change is accepted'
);
select is(
  (select previous_handle from public.profiles where id = 'profiles-handle-owner-a'),
  'alice_2'::text,
  'only the immediately previous handle is retained'
);
select is(
  (select display_name from public.profiles where id = 'profiles-handle-owner-a'),
  'alice_new'::text,
  'pseudo display name changes atomically with the handle'
);

insert into public.profiles (id, display_name, handle)
values ('profiles-handle-owner-a', 'alice_2', 'alice_2')
on conflict (id) do update
set display_name = excluded.display_name,
    handle = excluded.handle;
select is(
  (select handle from public.profiles where id = 'profiles-handle-owner-a'),
  'alice_new'::text,
  'a stale Clerk upsert cannot restore the prior handle'
);
select is(
  (select display_name from public.profiles where id = 'profiles-handle-owner-a'),
  'alice_new'::text,
  'a stale pseudo display-name upsert is repaired to the current handle'
);

select throws_ok(
  $$select * from public.change_profile_handle('profiles-handle-owner-a', 'alice_next')$$,
  'PTH03', null,
  'the seven-day cooldown rejects a second effective change'
);
select throws_ok(
  $$select * from public.change_profile_handle('profiles-handle-owner-b', 'alice_new')$$,
  'PTH02', null,
  'another profile cannot take an active handle'
);
select throws_ok(
  $$select * from public.change_profile_handle('profiles-handle-owner-b', 'alice_2')$$,
  'PTH02', null,
  'another profile cannot take a live previous-handle reservation'
);
select throws_ok(
  $$select * from public.change_profile_handle('profiles-handle-owner-b', 'admin')$$,
  'PTH01', null,
  'institutional reserved handles are rejected by the database boundary'
);

select set_config('cmm.profile_handle_mutation', 'change', true);
update public.profiles
set handle_changed_at = clock_timestamp() - interval '168 hours'
where id = 'profiles-handle-owner-a';
select set_config('cmm.profile_handle_mutation', '', true);
select lives_ok(
  $$select * from public.change_profile_handle('profiles-handle-owner-a', 'alice_2')$$,
  'a handle change is accepted at the exact 168-hour boundary, including the owner previous handle'
);
select is(
  (select previous_handle from public.profiles where id = 'profiles-handle-owner-a'),
  'alice_new'::text,
  'a new change replaces rather than accumulates the previous handle'
);

select lives_ok(
  $$select * from public.change_profile_handle('profiles-handle-owner-b', 'charlie_3')$$,
  'a first full-name-mode change is accepted'
);
select is(
  (select display_name from public.profiles where id = 'profiles-handle-owner-b'),
  'Bob Owner'::text,
  'a full-name display preference is preserved'
);

insert into public.account_erasure_requests (user_clerk_id, request_source)
values ('profiles-handle-owner-c', 'web');
select throws_ok(
  $$select * from public.change_profile_handle('profiles-handle-owner-c', 'frozen_next')$$,
  'PTH04', null,
  'an active account-erasure request blocks a handle change'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"profiles-handle-owner-a"}', true);
select throws_ok(
  $$update public.profiles set handle = 'direct_next' where id = 'profiles-handle-owner-a'$$,
  '42501', null,
  'authenticated direct UPDATE cannot change a handle'
);
select throws_ok(
  $$insert into public.profiles (id, display_name, handle)
    values ('profiles-handle-owner-d', 'Direct Owner', 'direct_new')$$,
  '42501', null,
  'authenticated INSERT cannot set a handle'
);
select throws_ok(
  $$insert into public.profiles (id, display_name, handle)
    values ('profiles-handle-owner-a', 'Direct Owner', 'direct_upsert')
    on conflict (id) do update set handle = excluded.handle$$,
  '42501', null,
  'authenticated UPSERT cannot change a handle'
);
select throws_ok(
  $$delete from public.profiles where id = 'profiles-handle-owner-a'$$,
  '42501', null,
  'authenticated owner cannot delete a profile and reset its handle lifecycle'
);
select is(
  (select handle from public.profiles where id = 'profiles-handle-owner-a'),
  'alice_2'::text,
  'a rejected owner delete preserves the current handle'
);
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"profiles-handle-test-setup"}', true);
select throws_ok(
  $$select * from public.change_profile_handle('profiles-handle-owner-d', 'alice_new')$$,
  'PTH02', null,
  'a rejected owner delete preserves the active previous-handle reservation'
);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"profiles-handle-test-setup"}', true);
update public.account_erasure_requests set state = 'frozen'
where user_clerk_id = 'profiles-handle-owner-c';
update public.account_erasure_requests set state = 'inventoried'
where user_clerk_id = 'profiles-handle-owner-c';
update public.account_erasure_requests set state = 'processing'
where user_clerk_id = 'profiles-handle-owner-c';
update public.account_erasure_requests set state = 'verifying'
where user_clerk_id = 'profiles-handle-owner-c';
select lives_ok(
  $$delete from public.profiles where id = 'profiles-handle-owner-c'$$,
  'service-managed erasure may delete the profile in its verifying state'
);
select is(
  (select count(*)::integer from public.profiles where id = 'profiles-handle-owner-c'),
  0,
  'service-managed erasure removes the profile after verification'
);

select set_config('cmm.profile_handle_mutation', 'change', true);
update public.profiles
set previous_handle = 'expired_3', previous_handle_expires_at = '2024-01-01 00:00:00+00'
where id = 'profiles-handle-owner-a';
select set_config('cmm.profile_handle_mutation', '', true);
select is(
  public.public_profile_previous_handle('profiles-handle-owner-a'),
  null::text,
  'an expired previous handle is not projected'
);
select is(
  public.profile_handle_transition_expires_at('2024-01-01 00:00:00+00'::timestamptz),
  '2024-04-01 00:00:00+00'::timestamptz,
  'the transition expiry is exactly three calendar months'
);

select * from finish();
rollback;
