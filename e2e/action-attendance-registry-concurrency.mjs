import assert from "node:assert/strict";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const actionId = "33333333-3333-4333-8333-333333333391";
const retryRequestId = "33333333-3333-4333-8333-333333333392";
const renameARequestId = "33333333-3333-4333-8333-333333333393";
const renameBRequestId = "33333333-3333-4333-8333-333333333394";
const restoreARequestId = "33333333-3333-4333-8333-333333333395";
const restoreBRequestId = "33333333-3333-4333-8333-333333333396";
const writerAName = "attendance-registry-writer-a";
const writerBName = "attendance-registry-writer-b";
const restoreWriterAName = "attendance-registry-restore-a";
const restoreWriterBName = "attendance-registry-restore-b";
const batchWriterAName = "attendance-registry-batch-writer-a";
const batchWriterBName = "attendance-registry-batch-writer-b";
const roleWriterAName = "attendance-registry-role-writer-a";
const roleWriterBName = "attendance-registry-role-writer-b";
const run = (sql, timeoutMs = 15_000) => runLocalPsqlQuery(sql, { timeoutMs, rawError: true, tuplesOnly: true });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let proofPhase = "attendance_registry_setup";

async function waitForActivity(sql, marker, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const observation = await run(sql);
    if (observation.stdout.includes(marker)) return;
    await pause(50);
  }
  throw new Error(`Timed out waiting for PostgreSQL activity marker ${marker}`);
}

const cleanup = `
begin;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-registry-cleanup"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
delete from public.actions where id = '${actionId}'::uuid and created_by_clerk_id = 'attendance-registry-setup';
commit;
`;

try {
  await run(cleanup);
  await run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-registry-setup"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    insert into public.actions (id, created_by_clerk_id, action_date, location_label, status, action_phase)
    values ('${actionId}'::uuid, 'attendance-registry-setup', current_date + 1, 'Attendance registry concurrency', 'approved', 'pre_action');
    do $$
    declare v_first jsonb; v_retry jsonb;
    begin
      v_first := public.mutate_action_attendance_entry('${actionId}'::uuid, 'attendance-registry-actor', '${retryRequestId}'::uuid, 'add', null, null, '{"display_label":"Concurrent person"}'::jsonb);
      v_retry := public.mutate_action_attendance_entry('${actionId}'::uuid, 'attendance-registry-actor', '${retryRequestId}'::uuid, 'add', null, null, '{"display_label":"Concurrent person"}'::jsonb);
      if v_first->>'id' <> v_retry->>'id' then raise exception 'idempotent retry returned another registry identity'; end if;
      raise notice 'ATTENDANCE_RETRY_ID=%', v_first->>'id';
    end $$;
    commit;
  `);

  const entryResult = await run(`select id from public.action_attendance_entries where action_id = '${actionId}'::uuid and display_label = 'Concurrent person' and deleted_at is null;`);
  const entryId = entryResult.stdout.trim();
  assert.match(entryId, /^[0-9a-f-]{36}$/i, "the idempotent add must leave one stable entry");

  const writerA = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-registry-a"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${writerAName}', true);
    select public.mutate_action_attendance_entry('${actionId}'::uuid, 'attendance-registry-a', '${renameARequestId}'::uuid, 'rename', '${entryId}'::uuid, 1, '{"display_label":"Winner"}'::jsonb);
    select pg_sleep(1.5);
    commit;
  `);
  await waitForActivity(`select case when exists (select 1 from pg_stat_activity where application_name = '${writerAName}' and state = 'active' and wait_event = 'PgSleep') then 'WRITER_A_LOCKED' else 'WRITER_A_NOT_LOCKED' end;`, "WRITER_A_LOCKED");
  const writerB = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-registry-b"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${writerBName}', true);
    select public.mutate_action_attendance_entry('${actionId}'::uuid, 'attendance-registry-b', '${renameBRequestId}'::uuid, 'rename', '${entryId}'::uuid, 1, '{"display_label":"Loser"}'::jsonb);
    commit;
  `);
  const writerBResult = writerB.then((value) => ({ value }), (error) => ({ error }));
  await waitForActivity(`select case when exists (select 1 from pg_stat_activity where application_name = '${writerBName}' and wait_event_type = 'Lock') then 'WRITER_B_WAITING' else 'WRITER_B_NOT_WAITING' end;`, "WRITER_B_WAITING");
  await writerA;
  const staleFailure = (await writerBResult).error;
  assert.ok(staleFailure, "the second update must fail after the first commits");
  assert.match(`${staleFailure.message ?? ""}\n${staleFailure.stderr ?? ""}\n${staleFailure.stdout ?? ""}`, /PT409.*revision_conflict/i);

  const final = await run(`select display_label || ':' || revision::text || ':' || (select count(*)::text from public.action_attendance_entry_audit where action_id = e.action_id and entry_id = e.id and operation = 'rename') from public.action_attendance_entries e where e.id = '${entryId}'::uuid;`);
  assert.equal(final.stdout.trim(), "Winner:2:1", "only the winning update and its audit record must persist");

  proofPhase = "role_assignment_two_session_conflict";
  const roleWriterA = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-role-a"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${roleWriterAName}', true);
    select public.set_action_attendance_entry_field_roles('${actionId}'::uuid, '${entryId}'::uuid, 2, array['equipment_lead'], 'attendance-role-a', '33333333-3333-4333-8333-333333333410'::uuid);
    select pg_sleep(1.5);
    commit;
  `);
  const roleWriterAResult = roleWriterA.then((value) => ({ value }), (error) => ({ error }));
  await waitForActivity(`select case when exists (select 1 from pg_stat_activity where application_name = '${roleWriterAName}' and state = 'active' and wait_event = 'PgSleep') then 'ROLE_A_LOCKED' else 'ROLE_A_NOT_LOCKED' end;`, "ROLE_A_LOCKED");
  const roleWriterB = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-role-b"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${roleWriterBName}', true);
    select public.set_action_attendance_entry_field_roles('${actionId}'::uuid, '${entryId}'::uuid, 2, array['weighing_lead'], 'attendance-role-b', '33333333-3333-4333-8333-333333333411'::uuid);
    commit;
  `);
  // The stale writer is expected to reject as soon as the first writer commits.
  // Attach its rejection handler immediately, while waiting for writer A, so
  // Node does not treat the expected PostgreSQL conflict as unhandled.
  const roleWriterBResult = roleWriterB.then((value) => ({ value }), (error) => ({ error }));
  await waitForActivity(`select case when exists (select 1 from pg_stat_activity where application_name = '${roleWriterBName}' and wait_event_type = 'Lock') then 'ROLE_B_WAITING' else 'ROLE_B_NOT_WAITING' end;`, "ROLE_B_WAITING");
  const roleWriterAOutcome = await roleWriterAResult;
  if (roleWriterAOutcome.error) throw roleWriterAOutcome.error;
  const roleWriterBOutcome = await roleWriterBResult;
  const staleRoleFailure = roleWriterBOutcome.error;
  assert.ok(staleRoleFailure, "the second concurrent role replacement must fail after the first commits");
  assert.match(`${staleRoleFailure.message ?? ""}\n${staleRoleFailure.stderr ?? ""}\n${staleRoleFailure.stdout ?? ""}`, /PT409.*action_attendance_entry_revision_conflict/i);
  const roleFinal = await run(`select (select string_agg(role_code, ',') from public.action_field_role_assignments where action_id=e.action_id and attendance_entry_id=e.id and assignment_status='active') || ':' || e.revision::text || ':' || (select count(*)::text from public.action_attendance_entry_audit where action_id=e.action_id and entry_id=e.id and operation='field_roles_set') from public.action_attendance_entries e where e.id='${entryId}'::uuid;`);
  assert.equal(roleFinal.stdout.trim(), "equipment_lead:3:1", "one role replacement, revision and audit must persist");

  proofPhase = "field_role_reassignment_after_revocations";
  await run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-role-history"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select public.set_action_attendance_entry_field_roles('${actionId}'::uuid, '${entryId}'::uuid, 3, '{}'::text[], 'attendance-role-history', '33333333-3333-4333-8333-333333333412'::uuid);
    select public.set_action_attendance_entry_field_roles('${actionId}'::uuid, '${entryId}'::uuid, 4, array['equipment_lead'], 'attendance-role-history', '33333333-3333-4333-8333-333333333413'::uuid);
    select public.set_action_attendance_entry_field_roles('${actionId}'::uuid, '${entryId}'::uuid, 5, '{}'::text[], 'attendance-role-history', '33333333-3333-4333-8333-333333333414'::uuid);
    select public.set_action_attendance_entry_field_roles('${actionId}'::uuid, '${entryId}'::uuid, 6, array['equipment_lead'], 'attendance-role-history', '33333333-3333-4333-8333-333333333415'::uuid);
    commit;
  `);
  const roleHistoryFinal = await run(`select count(*) filter (where assignment_status='active')::text || ':' || count(*) filter (where assignment_status='revoked')::text || ':' || e.revision::text from public.action_field_role_assignments r join public.action_attendance_entries e on e.action_id=r.action_id and e.id=r.attendance_entry_id where r.action_id='${actionId}'::uuid and r.attendance_entry_id='${entryId}'::uuid and r.role_code='equipment_lead' group by e.revision;`);
  assert.equal(roleHistoryFinal.stdout.trim(), "1:2:7", "serialized reassignment after repeated revocations preserves two history rows and exactly one active assignment");

  await run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-reactivation-setup"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    -- Historical linked-entry restoration fixture; ordinary linking is forbidden.
    reset role;
    select public.mutate_action_attendance_entry_legacy('${actionId}'::uuid, 'attendance-reactivation-setup', '33333333-3333-4333-8333-333333333397'::uuid, 'add', null, null, '{"display_label":"Linked person","clerk_user_id":"attendance-registry-linked-member"}'::jsonb);
    set local role service_role;
    select public.mutate_action_attendance_entry('${actionId}'::uuid, 'attendance-reactivation-setup', '33333333-3333-4333-8333-333333333398'::uuid, 'delete', (select id from public.action_attendance_entries where action_id = '${actionId}'::uuid and clerk_user_id = 'attendance-registry-linked-member'), 1, '{}'::jsonb);
    commit;
  `);
  const linkedEntryResult = await run(`select id from public.action_attendance_entries where action_id = '${actionId}'::uuid and clerk_user_id = 'attendance-registry-linked-member';`);
  const linkedEntryId = linkedEntryResult.stdout.trim();
  assert.match(linkedEntryId, /^[0-9a-f-]{36}$/i, "the removed linked account must retain its registry identity");

  const restoreWriterA = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-reactivation-a"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${restoreWriterAName}', true);
    -- Historical linked-entry restoration fixture; ordinary linking is forbidden.
    reset role;
    select public.mutate_action_attendance_entry_legacy('${actionId}'::uuid, 'attendance-reactivation-a', '${restoreARequestId}'::uuid, 'add', null, null, '{"display_label":"Restored person A","clerk_user_id":"attendance-registry-linked-member"}'::jsonb);
    set local role service_role;
    select pg_sleep(1.5);
    commit;
  `);
  await waitForActivity(`select case when exists (select 1 from pg_stat_activity where application_name = '${restoreWriterAName}' and state = 'active' and wait_event = 'PgSleep') then 'RESTORE_A_LOCKED' else 'RESTORE_A_NOT_LOCKED' end;`, "RESTORE_A_LOCKED");
  const restoreWriterB = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-reactivation-b"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${restoreWriterBName}', true);
    -- Historical linked-entry restoration fixture; ordinary linking is forbidden.
    reset role;
    select public.mutate_action_attendance_entry_legacy('${actionId}'::uuid, 'attendance-reactivation-b', '${restoreBRequestId}'::uuid, 'add', null, null, '{"display_label":"Restored person B","clerk_user_id":"attendance-registry-linked-member"}'::jsonb);
    set local role service_role;
    commit;
  `);
  const restoreWriterBResult = restoreWriterB.then((value) => ({ value }), (error) => ({ error }));
  await waitForActivity(`select case when exists (select 1 from pg_stat_activity where application_name = '${restoreWriterBName}' and wait_event_type = 'Lock') then 'RESTORE_B_WAITING' else 'RESTORE_B_NOT_WAITING' end;`, "RESTORE_B_WAITING");
  await restoreWriterA;
  const duplicateRestoreFailure = (await restoreWriterBResult).error;
  assert.ok(duplicateRestoreFailure, "the second concurrent restore must fail after the first commits");
  assert.match(`${duplicateRestoreFailure.message ?? ""}\n${duplicateRestoreFailure.stderr ?? ""}\n${duplicateRestoreFailure.stdout ?? ""}`, /23505|entry_already_linked/i);
  const restored = await run(`select id::text || ':' || attendance_status || ':' || revision::text || ':' || (select count(*)::text from public.action_attendance_entry_audit where action_id = e.action_id and entry_id = e.id and request_id in ('${restoreARequestId}'::uuid, '${restoreBRequestId}'::uuid)) from public.action_attendance_entries e where e.id = '${linkedEntryId}'::uuid and deleted_at is null;`);
  assert.equal(restored.stdout.trim(), `${linkedEntryId}:unknown:3:1`, "one concurrent restore must preserve one stable unknown identity and one audit");

  await run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-batch-setup"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select public.mutate_action_attendance_entry('${actionId}'::uuid, 'attendance-batch-setup', '33333333-3333-4333-8333-333333333399'::uuid, 'add', null, null, '{"display_label":"Batch member A"}'::jsonb);
    select public.mutate_action_attendance_entry('${actionId}'::uuid, 'attendance-batch-setup', '33333333-3333-4333-8333-333333333400'::uuid, 'add', null, null, '{"display_label":"Batch member B"}'::jsonb);
    select public.mutate_action_attendance_team('${actionId}'::uuid, 'attendance-batch-setup', '33333333-3333-4333-8333-333333333401'::uuid, 'team_create', null, null, null, '[]'::jsonb, '{"name":"Concurrent batch"}'::jsonb);
    commit;
  `);
  const batchEntries = await run(`select display_label || ':' || id::text from public.action_attendance_entries where action_id='${actionId}'::uuid and display_label in ('Batch member A','Batch member B') order by display_label;`);
  const [batchEntryA, batchEntryB] = batchEntries.stdout.trim().split(/\r?\n/u).map((line) => line.split(":").at(-1));
  assert.match(batchEntryA ?? "", /^[0-9a-f-]{36}$/i);
  assert.match(batchEntryB ?? "", /^[0-9a-f-]{36}$/i);
  const batchTeamResult = await run(`select id from public.action_attendance_teams where action_id='${actionId}'::uuid and normalized_name='concurrent batch';`);
  const batchTeamId = batchTeamResult.stdout.trim();
  assert.match(batchTeamId, /^[0-9a-f-]{36}$/i);

  const batchWriterA = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-batch-a"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${batchWriterAName}', true);
    select public.mutate_action_attendance_team_batch('${actionId}'::uuid, 'attendance-batch-a', '33333333-3333-4333-8333-333333333402'::uuid,
      jsonb_build_array(jsonb_build_object('entryId','${batchEntryA}','targetTeamId','${batchTeamId}')),
      jsonb_build_array(jsonb_build_object('teamId','${batchTeamId}','revision',1)));
    select pg_sleep(1.5);
    commit;
  `);
  await waitForActivity(`select case when exists (select 1 from pg_stat_activity where application_name = '${batchWriterAName}' and state = 'active' and wait_event = 'PgSleep') then 'BATCH_A_LOCKED' else 'BATCH_A_NOT_LOCKED' end;`, "BATCH_A_LOCKED");
  const batchWriterB = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-batch-b"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${batchWriterBName}', true);
    select public.mutate_action_attendance_team_batch('${actionId}'::uuid, 'attendance-batch-b', '33333333-3333-4333-8333-333333333403'::uuid,
      jsonb_build_array(jsonb_build_object('entryId','${batchEntryB}','targetTeamId','${batchTeamId}')),
      jsonb_build_array(jsonb_build_object('teamId','${batchTeamId}','revision',1)));
    commit;
  `);
  const batchWriterBResult = batchWriterB.then((value) => ({ value }), (error) => ({ error }));
  await waitForActivity(`select case when exists (select 1 from pg_stat_activity where application_name = '${batchWriterBName}' and wait_event_type = 'Lock') then 'BATCH_B_WAITING' else 'BATCH_B_NOT_WAITING' end;`, "BATCH_B_WAITING");
  await batchWriterA;
  const batchStaleFailure = (await batchWriterBResult).error;
  assert.ok(batchStaleFailure, "a concurrent batch with a stale team revision must fail atomically");
  assert.match(`${batchStaleFailure.message ?? ""}\n${batchStaleFailure.stderr ?? ""}\n${batchStaleFailure.stdout ?? ""}`, /PT409.*revision_conflict/i);
  const batchFinal = await run(`select count(m.entry_id)::text || ':' || t.revision::text || ':' || (select count(*)::text from public.action_attendance_team_audit where action_id=t.action_id and operation='member_assign_many') from public.action_attendance_teams t left join public.action_attendance_team_members m on m.team_id=t.id and m.action_id=t.action_id where t.id='${batchTeamId}'::uuid group by t.action_id,t.revision;`);
  assert.equal(batchFinal.stdout.trim(), "1:2:1", "one concurrent batch, one revision and one audit persist");
  console.log("EXECUTED_DB_CONTRACT: Attendance registry idempotent retry, role-assignment two-session conflict, explicit reactivation uniqueness and atomic batch-team concurrency passed.");
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  const sqlstate = message.match(/\bSQLSTATE\s*[:=]\s*([0-9A-Z]{5})\b/i)?.[1]
    ?? (error?.code === "ERR_ASSERTION" ? "ASSERT" : "PROCESS");
  const proofConstraint = /Timed out waiting/i.test(message) ? "activity_timeout"
    : /second concurrent role replacement/i.test(message) ? "role_stale_revision"
      : /repeated revocations/i.test(message) ? "role_history_persistence"
        : /psql exited/i.test(message) ? "postgres_command"
          : "assertion_or_process";
  console.error(`PROOF_PHASE=${proofPhase} SQLSTATE=${sqlstate} PROOF_CONSTRAINT=${proofConstraint}`);
  throw error;
} finally {
  await run(cleanup);
}
