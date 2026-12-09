begin;

select plan(12);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"partial-composition-test"}', true);

insert into public.actions (
  created_by_clerk_id, action_date, location_label, status, volunteers_count,
  children_count, adult_count, retired_count
)
values
  ('partial-composition-test', current_date, 'Partial children only', 'approved', 10, 0, null, null),
  ('partial-composition-test', current_date, 'Partial adults only', 'approved', 10, null, 0, null),
  ('partial-composition-test', current_date, 'Partial retirees only', 'approved', 10, null, null, 0),
  ('partial-composition-test', current_date, 'Partial children and adults', 'approved', 10, 2, 3, null),
  ('partial-composition-test', current_date, 'Partial mixed categories', 'approved', 10, 2, null, 3),
  ('partial-composition-test', current_date, 'Partial adults and retirees', 'approved', 10, null, 2, 3),
  ('partial-composition-test', current_date, 'Unknown composition', 'approved', 10, null, null, null),
  ('partial-composition-test', current_date, 'Complete composition', 'approved', 10, 2, 5, 3);

select is((select count(*)::integer from public.actions where created_by_clerk_id = 'partial-composition-test'), 8,
  'zero, independent partial categories and complete compositions persist');
select is((select children_count from public.actions where location_label = 'Partial children only'), 0,
  'explicit zero remains distinct from an unknown category');
select is((select adult_count from public.actions where location_label = 'Partial mixed categories'), null::integer,
  'an unknown category remains NULL when other categories are known');

update public.actions
   set children_count = 4,
       retired_count = 3
 where location_label = 'Partial mixed categories';
select ok(exists (
  select 1 from public.actions
   where location_label = 'Partial mixed categories'
     and children_count = 4
     and adult_count is null
     and retired_count = 3
), 'a coherent partial composition update persists without filling the unknown category');

create function pg_temp.reject_incoherent_partial_composition() returns boolean
language plpgsql as $$
begin
  begin
    insert into public.actions (
      created_by_clerk_id, action_date, location_label, status, volunteers_count,
      children_count, adult_count, retired_count
    ) values ('partial-composition-test', current_date, 'Invalid partial sum', 'approved', 10, 6, null, 5);
  exception when check_violation then
    return true;
  end;
  return false;
end;
$$;

create function pg_temp.reject_incoherent_complete_composition() returns boolean
language plpgsql as $$
begin
  begin
    insert into public.actions (
      created_by_clerk_id, action_date, location_label, status, volunteers_count,
      children_count, adult_count, retired_count
    ) values ('partial-composition-test', current_date, 'Invalid complete sum', 'approved', 10, 2, 5, 2);
  exception when check_violation then
    return true;
  end;
  return false;
end;
$$;

create function pg_temp.reject_incoherent_partial_update() returns boolean
language plpgsql as $$
begin
  begin
    update public.actions
       set children_count = 8
     where location_label = 'Partial mixed categories';
  exception when check_violation then
    return true;
  end;
  return false;
end;
$$;

select ok(pg_temp.reject_incoherent_partial_composition(), 'known partial categories cannot exceed the declared total');
select ok(pg_temp.reject_incoherent_complete_composition(), 'a complete composition must equal the declared total');
select ok(pg_temp.reject_incoherent_partial_update(), 'an incoherent partial composition update is rejected');

reset role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"partial-composition-rpc-test"}', true);
create function pg_temp.persists_coherent_partial_composition_in_rpc() returns boolean
language plpgsql as $$
begin
  begin
    perform * from public.create_action_with_relations_legacy(
      jsonb_build_object(
        'created_by_clerk_id', 'partial-composition-rpc-test',
        'client_request_id', null,
        'action_date', current_date + 1,
        'location_label', 'RPC partial composition',
        'waste_kg', 0,
        'cigarette_butts', 0,
        'volunteers_count', 10,
        'children_count', 3,
        'adult_count', null,
        'retired_count', 2,
        'duration_minutes', 0,
        'status', 'pending',
        'action_phase', 'pre_action'
      ),
      '[]'::jsonb,
      '[]'::jsonb,
      'partial-composition-rpc-test', null, null, false
    );
    return exists (
      select 1 from public.actions
       where created_by_clerk_id = 'partial-composition-rpc-test'
         and location_label = 'RPC partial composition'
         and volunteers_count = 10
         and children_count = 3
         and adult_count is null
         and retired_count = 2
    );
  exception
    when others then return false;
  end;
end;
$$;

select ok(pg_temp.persists_coherent_partial_composition_in_rpc(),
  'legacy creation RPC persists coherent partial categories without filling unknown values');

create function pg_temp.reject_incoherent_rpc_composition() returns boolean
language plpgsql as $$
begin
  begin
    perform set_config('request.jwt.claims', '{"role":"service_role","sub":"partial-composition-rpc-invalid"}', true);
    perform * from public.create_action_with_relations_legacy(
      jsonb_build_object(
        'created_by_clerk_id', 'partial-composition-rpc-invalid',
        'client_request_id', null,
        'action_date', current_date + 1,
        'location_label', 'RPC invalid partial composition',
        'volunteers_count', 10,
        'children_count', 7,
        'adult_count', null,
        'retired_count', 5,
        'status', 'pending',
        'action_phase', 'pre_action'
      ),
      '[]'::jsonb,
      '[]'::jsonb,
      'partial-composition-rpc-invalid', null, null, false
    );
  exception when sqlstate '22023' then
    return true;
  end;
  return false;
end;
$$;

select ok(pg_temp.reject_incoherent_rpc_composition(), 'legacy creation RPC rejects known partial categories above the total');

create function pg_temp.persists_zero_volunteer_pre_action_in_rpc() returns boolean
language plpgsql as $$
begin
  begin
    perform set_config('request.jwt.claims', '{"role":"service_role","sub":"partial-composition-rpc-zero-pre"}', true);
    perform * from public.create_action_with_relations_legacy(
      jsonb_build_object(
        'created_by_clerk_id', 'partial-composition-rpc-zero-pre',
        'client_request_id', null,
        'action_date', current_date + 1,
        'location_label', 'RPC zero volunteer pre-action',
        'volunteers_count', 0,
        'status', 'pending',
        'action_phase', 'pre_action',
        'waste_kg', 0,
        'cigarette_butts', 0,
        'duration_minutes', 0
      ),
      '[]'::jsonb,
      '[]'::jsonb,
      'partial-composition-rpc-zero-pre', null, null, false
    );
    return exists (
      select 1 from public.actions
       where created_by_clerk_id = 'partial-composition-rpc-zero-pre'
         and location_label = 'RPC zero volunteer pre-action'
         and volunteers_count = 0
         and children_count is null
         and adult_count is null
         and retired_count is null
    );
  exception
    when others then return false;
  end;
end;
$$;

create function pg_temp.reject_zero_volunteer_post_action_in_rpc() returns boolean
language plpgsql as $$
begin
  begin
    perform set_config('request.jwt.claims', '{"role":"service_role","sub":"partial-composition-rpc-zero-post"}', true);
    perform * from public.create_action_with_relations_legacy(
      jsonb_build_object(
        'created_by_clerk_id', 'partial-composition-rpc-zero-post',
        'client_request_id', null,
        'action_date', current_date,
        'location_label', 'RPC zero volunteer post-action',
        'volunteers_count', 0,
        'status', 'pending',
        'action_phase', 'post_action_complete',
        'waste_kg', 0,
        'cigarette_butts', 0,
        'duration_minutes', 0
      ),
      '[]'::jsonb,
      '[]'::jsonb,
      'partial-composition-rpc-zero-post', null, null, false
    );
  exception when sqlstate '22023' then
    return true;
  end;
  return false;
end;
$$;

create function pg_temp.reject_zero_volunteer_with_category_in_rpc() returns boolean
language plpgsql as $$
begin
  begin
    perform set_config('request.jwt.claims', '{"role":"service_role","sub":"partial-composition-rpc-zero-cat"}', true);
    perform * from public.create_action_with_relations_legacy(
      jsonb_build_object(
        'created_by_clerk_id', 'partial-composition-rpc-zero-cat',
        'client_request_id', null,
        'action_date', current_date + 1,
        'location_label', 'RPC zero volunteer typed composition',
        'volunteers_count', 0,
        'children_count', 0,
        'status', 'pending',
        'action_phase', 'pre_action',
        'waste_kg', 0,
        'cigarette_butts', 0,
        'duration_minutes', 0
      ),
      '[]'::jsonb,
      '[]'::jsonb,
      'partial-composition-rpc-zero-cat', null, null, false
    );
  exception when sqlstate '22023' then
    return true;
  end;
  return false;
end;
$$;

select ok(pg_temp.persists_zero_volunteer_pre_action_in_rpc(), 'legacy creation RPC allows 0 volunteers for pre_action without typed composition');
select ok(pg_temp.reject_zero_volunteer_post_action_in_rpc(), 'legacy creation RPC rejects 0 volunteers for post_action_complete');
select ok(pg_temp.reject_zero_volunteer_with_category_in_rpc(), 'legacy creation RPC rejects 0 volunteers when typed categories are declared');

select * from finish();
rollback;
