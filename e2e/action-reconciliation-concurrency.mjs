import assert from "node:assert/strict";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const actionId = "d0000000-0000-4000-8000-000000000010";
const writerAName = "cmm-brigade-reconciliation-writer-a";
const writerBName = "cmm-brigade-reconciliation-writer-b";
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

const mapping = `[
  {"action_id":"${actionId}","expected_action_date":"2026-05-10","expected_volunteers_count":2,"expected_waste_kg":1,"expected_cigarette_butts":4,"collectors_count":2}
 ]`;
const cleanup = `
begin;
delete from public.actions
 where id = '${actionId}'::uuid
   and created_by_clerk_id = 'synthetic-reconciliation-concurrency';
commit;
`;

let writerA;
let writerB;
try {
  await run(cleanup);
  await run(`
    begin;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"synthetic-reconciliation-concurrency"}', true);
    select set_config('request.jwt.claim.role', 'service_role', true);
    insert into public.actions (
      id, created_by_clerk_id, actor_name, action_date, location_label,
      waste_kg, cigarette_butts, volunteers_count, duration_minutes,
      status, action_phase, moderation_visibility, data_provenance, notes
    ) values (
      '${actionId}'::uuid, 'synthetic-reconciliation-concurrency', 'Synthetic concurrency fixture',
      '2026-05-10', 'Synthetic concurrent reconciliation', 1, 4, 2, 60,
      'approved', 'post_action_complete', 'visible', 'test',
      '[cmm-meta]{"associationName":"La Brigade Verte Paris","fixtureMarker":"concurrency"}'
    );
    commit;
  `);

  writerA = run(`
    begin;
    select set_config('application_name', '${writerAName}', true);
    select private.apply_brigade_verte_action_reconciliation('${mapping}'::jsonb);
    select pg_sleep(1.5);
    commit;
  `);
  await waitForActivity(`
    select case when exists (
      select 1 from pg_stat_activity
       where application_name = '${writerAName}' and state = 'active' and wait_event = 'PgSleep'
    ) then 'RECONCILIATION_LOCK_HELD' else 'RECONCILIATION_LOCK_NOT_HELD' end;
  `, "RECONCILIATION_LOCK_HELD");

  writerB = run(`
    begin;
    select set_config('application_name', '${writerBName}', true);
    select private.apply_brigade_verte_action_reconciliation('${mapping}'::jsonb);
    commit;
  `);
  await waitForActivity(`
    select case when exists (
      select 1 from pg_stat_activity
       where application_name = '${writerBName}' and wait_event_type = 'Lock'
    ) then 'RECONCILIATION_WAIT_OBSERVED' else 'RECONCILIATION_NO_WAIT' end;
  `, "RECONCILIATION_WAIT_OBSERVED");

  const [first, second] = await Promise.all([writerA, writerB]);
  assert.match(first.stdout, /\b1\b/, "the first writer applies the synthetic reconciliation");
  assert.match(second.stdout, /\b0\b/, "the serialized retry observes an already reconciled row");

  const finalState = await run(`
    select case when organizer_type = 'association'
      and organizer_id = 'association-brigade-verte-paris'
      and organizer_name = 'Brigade Verte Paris'
      and collectors_count = 2
      and (regexp_match(notes, '(?m)^\\[cmm-meta\\]([^\\r\\n]*)'))[1]::jsonb ->> 'collectorsCountProvenance' = 'historical_default_accepted'
    then 'RECONCILIATION_CONCURRENCY_PRESERVED'
    else 'RECONCILIATION_CONCURRENCY_BROKEN' end
    from public.actions where id = '${actionId}'::uuid;
  `);
  assert.match(finalState.stdout, /RECONCILIATION_CONCURRENCY_PRESERVED/);
  console.log("Brigade Verte reconciliation two-session lock, idempotence and preservation contract passed.");
} finally {
  if (writerA) await writerA.catch(() => undefined);
  if (writerB) await writerB.catch(() => undefined);
  await run(cleanup);
}
