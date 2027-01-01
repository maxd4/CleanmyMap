-- PostgreSQL-only proof for atomic Storage reservation capacity.
begin;
create extension if not exists dblink with schema extensions;
set local search_path = public, extensions, pg_catalog, pg_temp;
select plan(11);

select ok(
  (select prosecdef = false and proconfig @> array['search_path=public']
     from pg_proc where oid = 'public.enforce_signalement_media_ready_limit()'::regprocedure),
  'the signalement media guard remains SECURITY INVOKER with a pinned search path'
);
select ok(not has_table_privilege('anon', 'public.signalement_media', 'INSERT'),
  'anonymous callers cannot insert signalement media rows directly');
select ok(not has_table_privilege('authenticated', 'public.signalement_media', 'INSERT'),
  'authenticated callers cannot bypass server-side upload intents');

select set_config('request.jwt.claims', '{"role":"service_role","sub":"signalement-media-quota-proof"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
create temporary table signalement_media_quota_fixture(kind text primary key, signalement_id uuid not null);
insert into public.trash_spotter_spots(id, created_by_clerk_id, user_id, label)
values
  ('71000000-0000-4000-8000-000000000001', 'signalement-quota-owner', 'signalement-quota-owner', 'quota sequential fixture'),
  ('71000000-0000-4000-8000-000000000002', 'signalement-quota-owner', 'signalement-quota-owner', 'quota concurrent fixture');
insert into signalement_media_quota_fixture values
  ('sequential', '71000000-0000-4000-8000-000000000001'),
  ('concurrent', '71000000-0000-4000-8000-000000000002');

insert into public.signalement_media(id, signalement_id, created_by_clerk_id, client_upload_id, storage_path,
  original_name, mime_type, size_bytes, upload_state)
select ('72000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, f.signalement_id,
  'signalement-quota-owner', 'sequential-' || i,
  f.signalement_id::text || '/' || ('72000000-0000-4000-8000-' || lpad(i::text, 12, '0')) || '.jpg',
  'proof.jpg', 'image/jpeg', 1024, 'pending'
from signalement_media_quota_fixture f cross join generate_series(1, 3) i
where f.kind = 'sequential';
select is((select count(*)::integer from public.signalement_media where signalement_id = '71000000-0000-4000-8000-000000000001'),
  3, 'three pending reservations are accepted');
select throws_ok($$insert into public.signalement_media(signalement_id, created_by_clerk_id, client_upload_id, storage_path, original_name, mime_type, size_bytes, upload_state)
  values ('71000000-0000-4000-8000-000000000001', 'signalement-quota-owner', 'sequential-fourth', '71000000-0000-4000-8000-000000000001/74000000-0000-4000-8000-000000000004.jpg', 'proof.jpg', 'image/jpeg', 1024, 'pending')$$,
  'P0001', 'A signalement cannot have more than three active media', 'a fourth pending reservation is rejected');
update public.signalement_media set upload_state = 'ready'
where signalement_id = '71000000-0000-4000-8000-000000000001' and client_upload_id = 'sequential-1';
select is((select count(*)::integer from public.signalement_media where signalement_id = '71000000-0000-4000-8000-000000000001' and upload_state in ('pending', 'ready')),
  3, 'finalizing a reserved row keeps the active total unchanged');

do $$ begin
  if inet_server_addr() is null or not (
    inet_server_addr() <<= '10.0.0.0/8'::inet or inet_server_addr() <<= '172.16.0.0/12'::inet or inet_server_addr() <<= '192.168.0.0/16'::inet
  ) then raise exception 'private ephemeral database address required'; end if;
end $$;
select dblink_connect('smq_a', format('host=%s port=%s dbname=%s user=%s password=%s application_name=signalement-quota-a', host(inet_server_addr()), current_setting('port'), current_database(), current_user, 'postgres'));
select dblink_connect('smq_b', format('host=%s port=%s dbname=%s user=%s password=%s application_name=signalement-quota-b', host(inet_server_addr()), current_setting('port'), current_database(), current_user, 'postgres'));
select dblink_exec('smq_a', 'set request.jwt.claims = ''{"role":"service_role","sub":"signalement-quota-owner"}''');
select dblink_exec('smq_b', 'set request.jwt.claims = ''{"role":"service_role","sub":"signalement-quota-owner"}''');
select dblink_exec('smq_b', 'set statement_timeout = ''12s''');
select dblink_exec('smq_b', 'set lock_timeout = ''8s''');
insert into public.signalement_media(id, signalement_id, created_by_clerk_id, client_upload_id, storage_path, original_name, mime_type, size_bytes, upload_state)
select ('73000000-0000-4000-8000-00000000000' || i)::uuid, '71000000-0000-4000-8000-000000000002', 'signalement-quota-owner', 'concurrent-seed-' || i,
  '71000000-0000-4000-8000-000000000002/' || ('73000000-0000-4000-8000-00000000000' || i) || '.jpg', 'proof.jpg', 'image/jpeg', 1024, 'pending'
from generate_series(1, 2) i;
select dblink_exec('smq_a', 'begin');
select dblink_exec('smq_a', $$insert into public.signalement_media(id, signalement_id, created_by_clerk_id, client_upload_id, storage_path, original_name, mime_type, size_bytes, upload_state)
  values ('73000000-0000-4000-8000-000000000003', '71000000-0000-4000-8000-000000000002', 'signalement-quota-owner', 'concurrent-third', '71000000-0000-4000-8000-000000000002/73000000-0000-4000-8000-000000000003.jpg', 'proof.jpg', 'image/jpeg', 1024, 'pending')$$);
select is(dblink_send_query('smq_b', $$insert into public.signalement_media(id, signalement_id, created_by_clerk_id, client_upload_id, storage_path, original_name, mime_type, size_bytes, upload_state)
  values ('73000000-0000-4000-8000-000000000004', '71000000-0000-4000-8000-000000000002', 'signalement-quota-owner', 'concurrent-fourth', '71000000-0000-4000-8000-000000000002/73000000-0000-4000-8000-000000000004.jpg', 'proof.jpg', 'image/jpeg', 1024, 'pending')$$), 1,
  'the concurrent fourth reservation starts on the second connection');
create function pg_temp.signalement_quota_wait_for_lock() returns boolean language plpgsql as $$
begin
  for i in 1..60 loop
    if exists(select 1 from pg_stat_activity where application_name = 'signalement-quota-b' and wait_event_type = 'Lock') then return true; end if;
    perform pg_sleep(0.05);
    perform pg_stat_clear_snapshot();
  end loop;
  return false;
end $$;
select ok(pg_temp.signalement_quota_wait_for_lock(), 'the fourth concurrent reservation waits on the per-signalement advisory lock');
select is(dblink_exec('smq_a', 'commit'), 'COMMIT', 'the third reservation commits before the waiting request resumes');
select throws_ok($$select * from dblink_get_result('smq_b') as x(result text)$$,
  'P0001', 'A signalement cannot have more than three active media', 'the waiting fourth reservation is rejected after the first commit');
select is((select count(*)::integer from public.signalement_media where signalement_id = '71000000-0000-4000-8000-000000000002' and upload_state in ('pending', 'ready')),
  3, 'concurrent reservations cannot persist more than three active objects');
select dblink_disconnect('smq_a');
select dblink_disconnect('smq_b');
select * from finish();
rollback;
