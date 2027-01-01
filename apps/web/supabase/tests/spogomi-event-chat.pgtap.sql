begin;
select plan(60);

select has_column('public', 'app_messages', 'spogomi_event_id', 'event id is stored on canonical chat messages');
select has_column('public', 'app_messages', 'spogomi_room', 'room is stored on canonical chat messages');
select has_index('public', 'app_messages', 'app_messages_spogomi_room_cursor_idx', 'event room history has a keyset index');
select ok((select not polpermissive from pg_catalog.pg_policy where polname = 'app_messages_exclude_unscoped_spogomi'), 'client policy restricts both event and legacy global SPOGOMI messages');
select function_privs_are('public', 'spogomi_chat_event_for_server', array['text','uuid'], 'service_role', array['EXECUTE'], 'service role can resolve one eligible event');
select function_privs_are('public', 'spogomi_chat_event_for_server', array['text','uuid'], 'anon', array[]::text[], 'anonymous cannot call the event RPC');
select function_privs_are('public', 'spogomi_chat_event_for_server', array['text','uuid'], 'authenticated', array[]::text[], 'authenticated cannot call the event RPC');
select function_privs_are('public', 'list_spogomi_chat_events_for_server', array['text','uuid'], 'service_role', array['EXECUTE'], 'service role can list eligible events');
select function_privs_are('public', 'list_spogomi_chat_events_for_server', array['text','uuid'], 'anon', array[]::text[], 'anonymous cannot call the event directory RPC');
select function_privs_are('public', 'read_spogomi_chat_room_for_server', array['text','uuid','text','timestamp with time zone','uuid','text'], 'authenticated', array[]::text[], 'authenticated cannot call the message read RPC');
select function_privs_are('public', 'send_spogomi_chat_message_for_server', array['text','uuid','text','text'], 'anon', array[]::text[], 'anonymous cannot call the message write RPC');
select function_privs_are('public', 'send_spogomi_chat_message_for_server', array['text','uuid','text','text'], 'authenticated', array[]::text[], 'authenticated cannot call the message write RPC');

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"service-role"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);

-- Fixture preparation uses the database owner so trigger dependencies do not
-- require broader direct table grants for service_role. API assertions below
-- continue to execute with the intended service_role or browser role.
reset role;
set local role postgres;

select lives_ok($$insert into public.actions (id, created_by_clerk_id, action_date, location_label, status, volunteers_count) values
  ('a1000000-0000-4000-8000-000000000001', 'chat-fixture-owner', current_date, 'Synthetic chat event one', 'pending', 1),
  ('a1000000-0000-4000-8000-000000000002', 'chat-fixture-owner', current_date, 'Synthetic chat event two', 'pending', 1),
  ('a1000000-0000-4000-8000-000000000003', 'chat-fixture-owner', current_date, 'Synthetic draft event', 'pending', 1),
  ('a1000000-0000-4000-8000-000000000004', 'chat-fixture-owner', current_date, 'Synthetic cancelled event', 'pending', 1),
  ('a1000000-0000-4000-8000-000000000005', 'chat-fixture-owner', current_date, 'Synthetic archived event', 'pending', 1)$$,
  'synthetic action fixture rows can be created'
);
select lives_ok($$insert into public.profiles (id, display_name, role_label) values
  ('chat-fixture-member', 'Chat fixture member', 'benevole'),
  ('chat-fixture-other', 'Chat fixture other', 'benevole'),
  ('chat-fixture-revoked', 'Chat fixture revoked', 'benevole'),
  ('chat-fixture-admin', 'Chat fixture admin', 'admin')
on conflict (id) do nothing$$,
  'synthetic chat profiles can be created'
);
select lives_ok($$insert into public.spogomi_events (id, action_id, created_by_clerk_id, name, location_label, mode, state, starts_at, regulation_version, public_visibility) values
  ('b1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'chat-fixture-owner', 'Chat event one', 'Paris', 'casual', 'registration_open', now(), 'chat-v1', 'published'),
  ('b1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000002', 'chat-fixture-owner', 'Chat event two', 'Lyon', 'casual', 'registration_open', now(), 'chat-v1', 'published'),
  ('b1000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000003', 'chat-fixture-owner', 'Chat draft event', 'Lyon', 'casual', 'draft', now(), 'chat-v1', 'private'),
  ('b1000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000004', 'chat-fixture-owner', 'Chat cancelled event', 'Lyon', 'casual', 'registration_open', now(), 'chat-v1', 'private'),
  ('b1000000-0000-4000-8000-000000000005', 'a1000000-0000-4000-8000-000000000005', 'chat-fixture-owner', 'Chat archived event', 'Lyon', 'casual', 'registration_open', now(), 'chat-v1', 'private')$$,
  'synthetic event rows can be created in states where participants may join'
);

set local role service_role;
select lives_ok($$select public.spogomi_ensure_parent_divisions(event_id, 'casual')
from unnest(array[
  'b1000000-0000-4000-8000-000000000001'::uuid,
  'b1000000-0000-4000-8000-000000000002'::uuid,
  'b1000000-0000-4000-8000-000000000003'::uuid,
  'b1000000-0000-4000-8000-000000000004'::uuid,
  'b1000000-0000-4000-8000-000000000005'::uuid
]) as fixture_events(event_id)$$,
  'synthetic event fixtures create their canonical casual divisions'
);
reset role;
set local role postgres;

select lives_ok($$insert into public.spogomi_participants (event_id, external_reference, display_name, registration_status, account_link_status, clerk_id) values
  ('b1000000-0000-4000-8000-000000000001', 'chat-e1-member', 'Member', 'registered', 'verified', 'chat-fixture-member'),
  ('b1000000-0000-4000-8000-000000000001', 'chat-e1-other', 'Other', 'registered', 'verified', 'chat-fixture-other'),
  ('b1000000-0000-4000-8000-000000000001', 'chat-e1-revoked', 'Revoked', 'registered', 'verified', 'chat-fixture-revoked'),
  ('b1000000-0000-4000-8000-000000000002', 'chat-e2-member', 'Member', 'registered', 'verified', 'chat-fixture-member'),
  ('b1000000-0000-4000-8000-000000000003', 'chat-draft-member', 'Member', 'registered', 'verified', 'chat-fixture-member'),
  ('b1000000-0000-4000-8000-000000000004', 'chat-cancelled-member', 'Member', 'registered', 'verified', 'chat-fixture-member'),
  ('b1000000-0000-4000-8000-000000000005', 'chat-archived-member', 'Member', 'registered', 'verified', 'chat-fixture-member'),
  ('b1000000-0000-4000-8000-000000000001', 'chat-e1-unlinked', 'Unlinked', 'registered', 'unlinked', null),
  ('b1000000-0000-4000-8000-000000000001', 'chat-e1-withdrawn', 'Withdrawn', 'withdrawn', 'unlinked', null)$$,
  'participant fixtures satisfy identity and event lifecycle constraints'
);

select lives_ok($$update public.spogomi_events
set state = case id
  when 'b1000000-0000-4000-8000-000000000002' then 'certified'
  when 'b1000000-0000-4000-8000-000000000004' then 'cancelled'
  when 'b1000000-0000-4000-8000-000000000005' then 'archived'
  else state
end
where id in (
  'b1000000-0000-4000-8000-000000000002',
  'b1000000-0000-4000-8000-000000000004',
  'b1000000-0000-4000-8000-000000000005'
)$$,
  'fixture events can transition to terminal states after membership setup'
);

set local role service_role;

select is(jsonb_array_length(public.list_spogomi_chat_events_for_server('chat-fixture-member', null)->'events'), 4, 'directory lists two active and two terminal read-only events but excludes drafts');
select is(public.spogomi_chat_event_for_server('chat-fixture-admin', 'b1000000-0000-4000-8000-000000000001'), null, 'admin has no implicit event access');
select is(public.spogomi_chat_event_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000003'), null, 'draft event is not visible');
select is(public.spogomi_chat_event_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001')->>'id', 'b1000000-0000-4000-8000-000000000001', 'verified registered participant can resolve exact event');
select is(public.send_spogomi_chat_message_for_server('chat-fixture-admin', 'b1000000-0000-4000-8000-000000000001', 'general', 'no role bypass'), null, 'admin without event membership cannot send');
select is(public.send_spogomi_chat_message_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000003', 'general', 'draft denied'), null, 'draft event cannot accept messages');
select is(public.send_spogomi_chat_message_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000004', 'general', 'cancelled denied'), null, 'cancelled event is read-only');
select is(public.send_spogomi_chat_message_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000005', 'general', 'archived denied'), null, 'archived event is read-only');
select is(public.send_spogomi_chat_message_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'all', 'invalid room'), null, 'unknown room is rejected');
select is(public.send_spogomi_chat_message_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'general', repeat('x', 2001)), null, 'message over 2000 characters is rejected');

select isnt(public.send_spogomi_chat_message_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'general', 'general text'), null, 'member can post to the general room');
select isnt(public.send_spogomi_chat_message_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'coordination', 'coordination text'), null, 'member can post to the coordination room');
select isnt(public.send_spogomi_chat_message_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'teams', 'teams text'), null, 'member can post to the teams room');
select isnt(public.send_spogomi_chat_message_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000002', 'general', 'second event text'), null, 'same member can post to second event without sharing scope');
select is(jsonb_array_length(public.read_spogomi_chat_room_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'general')->'messages'), 1, 'room read returns only its event and room');
select is(jsonb_array_length(public.read_spogomi_chat_room_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000002', 'general')->'messages'), 1, 'same room in another event has separate history');
select is(public.read_spogomi_chat_room_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'coordination')->'messages'->0->>'content', 'coordination text', 'coordination room only returns coordination messages');
select is(public.read_spogomi_chat_room_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'teams')->'messages'->0->>'content', 'teams text', 'teams room only returns teams messages');
select is(jsonb_array_length(public.read_spogomi_chat_room_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'general', null, null, 'general')->'messages'), 1, 'room search matches messages in the selected room');
select is(jsonb_array_length(public.read_spogomi_chat_room_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'general', null, null, 'second event')->'messages'), 0, 'room search does not leak messages from another event');
select is(jsonb_array_length(public.list_spogomi_chat_events_for_server('chat-fixture-other', null)->'events'), 1, 'second user sees only the event where they are verified and registered');
select is(public.spogomi_chat_event_for_server('chat-fixture-other', 'b1000000-0000-4000-8000-000000000002'), null, 'second user cannot resolve an event they did not join');
select is(public.read_spogomi_chat_room_for_server('chat-fixture-other', 'b1000000-0000-4000-8000-000000000002', 'general'), null, 'second user cannot read another event room');
select is(public.send_spogomi_chat_message_for_server('chat-fixture-other', 'b1000000-0000-4000-8000-000000000002', 'general', 'cross-event denied'), null, 'second user cannot post to another event room');
select isnt(public.send_spogomi_chat_message_for_server('chat-fixture-revoked', 'b1000000-0000-4000-8000-000000000001', 'general', 'before withdraw'), null, 'registered user can post before withdrawal');
reset role;
set local role postgres;
update public.spogomi_participants set registration_status = 'withdrawn' where external_reference = 'chat-e1-revoked';
set local role service_role;
select is(public.spogomi_chat_event_for_server('chat-fixture-revoked', 'b1000000-0000-4000-8000-000000000001'), null, 'withdrawal revokes event resolution');
select is(jsonb_array_length(public.list_spogomi_chat_events_for_server('chat-fixture-revoked', null)->'events'), 0, 'withdrawal removes event from directory');
select is(public.read_spogomi_chat_room_for_server('chat-fixture-revoked', 'b1000000-0000-4000-8000-000000000001', 'general'), null, 'withdrawal revokes room read access');
select is(public.send_spogomi_chat_message_for_server('chat-fixture-revoked', 'b1000000-0000-4000-8000-000000000001', 'general', 'after withdraw'), null, 'withdrawal revokes room write access');
select is(public.read_spogomi_chat_room_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'general', null, gen_random_uuid(), null), null, 'unpaired pagination cursor is rejected');
select is((select count(*) from public.app_messages where channel_type = 'spogomi_event'), 5::bigint, 'five event messages stored in existing app_messages only');

select throws_ok(
  $$insert into public.app_messages (sender_id, channel_type, spogomi_event_id, spogomi_room, content, message_kind) values ('chat-fixture-member', 'spogomi_event', 'b1000000-0000-4000-8000-000000000001', null, 'null room', 'message')$$,
  '23514', null,
  'CHECK constraint rejects spogomi_event message with NULL spogomi_room'
);
select throws_ok(
  $$insert into public.app_messages (sender_id, channel_type, spogomi_event_id, spogomi_room, content, message_kind) values ('chat-fixture-member', 'spogomi_event', 'b1000000-0000-4000-8000-000000000001', 'all', 'invalid room', 'message')$$,
  '23514', null,
  'CHECK constraint rejects spogomi_event message with invalid spogomi_room'
);
select throws_ok(
  $$insert into public.app_messages (sender_id, channel_type, spogomi_event_id, spogomi_room, topic_id, content, message_kind) values ('chat-fixture-member', 'spogomi_event', 'b1000000-0000-4000-8000-000000000001', 'general', 'relais_associatif', 'incompatible scope', 'message')$$,
  '23514', null,
  'CHECK constraint rejects spogomi_event message with non-null topic_id'
);

do $$
declare i int;
begin
  for i in 1..51 loop
    perform public.send_spogomi_chat_message_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'teams', 'paged-msg-' || i);
  end loop;
end;
$$;
select ok(
  (
    with p1 as (
      select public.read_spogomi_chat_room_for_server('chat-fixture-member', 'b1000000-0000-4000-8000-000000000001', 'teams') as res
    ),
    p2 as (
      select public.read_spogomi_chat_room_for_server(
        'chat-fixture-member',
        'b1000000-0000-4000-8000-000000000001',
        'teams',
        (res->'nextCursor'->>'createdAt')::timestamptz,
        (res->'nextCursor'->>'id')::uuid,
        null
      ) as res2
      from p1
    )
    select jsonb_array_length((select res->'messages' from p1)) = 50
      and (select res->'nextCursor' from p1) is not null
      and jsonb_array_length((select res2->'messages' from p2)) = 2
  ),
  'keyset pagination returns 50 messages with nextCursor then remaining 2 messages'
);

reset role;
alter table public.app_messages disable trigger reject_legacy_spogomi_chat_insert;
insert into public.app_messages (sender_id, channel_type, topic_id, content)
values ('chat-fixture-member', 'community', 'spogomi', 'historical global message retained');
alter table public.app_messages enable trigger reject_legacy_spogomi_chat_insert;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon","sub":"anonymous-chat-reader"}', true);
select set_config('request.jwt.claim.role', 'anon', true);
select throws_ok(
  $$select count(*) from public.app_messages where channel_type = 'spogomi_event'$$,
  '42501', null,
  'anonymous has no direct table read grant for event rooms'
);
select throws_ok($$insert into public.app_messages (sender_id, channel_type, spogomi_event_id, spogomi_room, content) values ('chat-fixture-member', 'spogomi_event', 'b1000000-0000-4000-8000-000000000001', 'general', 'direct')$$, '42501', null, 'anonymous direct event message insert is denied');
select throws_ok($$select public.list_spogomi_chat_events_for_server('chat-fixture-member', null)$$, '42501', null, 'anonymous cannot invoke event directory RPC');

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"chat-fixture-admin"}', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select is((select count(*) from public.app_messages where channel_type = 'spogomi_event'), 0::bigint, 'authenticated admin direct reads cannot bypass event membership');
select throws_ok($$insert into public.app_messages (sender_id, channel_type, topic_id, content) values ('chat-fixture-admin', 'community', 'spogomi', 'legacy write')$$, '42501', null, 'authenticated has no direct app_messages insert grant, including legacy SPOGOMI');
select is((select count(*) from public.app_messages where channel_type = 'community' and topic_id = 'spogomi'), 0::bigint, 'authenticated users cannot read historical global topic messages');

reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"service-role"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
select is((select count(*) from public.app_messages where channel_type = 'community' and topic_id = 'spogomi'), 1::bigint, 'historical global message remains stored without reassignment');

select * from finish();
rollback;
