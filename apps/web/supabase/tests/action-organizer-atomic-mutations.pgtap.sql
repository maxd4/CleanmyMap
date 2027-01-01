begin;
select plan(51);

select has_table('public', 'action_organizer_mutation_audit', 'individual organizer mutations have a private audit owner');
select ok(has_function_privilege('service_role', 'public.mutate_action_organizer(uuid,text,text,text,text,uuid,text)', 'EXECUTE'), 'only the service role can execute organizer mutations');
select ok(not has_function_privilege('authenticated', 'public.mutate_action_organizer(uuid,text,text,text,text,uuid,text)', 'EXECUTE'), 'authenticated callers cannot bypass the server authorization boundary');
select ok(has_function_privilege('service_role', 'public.set_action_attendance_entry_forecast_coorganizer(uuid,text,text,uuid,uuid,boolean,integer)', 'EXECUTE'), 'anonymous forecast coorganization uses the authorized transactional RPC');
select ok(not has_function_privilege('authenticated', 'public.set_action_attendance_entry_forecast_coorganizer(uuid,text,text,uuid,uuid,boolean,integer)', 'EXECUTE'), 'browser callers cannot write forecast coorganization directly');
select ok(has_function_privilege('service_role', 'public.mutate_action_attendance_entry_coorganizer(uuid,text,text,uuid,uuid,boolean,integer)', 'EXECUTE'), 'service_role can execute the transactional attendance coorganizer mutation');
select ok(not has_function_privilege('anon', 'public.mutate_action_attendance_entry_coorganizer(uuid,text,text,uuid,uuid,boolean,integer)', 'EXECUTE'), 'anonymous callers cannot execute the attendance coorganizer mutation');
select ok(not has_function_privilege('authenticated', 'public.mutate_action_attendance_entry_coorganizer(uuid,text,text,uuid,uuid,boolean,integer)', 'EXECUTE'), 'authenticated callers cannot bypass the attendance mutation server boundary');
select ok(has_function_privilege('service_role', 'public.link_action_attendance_entry_and_reconcile_coorganizer(uuid,text,text,uuid,uuid,text,integer)', 'EXECUTE'), 'service_role can execute the atomic attendance link and coorganizer reconciliation');
select ok(not has_function_privilege('anon', 'public.link_action_attendance_entry_and_reconcile_coorganizer(uuid,text,text,uuid,uuid,text,integer)', 'EXECUTE'), 'anonymous callers cannot execute the atomic attendance link');
select ok(not has_function_privilege('authenticated', 'public.link_action_attendance_entry_and_reconcile_coorganizer(uuid,text,text,uuid,uuid,text,integer)', 'EXECUTE'), 'authenticated callers cannot bypass the atomic link server boundary');

create temp table organizer_mutation_fixture(action_id uuid primary key);
grant select, insert on organizer_mutation_fixture to service_role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"organizer-mutation-test"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
do $$
declare v_sqlstate text;
begin
  insert into public.actions(id, created_by_clerk_id, action_date, location_label, status, action_phase, volunteers_count)
  values ('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', current_date + 1, 'Organizer mutation', 'pending', 'pre_action', 1);
  insert into organizer_mutation_fixture values ('d22e3f01-8b2f-4dc2-a836-c4b4810a0001');
  insert into public.action_attendance_entries(id, action_id, display_label, provenance, created_by, updated_by)
  values ('d22e3f01-8b2f-4dc2-a836-c4b4810a0020', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'Prévision sans compte', 'organizer_entry', 'creator-account', 'creator-account');
  insert into public.action_attendance_entries(id, action_id, display_label, clerk_user_id, provenance, created_by, updated_by)
  values ('d22e3f01-8b2f-4dc2-a836-c4b4810a0021', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'Coorganisateur A', 'coorganizer-a', 'organizer_link', 'creator-account', 'creator-account');
  insert into public.action_attendance_entries(id, action_id, display_label, provenance, created_by, updated_by)
  values
    ('d22e3f01-8b2f-4dc2-a836-c4b4810a0022', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'Coorganisation à lier', 'organizer_entry', 'creator-account', 'creator-account'),
    ('d22e3f01-8b2f-4dc2-a836-c4b4810a0023', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'Prévision conflit de révision', 'organizer_entry', 'creator-account', 'creator-account'),
    ('d22e3f01-8b2f-4dc2-a836-c4b4810a0024', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'Prévision rollback atomique', 'organizer_entry', 'creator-account', 'creator-account');
  insert into public.action_field_role_assignments(action_id, user_id, attendance_entry_id, role_code, assignment_status, assigned_by_clerk_id)
  values
    ('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', null, 'd22e3f01-8b2f-4dc2-a836-c4b4810a0021', 'coorganizer', 'active', 'creator-account'),
    ('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', null, 'd22e3f01-8b2f-4dc2-a836-c4b4810a0022', 'coorganizer', 'active', 'creator-account'),
    ('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', null, 'd22e3f01-8b2f-4dc2-a836-c4b4810a0023', 'coorganizer', 'active', 'creator-account'),
    ('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', null, 'd22e3f01-8b2f-4dc2-a836-c4b4810a0024', 'coorganizer', 'active', 'creator-account');
  perform public.mutate_action_form_editor('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null, 'independent-editor', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0009', 'grant');
exception when others then
  get stacked diagnostics v_sqlstate = returned_sqlstate;
  raise exception using errcode = v_sqlstate,
    message = 'PROOF_PHASE=organizer_fixture SQLSTATE=' || v_sqlstate;
end;
$$;
select is((public.set_action_attendance_entry_forecast_coorganizer('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null, 'd22e3f01-8b2f-4dc2-a836-c4b4810a0018', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0020', true, 1)->>'forecastOnly')::boolean, true, 'the creator can assign forecast-only coorganization without a verified account');
select throws_ok($$select public.set_action_attendance_entry_forecast_coorganizer('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'outsider-account', null, 'd22e3f01-8b2f-4dc2-a836-c4b4810a0019', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0020', false, 2)$$, '42501', 'action_organizer_mutation_forbidden', 'forecast role changes recheck action authority inside the transaction');
select is((select count(*)::integer from public.action_attendance_entries where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and clerk_user_id = 'creator-account'), 0, 'creator authority does not create an implicit participant entry');
select is((select count(*)::integer from public.action_field_role_assignments where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and attendance_entry_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0020' and role_code = 'coorganizer' and assignment_status = 'active'), 1, 'an anonymous coorganizer remains a forecast-only responsibility with no user binding');

select is((public.mutate_action_organizer('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null, 'coorganizer-a', 'Coorganisateur A', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0011', 'grant')->>'isOrganizer')::boolean, true, 'the creator can designate the first coorganizer without becoming one');
select is((public.mutate_action_organizer('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null, 'coorganizer-b', 'Coorganisateur B', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0012', 'grant')->>'isOrganizer')::boolean, true, 'a second individual grant adds one relation without replacing the first');
select ok((select count(*) = 2 and count(*) filter (where is_primary) = 0 from public.action_organizers where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001'), 'new coorganizers are same-level relations and never gain a primary flag');
select is((select count(*)::integer from public.action_field_role_assignments where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and attendance_entry_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0021' and role_code = 'coorganizer' and assignment_status = 'active'), 0, 'linking a forecast coorganizer to a verified relation removes the duplicate forecast assignment');
select is((public.mutate_action_organizer('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null, 'coorganizer-a', 'Coorganisateur A', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0011', 'grant')->>'alreadyProcessed')::boolean, true, 'an exact retry returns the audited result without duplicating a relation');
select is((public.mutate_action_organizer('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'coorganizer-b', null, 'coorganizer-c', 'Coorganisateur C', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0013', 'grant')->>'isOrganizer')::boolean, true, 'a verified coorganizer can grant another coorganizer');
select is((public.mutate_action_organizer('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'coorganizer-b', null, 'coorganizer-a', 'Coorganisateur A', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0014', 'revoke')->>'isOrganizer')::boolean, false, 'revoking one organizer preserves unrelated concurrent grants');
select is((select after_value->'organizer' from public.action_organizer_mutation_audit where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and request_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0014'), '{}'::jsonb, 'revocation audit records an empty final organizer state');
select is((public.mutate_action_organizer('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'coorganizer-b', null, 'coorganizer-a', 'Coorganisateur A', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0014', 'revoke')->>'isOrganizer')::boolean, false, 'an exact revocation retry returns the same false state');
select is((public.mutate_action_organizer('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'coorganizer-b', null, 'coorganizer-b', 'Coorganisateur B', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0015', 'revoke')->>'isOrganizer')::boolean, false, 'the last organizer can be removed without a successor');
select throws_ok($$select public.mutate_action_organizer('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'coorganizer-b', null, 'coorganizer-d', 'Coorganisateur D', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0016', 'grant')$$, '42501', 'action_organizer_mutation_forbidden', 'a removed coorganizer loses authority inside the transaction');
select is((public.mutate_action_organizer('d22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null, 'coorganizer-c', 'Coorganisateur C', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0017', 'revoke')->>'isOrganizer')::boolean, false, 'the creator can revoke the final remaining coorganizer');
select is((select count(*)::integer from public.action_organizers where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001'), 0, 'an action may have no individual organizer');
select is((select count(*)::integer from public.action_organizer_mutation_audit where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001'), 6, 'every committed grant and revocation has one audit and retries do not add another');
select is((select count(*)::integer from public.action_form_editors where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and clerk_user_id = 'independent-editor'), 1, 'organizer revocation preserves an independent form-editor delegation');

select is((public.mutate_action_attendance_entry_coorganizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null,
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0030', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0021', true, 1)->>'alreadyProcessed')::boolean,
  false, 'the transactional coorganizer mutation commits an initial linked-entry request');
select is((public.mutate_action_attendance_entry_coorganizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null,
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0030', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0021', true, 1)->>'alreadyProcessed')::boolean,
  true, 'an exact coorganizer retry is served from its complete audit');
select throws_ok($$select public.mutate_action_attendance_entry_coorganizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null,
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0030', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0021', false, 1)$$,
  '22023', 'idempotency_key_reused', 'the same mutation key cannot request a different coorganizer state');
select throws_ok($$select public.mutate_action_attendance_entry_coorganizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null,
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0032', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0021', false, 1)$$,
  'PT409', 'action_attendance_entry_revision_conflict', 'a stale attendance revision rejects a coorganizer change');
select is((select revision::text || ':' || count(*) filter (where role_code = 'coorganizer' and assignment_status = 'active')::text
  from public.action_attendance_entries e left join public.action_field_role_assignments r
    on r.action_id = e.action_id and r.attendance_entry_id = e.id
  where e.action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and e.id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0021'
  group by e.revision), '2:0', 'stale and incompatible retries do not partially change the entry or revoked role');
select is((select count(*)::integer from public.action_attendance_entry_audit
  where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and entry_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0021'
    and request_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0030' and before_value->>'expectedRevision' = '1'
    and after_value #> '{request,isCoorganizer}' = 'true'::jsonb), 1,
  'the committed audit attests both the expected revision and requested boolean');
select throws_ok($$select public.mutate_action_attendance_entry_coorganizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'outsider-account', null,
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0034', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0021', false, 2)$$,
  '42501', 'action_organizer_mutation_forbidden', 'the attendance RPC rechecks actor authority inside the transaction');
select is((select revision::integer from public.action_attendance_entries
  where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0021'), 2,
  'an unauthorized coorganizer request leaves the attendee revision unchanged');
update public.action_attendance_entry_audit set after_value = after_value - 'request'
 where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and request_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0030';
select throws_ok($$select public.mutate_action_attendance_entry_coorganizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null,
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0030', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0021', true, 1)$$,
  '22023', 'idempotency_audit_incomplete', 'an old audit without the requested state cannot authorize an idempotent retry');

select is((public.link_action_attendance_entry_and_reconcile_coorganizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null,
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0031', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0022', 'linked-coorganizer', 1)
  #>> '{entry,clerk_user_id}'), 'linked-coorganizer', 'link RPC binds the forecast attendance entry to the verified account');
select is((public.link_action_attendance_entry_and_reconcile_coorganizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null,
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0031', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0022', 'linked-coorganizer', 1)
  #>> '{organizerMutation,isOrganizer}'), 'true', 'link RPC promotes a forecast coorganizer to an account organizer');
select is((select clerk_user_id || ':' || revision::text from public.action_attendance_entries
  where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0022'),
  'linked-coorganizer:2', 'the account link and entry revision persist together');
select is((select count(*)::integer from public.action_field_role_assignments
  where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and attendance_entry_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0022'
    and role_code = 'coorganizer' and assignment_status = 'active'), 0, 'linking reconciles away the consumed forecast coorganizer assignment');
select is((select count(*)::integer from public.action_organizers
  where action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and organizer_clerk_id = 'linked-coorganizer'), 1,
  'the forecast coorganizer becomes one effective account organizer');
select is((public.link_action_attendance_entry_and_reconcile_coorganizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null,
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0031', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0022', 'linked-coorganizer', 1)->>'alreadyProcessed')::boolean,
  true, 'an exact link retry returns its persisted entry and organizer outcome');
select throws_ok($$select public.link_action_attendance_entry_and_reconcile_coorganizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null,
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0031', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0022', 'different-account', 1)$$,
  '22023', 'idempotency_key_reused', 'link retries cannot reuse a request ID for another account');
select throws_ok($$select public.link_action_attendance_entry_and_reconcile_coorganizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null,
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0032', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0023', 'stale-account', 0)$$,
  'PT409', 'action_attendance_entry_revision_conflict', 'link RPC rejects an obsolete forecast revision');
select is((select clerk_user_id is null and revision = 1
  and (select count(*) from public.action_field_role_assignments where action_id = e.action_id and attendance_entry_id = e.id and role_code = 'coorganizer' and assignment_status = 'active') = 1
  from public.action_attendance_entries e where e.action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and e.id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0023'),
  true, 'stale link failure preserves the forecast entry and responsibility');
select lives_ok($$select public.mutate_action_organizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null, 'preexisting-target', 'Existing target',
  md5('d22e3f01-8b2f-4dc2-a836-c4b4810a0033:attendance-link-coorganizer:d22e3f01-8b2f-4dc2-a836-c4b4810a0024')::uuid, 'grant')$$,
  'fixture creates a conflicting derived organizer request before the link attempt');
select throws_ok($$select public.link_action_attendance_entry_and_reconcile_coorganizer(
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0001', 'creator-account', null,
  'd22e3f01-8b2f-4dc2-a836-c4b4810a0033', 'd22e3f01-8b2f-4dc2-a836-c4b4810a0024', 'atomicity-target', 1)$$,
  '22023', 'idempotency_key_reused', 'a conflicting derived organizer audit aborts the complete link transaction');
select is((select clerk_user_id is null and revision = 1
  and (select count(*) from public.action_field_role_assignments where action_id = e.action_id and attendance_entry_id = e.id and role_code = 'coorganizer' and assignment_status = 'active') = 1
  and (select count(*) from public.action_attendance_entry_audit where action_id = e.action_id and entry_id = e.id and request_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0033' and operation = 'link') = 0
  and (select count(*) from public.action_organizers where action_id = e.action_id and organizer_clerk_id = 'atomicity-target') = 0
  from public.action_attendance_entries e where e.action_id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0001' and e.id = 'd22e3f01-8b2f-4dc2-a836-c4b4810a0024'),
  true, 'failed reconciliation rolls back the link, revision, audit, and organizer relation together');

reset role;
select * from finish();
rollback;
