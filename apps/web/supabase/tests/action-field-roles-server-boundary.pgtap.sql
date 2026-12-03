begin;

select plan(18);

select ok(not has_table_privilege('anon', 'public.action_field_role_assignments', 'SELECT'), 'anon cannot read field-role assignments directly');
select ok(not has_table_privilege('authenticated', 'public.action_field_role_assignments', 'SELECT'), 'authenticated cannot read field-role assignments directly');
select ok(not has_table_privilege('authenticated', 'public.action_field_role_assignments', 'INSERT'), 'authenticated cannot insert field-role assignments directly');
select ok(not has_table_privilege('authenticated', 'public.action_field_role_transfer_proposals', 'UPDATE'), 'authenticated cannot mutate transfer proposals directly');
select ok(not has_table_privilege('authenticated', 'public.action_field_role_transfer_audit', 'SELECT'), 'authenticated cannot read the transfer audit directly');
select ok(has_table_privilege('service_role', 'public.action_field_role_assignments', 'SELECT'), 'service_role can read field-role assignments');
select ok(not exists (select 1 from pg_proc where proname = 'assign_action_field_roles'), 'legacy account-level field-role writer is removed');
select ok(has_function_privilege('service_role', 'public.set_action_attendance_entry_field_roles(uuid, uuid, integer, text[], text, uuid)', 'EXECUTE'), 'service role can update entry role assignments');
select ok(not has_function_privilege('authenticated', 'public.set_action_attendance_entry_field_roles(uuid, uuid, integer, text[], text, uuid)', 'EXECUTE'), 'authenticated callers cannot update entry role assignments directly');
select ok(has_function_privilege('service_role', 'public.propose_action_field_role_transfer(uuid, text, text, boolean)', 'EXECUTE'), 'service_role can propose a primary transfer');
select ok(not has_function_privilege('authenticated', 'public.propose_action_field_role_transfer(uuid, text, text, boolean)', 'EXECUTE'), 'authenticated cannot propose a primary transfer directly');
select ok(has_function_privilege('service_role', 'public.respond_action_field_role_transfer(uuid, uuid, text, text, boolean, text)', 'EXECUTE'), 'service_role can respond to an action-scoped primary transfer');
select ok(not has_function_privilege('authenticated', 'public.respond_action_field_role_transfer(uuid, uuid, text, text, boolean, text)', 'EXECUTE'), 'authenticated cannot respond to a primary transfer directly');
select ok(not exists (select 1 from pg_proc where proname = 'respond_action_field_role_transfer' and pg_get_function_identity_arguments(oid) = 'uuid, text, text, boolean, text'), 'proposal-only response signature is removed');
select ok(exists (select 1 from pg_class where relname = 'action_field_role_transfer_audit' and relrowsecurity), 'transfer audit has RLS enabled');
select ok(exists (select 1 from pg_trigger where tgname = 'action_field_roles_registration_boundary'), 'registration cancellation reconciles active field roles');
select ok(not has_function_privilege('authenticated', 'public.revoke_action_field_roles_for_unconfirmed_registration()', 'EXECUTE'), 'browser roles cannot execute the reconciliation trigger function');
select ok(exists (select 1 from public.action_field_role_catalog where code = 'welcome_contact'), 'inclusive day-of welcome contact is an assignable field role');

select * from finish();
rollback;
