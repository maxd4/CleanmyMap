import assert from "node:assert/strict";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const actionId = "33333333-3333-4333-8333-333333333491";
const addRequestId = "33333333-3333-4333-8333-333333333493";
const firstMoveRequestId = "33333333-3333-4333-8333-333333333494";
const concurrentMoveRequestId = "33333333-3333-4333-8333-333333333495";
const replayMoveRequestId = concurrentMoveRequestId;
const writerAName = "attendance-composition-writer-a";
const writerBName = "attendance-composition-writer-b";
const run = (sql, timeoutMs = 15_000) => runLocalPsqlQuery(sql, { timeoutMs, rawError: true, tuplesOnly: true });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForActivity(sql, marker, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await run(sql)).stdout.includes(marker)) return;
    await pause(50);
  }
  throw new Error(`Timed out waiting for PostgreSQL activity marker ${marker}`);
}

const cleanup = `
begin;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-composition-cleanup"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
delete from public.actions where id = '${actionId}'::uuid and created_by_clerk_id = 'attendance-composition-setup';
commit;
`;

try {
  await run(cleanup);
  await run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-composition-setup"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,volunteers_count,organizer_type,preparation_data)
    values ('${actionId}'::uuid,'attendance-composition-setup',current_date+1,'Attendance composition concurrency','approved','pre_action',2,'spontaneous',
      '{"organizationalRelations":{"primaryExpectedParticipants":1,"independentExpectedParticipants":1,"coorganizers":[]}}'::jsonb);
    update public.actions set preparation_data=jsonb_set(preparation_data,'{organizationalRelations,independentExpectedParticipants}','2'::jsonb,true),volunteers_count=3 where id='${actionId}'::uuid;
    update public.actions set preparation_data=jsonb_set(preparation_data,'{organizationalRelations,independentExpectedParticipants}','1'::jsonb,true),volunteers_count=2 where id='${actionId}'::uuid;
    select public.mutate_action_attendance_team_composition('${actionId}'::uuid,'attendance-composition-owner','${addRequestId}'::uuid,'member_add',null,'[]'::jsonb,
      '{"displayLabel":"Composition member","structureKey":"00000000-0000-4000-8000-000000000001"}'::jsonb);
    select public.mutate_action_attendance_team_composition('${actionId}'::uuid,'attendance-composition-owner','${addRequestId}'::uuid,'member_add',null,'[]'::jsonb,
      '{"displayLabel":"Composition member","structureKey":"00000000-0000-4000-8000-000000000001"}'::jsonb);
    select id from public.action_attendance_entries where action_id='${actionId}'::uuid and display_label='Composition member' and deleted_at is null;
    commit;
  `);
  const entryResult = await run(`select id from public.action_attendance_entries where action_id='${actionId}'::uuid and display_label='Composition member' and deleted_at is null;`);
  const resolvedEntryId = entryResult.stdout.trim();
  assert.match(resolvedEntryId, /^[0-9a-f-]{36}$/i);
  await run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-composition-owner"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select public.assign_action_attendance_structure_with_count_sync('${actionId}'::uuid,'attendance-composition-owner','${firstMoveRequestId}'::uuid,'${resolvedEntryId}'::uuid,
      (select revision from public.action_attendance_entries where id='${resolvedEntryId}'::uuid),'00000000-0000-4000-8000-000000000002'::uuid);
    commit;
  `);

  const revisionResult = await run(`select revision from public.action_attendance_entries where id='${resolvedEntryId}'::uuid;`);
  const revision = Number(revisionResult.stdout.trim());
  assert.ok(Number.isInteger(revision) && revision > 0);
  const writerA = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-composition-a"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${writerAName}', true);
    select public.assign_action_attendance_structure_with_count_sync('${actionId}'::uuid,'attendance-composition-a','${concurrentMoveRequestId}'::uuid,'${resolvedEntryId}'::uuid,${revision},'00000000-0000-4000-8000-000000000001'::uuid);
    select pg_sleep(1.5);
    commit;
  `);
  await waitForActivity(`select case when exists(select 1 from pg_stat_activity where application_name='${writerAName}' and state='active' and wait_event='PgSleep') then 'MOVE_LOCKED' else 'MOVE_NOT_LOCKED' end;`, "MOVE_LOCKED");
  const writerB = run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-composition-b"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select set_config('application_name', '${writerBName}', true);
    select public.mutate_action_attendance_team_composition('${actionId}'::uuid,'attendance-composition-b','33333333-3333-4333-8333-333333333496'::uuid,'auto_distribute',null,'[]'::jsonb,'{"teamCount":0}'::jsonb);
    commit;
  `);
  await waitForActivity(`select case when exists(select 1 from pg_stat_activity where application_name='${writerBName}' and wait_event_type='Lock') then 'ZERO_WAITING' else 'ZERO_NOT_WAITING' end;`, "ZERO_WAITING");
  await writerA;
  await writerB;

  await run(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"attendance-composition-a"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    select public.assign_action_attendance_structure_with_count_sync('${actionId}'::uuid,'attendance-composition-a','${replayMoveRequestId}'::uuid,'${resolvedEntryId}'::uuid,${revision},'00000000-0000-4000-8000-000000000001'::uuid);
    commit;
  `);
  const final = await run(`select
    (select count(*)::text from public.action_attendance_entries where action_id='${actionId}'::uuid and deleted_at is null) || ':' ||
    (select count(*)::text from public.action_attendance_entries where action_id='${actionId}'::uuid and is_planned_slot and deleted_at is null) || ':' ||
    (select count(*)::text from public.action_attendance_entries where id='${resolvedEntryId}'::uuid and planning_structure_key='00000000-0000-4000-8000-000000000001'::uuid and planning_slot_ordinal=2 and deleted_at is null and not is_planned_slot) || ':' ||
    (select count(*)::text from public.action_attendance_entry_audit where action_id='${actionId}'::uuid and request_id='${concurrentMoveRequestId}'::uuid and operation='structure_assign') || ':' ||
    (select count(*)::text from public.action_attendance_team_audit where action_id='${actionId}'::uuid and operation='auto_distribute' and after_value->'teams'='[]'::jsonb);`);
  assert.equal(final.stdout.trim(), "3:2:1:1:1", "serialized repeat synchronization preserves the roster, moved ordinal and one audit per request");
  console.log("Action attendance composition idempotency, consumed ordinal preservation and two-session redistribution passed.");
} finally {
  await run(cleanup);
}
