begin;

select plan(11);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"profiles-handle-test-setup"}', true);

insert into public.profiles (
  id,
  display_name,
  role_label,
  display_name_mode,
  metadata,
  leaderboard_public_opt_in,
  handle
)
values
  ('profiles-handle-owner-a', 'Handle Owner A', 'benevole', 'full_name', '{}'::jsonb, false, null),
  ('profiles-handle-owner-b', 'Handle Owner B', 'benevole', 'full_name', '{}'::jsonb, false, null);

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"profiles-handle-owner-a"}', true);

select lives_ok(
  $$update public.profiles set handle = 'alice_2' where id = 'profiles-handle-owner-a'$$,
  'authenticated owner can write a valid ASCII handle directly'
);
select throws_ok(
  $$update public.profiles set handle = 'Élodie' where id = 'profiles-handle-owner-a'$$,
  '23514', null,
  'authenticated direct write rejects non-ASCII handles'
);
select throws_ok(
  $$update public.profiles set handle = repeat('a', 31) where id = 'profiles-handle-owner-a'$$,
  '23514', null,
  'authenticated direct write rejects handles longer than 30 characters'
);
select throws_ok(
  $$update public.profiles set handle = 'admin' where id = 'profiles-handle-owner-a'$$,
  '23514', null,
  'authenticated direct write rejects a reserved pseudonym'
);
select throws_ok(
  $$update public.profiles set handle = '_alice' where id = 'profiles-handle-owner-a'$$,
  '23514', null,
  'authenticated direct write rejects a boundary separator'
);
select throws_ok(
  $$update public.profiles set handle = 'alice__2' where id = 'profiles-handle-owner-a'$$,
  '23514', null,
  'authenticated direct write rejects repeated separators'
);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"profiles-handle-owner-b"}', true);
select throws_ok(
  $$update public.profiles set handle = 'alice_2' where id = 'profiles-handle-owner-b'$$,
  '23505', null,
  'the unique index rejects another profile claiming an existing handle'
);

reset role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"profiles-handle-test-verify"}', true);
select is(
  (select handle from public.profiles where id = 'profiles-handle-owner-a'),
  'alice_2'::text,
  'rejected writes leave the owner handle unchanged'
);
select is(
  (select handle from public.profiles where id = 'profiles-handle-owner-b'),
  null::text,
  'a rejected duplicate leaves the second profile unchanged'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"profiles-handle-owner-c"}', true);
select lives_ok(
  $$insert into public.profiles (id, display_name, role_label, display_name_mode, metadata, leaderboard_public_opt_in, handle)
    values ('profiles-handle-owner-c', 'Handle Owner C', 'benevole', 'full_name', '{}'::jsonb, false, 'charlie_3')$$,
  'authenticated owner can insert a profile with a valid handle directly'
);

reset role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"profiles-handle-test-verify"}', true);
select is(
  (select handle from public.profiles where id = 'profiles-handle-owner-c'),
  'charlie_3'::text,
  'valid direct insert persists for its authenticated owner'
);

select * from finish();
rollback;
