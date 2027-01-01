begin;
select plan(11);

select ok(has_function_privilege('service_role', 'public.set_action_private_access_code(uuid,text,text)', 'EXECUTE'), 'only the service path can set short codes');
select ok(not has_function_privilege('authenticated', 'public.set_action_private_access_code(uuid,text,text)', 'EXECUTE'), 'authenticated SQL clients cannot set hashes directly');

create temp table private_code_fixture (kind text primary key, action_id uuid not null, code_hash text not null);
grant select, insert on private_code_fixture to service_role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"private-code-test"}', true);

insert into public.actions (id, created_by_clerk_id, action_date, event_start_time, location_label, status, action_phase, access_mode, moderation_visibility, review_state, volunteers_count)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'private-code-owner', current_date + 30, time '10:00', 'Private code fixture', 'pending', 'pre_action', 'invite_link', 'visible', 'pending', 1),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'private-code-owner', current_date + 30, time '10:00', 'Expired code fixture', 'pending', 'pre_action', 'invite_link', 'visible', 'pending', 1),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'private-code-owner', current_date + 30, time '10:00', 'Revoked code fixture', 'pending', 'pre_action', 'invite_link', 'visible', 'pending', 1);
insert into private_code_fixture values
  ('valid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', repeat('a',64)),
  ('expired', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', repeat('b',64)),
  ('revoked', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', repeat('c',64));

select public.create_action_invitation_link('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', repeat('d',64), 'private-code-owner');
select public.set_action_private_access_code('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', repeat('a',64), 'private-code-owner');
select public.set_action_private_access_code('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', repeat('b',64), 'private-code-owner');
select public.set_action_private_access_code('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', repeat('c',64), 'private-code-owner');
update public.action_invitation_links set access_code_expires_at = now() - interval '1 minute' where action_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
update public.action_invitation_links set access_code_revoked_at = now() where action_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';

select is((select token_hash from public.action_invitation_links where action_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'), repeat('d',64), 'adding a short code preserves the existing invitation link hash');
select is((select access_code_hash from public.action_invitation_links where action_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'), repeat('a',64), 'only the keyed fingerprint is persisted');
select is((select registration_status from public.request_private_action_registration('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'second-account', repeat('a',64))), 'confirmed', 'a valid private code directly confirms a second account');
select is((select registration_status from public.request_private_action_registration('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'second-account', repeat('a',64))), 'confirmed', 'replay is idempotently confirmed');
select is((select count(*)::integer from public.action_registrations where action_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1' and user_id = 'second-account'), 1, 'repeated code registration creates one record');
select throws_ok($$select * from public.request_private_action_registration('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'invalid-account', repeat('e',64))$$, 'P0001', 'private_registration_invitation_invalid', 'invalid codes do not register');
select throws_ok($$select * from public.request_private_action_registration('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'expired-account', repeat('b',64))$$, 'P0001', 'private_registration_invitation_invalid', 'expired codes do not register');
select throws_ok($$select * from public.request_private_action_registration('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'revoked-account', repeat('c',64))$$, 'P0001', 'private_registration_invitation_invalid', 'revoked codes do not register');

reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select isnt((select count(*)::integer from public.actions where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'), 1, 'private actions remain absent from anonymous action listings');
reset role;
select finish();
rollback;
