import assert from "node:assert/strict";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const actionId = "33333333-3333-4333-8333-333333333581";
const attendanceEntryId = "33333333-3333-4333-8333-333333333584";
const attendanceRequestId = "33333333-3333-4333-8333-333333333585";
const writerAName = "action-organizer-writer-a";
const writerBName = "action-organizer-writer-b";
const run = (sql, timeoutMs = 15_000) => runLocalPsqlQuery(sql, { timeoutMs, rawError: true, tuplesOnly: true });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
select set_config('request.jwt.claims', '{"role":"service_role","sub":"action-organizer-cleanup"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
delete from public.actions where id = '${actionId}'::uuid and created_by_clerk_id = 'action-organizer-creator';
commit;
`;

try {
  await run(cleanup);
  await run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"action-organizer-setup"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    insert into public.actions (id, created_by_clerk_id, action_date, location_label, status, action_phase)
    values ('${actionId}'::uuid, 'action-organizer-creator', current_date + 1, 'Organizer mutation concurrency', 'pending', 'pre_action');
    insert into public.action_attendance_entries (id, action_id, display_label, clerk_user_id, provenance, created_by, updated_by)
    values ('${attendanceEntryId}'::uuid, '${actionId}'::uuid, 'Concurrent coorganizer', 'concurrent-coorganizer', 'organizer_link', 'action-organizer-creator', 'action-organizer-creator');
    commit;
  `);
  console.log("PROOF_PHASE=organizer_concurrency_fixture READY");

  const writerA = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"action-organizer-creator"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${writerAName}', true);
    select public.mutate_action_organizer('${actionId}'::uuid, 'action-organizer-creator', null,
      'action-organizer-a', 'Organizer A', '33333333-3333-4333-8333-333333333582'::uuid, 'grant');
    select pg_sleep(1.5);
    commit;
  `);
  await waitForActivity(`select case when exists (select 1 from pg_stat_activity where application_name = '${writerAName}' and state = 'active' and wait_event = 'PgSleep') then 'WRITER_A_LOCKED' else 'WRITER_A_NOT_LOCKED' end;`, "WRITER_A_LOCKED");
  const writerB = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"action-organizer-creator"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${writerBName}', true);
    select public.mutate_action_organizer('${actionId}'::uuid, 'action-organizer-creator', null,
      'action-organizer-b', 'Organizer B', '33333333-3333-4333-8333-333333333583'::uuid, 'grant');
    commit;
  `);
  await waitForActivity(`select case when exists (select 1 from pg_stat_activity where application_name = '${writerBName}' and wait_event_type = 'Lock') then 'WRITER_B_WAITING' else 'WRITER_B_NOT_WAITING' end;`, "WRITER_B_WAITING");
  await Promise.all([writerA, writerB]);
  console.log("PROOF_PHASE=organizer_concurrency_grants PASS");

  const final = await run(`select count(*)::text || ':' || count(*) filter (where is_primary)::text || ':' || (select count(*)::text from public.action_organizer_mutation_audit where action_id = '${actionId}'::uuid) from public.action_organizers where action_id = '${actionId}'::uuid;`);
  assert.equal(final.stdout.trim(), "2:0:2", "both serialized independent grants must persist without an individual primary");

  const coorganizerWriterA = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"action-organizer-creator"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${writerAName}-coorganizer', true);
    select public.mutate_action_attendance_entry_coorganizer('${actionId}'::uuid, 'action-organizer-creator', null,
      '${attendanceRequestId}'::uuid, '${attendanceEntryId}'::uuid, true, 1);
    select pg_sleep(1.5);
    commit;
  `);
  await waitForActivity(`select case when exists (select 1 from pg_stat_activity where application_name = '${writerAName}-coorganizer' and state = 'active' and wait_event = 'PgSleep') then 'COORGANIZER_A_LOCKED' else 'COORGANIZER_A_NOT_LOCKED' end;`, "COORGANIZER_A_LOCKED");
  console.log("PROOF_PHASE=attendance_coorganizer_writer_a_locked PASS");
  const coorganizerWriterB = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"action-organizer-creator"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${writerBName}-coorganizer', true);
    select public.mutate_action_attendance_entry_coorganizer('${actionId}'::uuid, 'action-organizer-creator', null,
      '${attendanceRequestId}'::uuid, '${attendanceEntryId}'::uuid, true, 1);
    commit;
  `);
  await waitForActivity(`select case when exists (select 1 from pg_stat_activity where application_name = '${writerBName}-coorganizer' and wait_event_type = 'Lock') then 'COORGANIZER_B_WAITING' else 'COORGANIZER_B_NOT_WAITING' end;`, "COORGANIZER_B_WAITING");
  console.log("PROOF_PHASE=attendance_coorganizer_writer_b_waiting PASS");
  const [coorganizerResultA, coorganizerResultB] = await Promise.all([coorganizerWriterA, coorganizerWriterB]);
  console.log(`PROOF_PHASE=attendance_coorganizer_results A=${JSON.stringify(coorganizerResultA.stdout.trim())} B=${JSON.stringify(coorganizerResultB.stdout.trim())}`);
  assert.match(coorganizerResultA.stdout, /"alreadyProcessed"\s*:\s*false/u, "the first serialized mutation owns the audited request");
  assert.match(coorganizerResultB.stdout, /"alreadyProcessed"\s*:\s*true/u, "the second session receives the exact idempotent result");
  const persistedCoorganizer = await run(`select e.revision::text || ':' || count(a.id)::text || ':' || (select count(*)::text from public.action_organizers where action_id = '${actionId}'::uuid and organizer_clerk_id = 'concurrent-coorganizer') from public.action_attendance_entries e left join public.action_attendance_entry_audit a on a.action_id = e.action_id and a.entry_id = e.id and a.request_id = '${attendanceRequestId}'::uuid where e.action_id = '${actionId}'::uuid and e.id = '${attendanceEntryId}'::uuid group by e.revision;`);
  console.log(`PROOF_PHASE=attendance_coorganizer_persisted STATE=${persistedCoorganizer.stdout.trim()}`);
  assert.equal(persistedCoorganizer.stdout.trim(), "2:1:1", "concurrent exact retries persist one entry revision, one audit and one organizer relation");
  console.log("EXECUTED_DB_CONTRACT: Action organizer two-session grants preserve both relations and audit rows; attendance coorganizer exact retries serialize to one mutation.");
} catch (error) {
  const detail = error instanceof Error ? error.message.replace(/\s+/gu, " ").slice(0, 1200) : String(error).slice(0, 1200);
  console.error(`PROOF_PHASE=organizer_concurrency SQLSTATE=PROCESS_FAILURE DETAIL=${detail}`);
  throw error;
} finally {
  await run(cleanup);
}
