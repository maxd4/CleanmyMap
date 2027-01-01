begin;

select plan(6);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"action-participant-total-test"}', true);

select throws_ok(
  $$insert into public.actions (created_by_clerk_id, action_date, location_label, volunteers_count)
    values ('action-participant-total-test', current_date, 'Invalid zero', 0)$$,
  '23514', null, 'the persisted action constraint rejects an explicit zero participant total'
);
select throws_ok(
  $$insert into public.actions (created_by_clerk_id, action_date, location_label, volunteers_count)
    values ('action-participant-total-test', current_date, 'Invalid null', null)$$,
  '23502', null, 'the persisted action constraint rejects a null participant total'
);
select throws_ok(
  $$insert into public.actions (created_by_clerk_id, action_date, location_label)
    values ('action-participant-total-test', current_date, 'Missing total')$$,
  '23502', null, 'an omitted participant total is rejected instead of defaulting to one'
);

select lives_ok(
  $$insert into public.actions (created_by_clerk_id, action_date, location_label, volunteers_count)
    values ('action-participant-total-test', current_date, 'Valid total', 1)$$,
  'an explicit valid participant total persists'
);
select throws_ok(
  $$update public.actions set volunteers_count = 0
    where created_by_clerk_id = 'action-participant-total-test' and location_label = 'Valid total'$$,
  '23514', null, 'updates cannot persist a zero participant total'
);
select lives_ok(
  $$update public.actions set volunteers_count = 2
    where created_by_clerk_id = 'action-participant-total-test' and location_label = 'Valid total'$$,
  'updates retain the normal path for a valid explicit participant total'
);

select * from finish();
rollback;
