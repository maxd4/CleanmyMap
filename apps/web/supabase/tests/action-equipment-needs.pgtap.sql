begin;
select plan(13);

select has_table('public', 'action_equipment_needs', 'equipment requirements persist per action');
select has_table('public', 'action_equipment_commitments', 'volunteer commitments persist separately');
select has_column('public', 'action_equipment_needs', 'requested_quantity', 'requested quantity is stored explicitly');
select has_column('public', 'action_equipment_needs', 'received_quantity', 'actual receipt is stored separately');
select has_column('public', 'action_equipment_commitments', 'volunteer_clerk_id', 'volunteer identity is private to the server');
select has_column('public', 'action_equipment_commitments', 'cancelled_at', 'commitments support explicit withdrawal');
select ok((select relrowsecurity from pg_class where oid = 'public.action_equipment_needs'::regclass), 'requirements have RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'public.action_equipment_commitments'::regclass), 'commitments have RLS enabled');
select ok(not has_table_privilege('anon', 'public.action_equipment_commitments', 'select'), 'anonymous users cannot read commitments');
select ok(not has_table_privilege('authenticated', 'public.action_equipment_commitments', 'select'), 'authenticated users cannot read other commitments');
select ok(has_function_privilege('service_role', 'public.set_action_equipment_commitment(uuid,uuid,text,integer)', 'execute'), 'server mutation RPC is executable');
select ok(not has_function_privilege('authenticated', 'public.set_action_equipment_commitment(uuid,uuid,text,integer)', 'execute'), 'clients cannot call the raw mutation RPC');
select ok(has_function_privilege('service_role', 'public.cancel_action_equipment_commitment_on_registration_cancel()', 'execute'), 'registration cancellation trigger can retire volunteer promises');

select * from finish();
rollback;
