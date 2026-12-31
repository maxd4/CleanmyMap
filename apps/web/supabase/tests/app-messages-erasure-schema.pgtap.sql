begin;

select plan(15);

select ok(
  not (select attnotnull from pg_attribute where attrelid = 'public.app_messages'::regclass and attname = 'sender_id'),
  'sender_id is nullable for a qualified anonymized author'
);
select ok(
  (select confdeltype = 'n' from pg_constraint where conrelid = 'public.app_messages'::regclass and conname = 'app_messages_sender_id_fkey'),
  'sender_id uses ON DELETE SET NULL'
);
select has_column('public', 'app_messages', 'sender_deleted_at', 'sender deletion timestamp is stored');
select has_column('public', 'app_messages', 'deleted_sender_label', 'the frozen deleted-sender label is stored');
select has_column('public', 'app_messages', 'deleted_sender_thread_id', 'anonymized DM threads keep a non-profile conversation key');
select ok(
  (select contype = 'c' and convalidated from pg_constraint where conrelid = 'public.app_messages'::regclass and conname = 'app_messages_sender_anonymization_check'),
  'a null sender must have a validated deletion-timestamp check'
);
select ok(
  (select contype = 'c' and convalidated from pg_constraint where conrelid = 'public.app_messages'::regclass and conname = 'app_messages_deleted_sender_label_length_check'),
  'deleted-sender labels are bounded by a validated check'
);
select ok(
  (select not polpermissive from pg_policy where polrelid = 'public.app_messages'::regclass and polname = 'app_messages_exclude_unscoped_spogomi'),
  'the shared channel exclusion remains restrictive and cannot grant DM reads'
);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"chat-erasure-fixture"}', true);

insert into public.profiles (id, display_name, role_label)
values
  ('chat-erasure-sender-a', 'Synthetic Sender A', 'benevole'),
  ('chat-erasure-recipient-b', 'Synthetic Recipient B', 'benevole'),
  ('chat-erasure-outsider-c', 'Synthetic Outsider C', 'benevole');

insert into public.app_messages (id, sender_id, recipient_id, channel_type, content, created_at)
values
  ('ca000000-0000-4000-8000-000000000001', 'chat-erasure-sender-a', 'chat-erasure-recipient-b', 'dm', 'Message entrant synthétique', '2026-12-30T10:00:00Z'),
  ('ca000000-0000-4000-8000-000000000002', 'chat-erasure-recipient-b', 'chat-erasure-sender-a', 'dm', 'Message sortant synthétique', '2026-12-30T10:01:00Z');

update public.app_messages
set sender_id = null,
    sender_deleted_at = '2026-12-31T12:00:00Z',
    deleted_sender_label = 'Utilisateur supprimé le 31/12/2026',
    deleted_sender_thread_id = 'ca000000-0000-4000-8000-000000000099'
where id = 'ca000000-0000-4000-8000-000000000001';

update public.app_messages
set deleted_sender_label = 'Utilisateur supprimé le 31/12/2026',
    deleted_sender_thread_id = 'ca000000-0000-4000-8000-000000000099'
where id = 'ca000000-0000-4000-8000-000000000002';

delete from public.profiles where id = 'chat-erasure-sender-a';

select is(
  (select count(*)::integer from public.app_messages where id in ('ca000000-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000002')),
  2,
  'both DM messages remain after the synthetic sender profile is removed'
);
select ok(
  (select sender_id is null and sender_deleted_at = '2026-12-31T12:00:00Z'::timestamptz and deleted_sender_label = 'Utilisateur supprimé le 31/12/2026' from public.app_messages where id = 'ca000000-0000-4000-8000-000000000001'),
  'the deleted sender is represented only by the qualified label and timestamp'
);
select ok(
  (select recipient_id is null from public.app_messages where id = 'ca000000-0000-4000-8000-000000000002'),
  'the surviving sender message retains its row when the deleted recipient FK is set null'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"chat-erasure-recipient-b"}', true);
select is(
  (select count(*)::integer from public.app_messages where deleted_sender_thread_id = 'ca000000-0000-4000-8000-000000000099'),
  2,
  'the surviving DM participant can read both anonymized thread messages'
);
select is(
  (select array_agg(content order by created_at, id) from public.app_messages where deleted_sender_thread_id = 'ca000000-0000-4000-8000-000000000099'),
  array['Message entrant synthétique', 'Message sortant synthétique']::text[],
  'the surviving participant sees the original message order and bodies'
);

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"chat-erasure-outsider-c"}', true);
select is(
  (select count(*)::integer from public.app_messages where deleted_sender_thread_id = 'ca000000-0000-4000-8000-000000000099'),
  0,
  'an unrelated authenticated account cannot read either anonymized DM message'
);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"chat-erasure-fixture"}', true);
select throws_ok(
  $$insert into public.app_messages (id, sender_id, sender_deleted_at, deleted_sender_label, recipient_id, channel_type, content)
    values ('ca000000-0000-4000-8000-000000000003', null, null, null, 'chat-erasure-recipient-b', 'dm', 'unqualified orphan')$$,
  '23514',
  null,
  'a DM row cannot be inserted without sender identity or deletion timestamp'
);

select * from finish();
rollback;
