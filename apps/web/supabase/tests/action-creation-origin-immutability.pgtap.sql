begin;
select plan(17);

select is(
  (select column_default from information_schema.columns
   where table_schema='public' and table_name='actions' and column_name='creation_origin'),
  '''legacy_unknown''::text',
  'new rows default to the non-assertive legacy origin'
);
select ok(has_column_privilege('anon','public.actions','id','SELECT'),
  'anon keeps access to previously readable action columns');
select ok(has_column_privilege('authenticated','public.actions','id','SELECT'),
  'authenticated keeps access to previously readable action columns');
select ok(not has_column_privilege('anon','public.actions','creation_origin','SELECT'),
  'anon cannot read the internal creation origin');
select ok(not has_column_privilege('authenticated','public.actions','creation_origin','SELECT'),
  'authenticated cannot read the internal creation origin');
select ok(has_function_privilege('service_role',
  'public.create_action_with_relations(jsonb,jsonb,jsonb,text,text,text,boolean,text)','EXECUTE'),
  'service role can select the creation channel');
select ok(not has_function_privilege('authenticated',
  'public.create_action_with_relations(jsonb,jsonb,jsonb,text,text,text,boolean,text)','EXECUTE'),
  'authenticated cannot select the creation channel');
select is((select count(*)::integer from pg_constraint
  where conrelid='public.actions'::regclass and conname='actions_creation_origin_check'),
  1,'creation origin is constrained to the supported values');

set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role","sub":"creation-origin-contract"}',true);

create function pg_temp.create_origin_fixture(p_request text,p_origin text,p_payload_origin text default null)
returns table(action_id uuid,replayed boolean) language sql as $$
  select * from public.create_action_with_relations(
    jsonb_strip_nulls(jsonb_build_object(
      'created_by_clerk_id','creation-origin-contract','actor_name','Origin contract',
      'organizer_type','spontaneous','organizer_id','creation-origin-contract',
      'organizer_name','Origin contract','client_request_id',p_request,
      'action_date',current_date+10,'location_label','Origin contract fixture',
      'waste_kg',0,'cigarette_butts',0,'volunteers_count',1,'duration_minutes',0,
      'status','pending','action_phase','pre_action','access_mode','public',
      'creation_origin',p_payload_origin)),
    '[]'::jsonb,'[]'::jsonb,'creation-origin-contract',p_request,'fp-'||p_request,false,p_origin
  );
$$;

select lives_ok($$insert into public.actions(
  created_by_clerk_id,action_date,location_label,status,action_phase,preparation_data,
  moderation_visibility,creation_origin,client_request_id
, volunteers_count) values ('creation-origin-contract',current_date,'Forged origin fixture','pending','pre_action','{}','visible',
  'admin_import','origin-client-forged', 1)$$,
  'direct client-supplied origin is overwritten by the server trigger');
select is((select creation_origin from public.actions where client_request_id='origin-client-forged'),
  'legacy_unknown','unclassified direct writes remain unknown');

create temporary table creation_origin_fixture (origin text primary key, action_id uuid not null);
insert into creation_origin_fixture
select 'native_cleanmymap', action_id from pg_temp.create_origin_fixture('origin-native','native_cleanmymap','admin_import');
insert into creation_origin_fixture
select 'admin_import', action_id from pg_temp.create_origin_fixture('origin-import','admin_import','external_sync');
insert into creation_origin_fixture
select 'external_sync', action_id from pg_temp.create_origin_fixture('origin-sync','external_sync','native_cleanmymap');

select results_eq(
  $$select a.creation_origin from public.actions a join creation_origin_fixture f on f.action_id=a.id order by f.origin$$,
  $$values ('admin_import'::text),('external_sync'::text),('native_cleanmymap'::text)$$,
  'server-selected channels override forged JSON values'
);
select is((select replayed from pg_temp.create_origin_fixture('origin-import','admin_import','native_cleanmymap')),
  true,'idempotent retry returns the original row');
select is((select count(*)::integer from public.actions a join creation_origin_fixture f on f.action_id=a.id),
  3,'idempotent retry does not create another action');
select is((select a.creation_origin from public.actions a join creation_origin_fixture f on f.action_id=a.id
  where f.origin='admin_import'),'admin_import','idempotent retry preserves the original origin');
select throws_ok($$select * from pg_temp.create_origin_fixture('origin-invalid','forged_origin')$$,
  '22023',null,'unsupported server origin is rejected');
select throws_ok(format('update public.actions set creation_origin=''external_sync'' where id=%L',
  (select action_id from creation_origin_fixture where origin='admin_import')),
  '42501',null,'origin cannot be changed after insertion');
select lives_ok(format('update public.actions set notes=''unrelated update'' where id=%L',
  (select action_id from creation_origin_fixture where origin='admin_import')),
  'unrelated updates remain available');

reset role;
select finish();
rollback;
