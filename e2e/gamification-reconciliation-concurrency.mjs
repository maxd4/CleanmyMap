import assert from "node:assert/strict";
import { resolveLocalEphemeralDbUrl, runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const userId = "m7c-concurrent-user";
const sourceId = "m7c-concurrent-source";
const barrierKeys = { first: 918273646001n, second: 918273646002n };

async function runQuery(sql, { timeoutMs = 20_000 } = {}) {
  return runLocalPsqlQuery(sql, { timeoutMs, errorLabel: "Gamification PostgreSQL concurrency query failed" });
}

async function assertEphemeralDestination() {
  await resolveLocalEphemeralDbUrl();
}

const cleanupSql = `
begin;
set local role postgres;
delete from public.app_notifications where user_id = '${userId}';
delete from public.progression_events where user_id = '${userId}';
delete from public.progression_profiles where user_id = '${userId}';
commit;
`;

function barrierSql(participant, ownKey, otherKey) {
  return `
select pg_advisory_lock(${ownKey});
do $$
declare
  v_ready boolean := false;
  v_attempt integer;
begin
  for v_attempt in 1..200 loop
    if pg_try_advisory_lock(${otherKey}) then
      perform pg_advisory_unlock(${otherKey});
      perform pg_sleep(0.05);
    else
      v_ready := true;
      exit;
    end if;
  end loop;
  if not v_ready then
    raise exception 'M7C concurrency barrier timed out for ${participant}';
  end if;
  perform pg_sleep(0.15);
  raise notice 'M7C_CONCURRENCY_READY=${participant} pid=%', pg_backend_pid();
end;
$$;
`;
}

function sessionSql(participant, ownKey, otherKey) {
  return `
begin;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"system"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
${barrierSql(participant, ownKey, otherKey)}
do $$
declare
  v_result jsonb;
begin
  v_result := public.apply_gamification_reconciliation(
    '${userId}',
    '[]'::jsonb,
    '[{"event_type":"engagement_milestone_unlock","source_table":"engagement_composite","source_id":"engagement_milestone:terrain_cartographie:once","status_phase":"validated","weight":1,"xp_base":0.5,"xp_awarded":0.5,"occurred_on":"2026-10-26","metadata":{"gamificationEngine":"CURRENT_RECONCILABLE","logicalId":"${userId}:engagement_milestone:terrain_cartographie:engagement_composite:engagement_milestone:terrain_cartographie:once::validated","mechanicId":"engagement_milestone:terrain_cartographie","policyVersion":"engagement-expansion-v1","proofs":[{"kind":"participation","sourceTable":"action_participants","sourceId":"${sourceId}-participant","occurredOn":"2026-10-25"},{"kind":"cartography","sourceTable":"action_geometry_contributions","sourceId":"${sourceId}-geometry","occurredOn":"2026-10-26"}]}}]'::jsonb,
    '[]'::jsonb,
    '{}'::bigint[],
    null,
    '{"xp_total":0.5,"xp_pending":0,"xp_validated":0.5,"current_level":1,"potential_level":1,"current_applied_rules_revision":18}'::jsonb,
    '{"reconciliationId":"m7c-concurrent-receipt","occurredAt":"2026-10-26T12:00:00Z","hasUserVisibleChanges":true}'::jsonb,
    null
  );
  raise notice 'M7C_CONCURRENCY_RESULT=${participant} status=% reason=%', v_result ->> 'status', v_result ->> 'reason';
end;
$$;
select pg_sleep(0.2);
select pg_advisory_unlock(${ownKey});
commit;
`;
}

function output(result) {
  return `${result.value?.stdout ?? ""}\n${result.value?.stderr ?? ""}`;
}

async function main() {
  await assertEphemeralDestination();
  await runQuery(cleanupSql);
  const results = await Promise.allSettled([
    runQuery(sessionSql("A", barrierKeys.first, barrierKeys.second)),
    runQuery(sessionSql("B", barrierKeys.second, barrierKeys.first)),
  ]);
  const rejected = results.filter((result) => result.status === "rejected");
  if (rejected.length > 0) {
    throw new Error(rejected.map((result) => result.reason?.message ?? String(result.reason)).join("\n"));
  }

  const outputs = results.map(output);
  const ready = outputs.flatMap((value) => [...value.matchAll(/M7C_CONCURRENCY_READY=[^ ]+ pid=(\d+)/g)]);
  assert.equal(ready.length, 2, "both PostgreSQL sessions must reach the barrier");
  assert.equal(new Set(ready.map((match) => match[1])).size, 2, "the proof must use two PostgreSQL backends");
  assert.equal(outputs.filter((value) => /M7C_CONCURRENCY_RESULT=[^ ]+ status=applied/.test(value)).length, 1, "exactly one same-user reconciliation may apply");
  assert.equal(outputs.filter((value) => /M7C_CONCURRENCY_RESULT=[^ ]+ status=conflict/.test(value)).length, 1, "the stale same-user reconciliation must conflict");
  assert.equal(outputs.filter((value) => /reason=profile_created_after_snapshot/.test(value)).length, 1, "the losing session must observe the profile CAS conflict");

  const finalState = await runQuery(`
select json_build_object(
  'events', (select count(*) from public.progression_events where user_id = '${userId}' and event_type = 'engagement_milestone_unlock' and source_table = 'engagement_composite' and source_id = 'engagement_milestone:terrain_cartographie:once'),
  'profiles', (select count(*) from public.progression_profiles where user_id = '${userId}'),
  'receipts', (select count(*) from public.app_notifications where user_id = '${userId}' and type = 'gamification_reconciliation'),
  'xp_validated', (select xp_validated from public.progression_profiles where user_id = '${userId}')
) as result;
`);
  assert.match(finalState.stdout, /"events"\s*:\s*1/);
  assert.match(finalState.stdout, /"profiles"\s*:\s*1/);
  assert.match(finalState.stdout, /"receipts"\s*:\s*1/);
  assert.match(finalState.stdout, /"xp_validated"\s*:\s*0\.5/);

  await runQuery(cleanupSql);
  console.log("EXECUTED_DB_CONTRACT: Gamification reconciliation two-session lock, CAS, atomicity and idempotence passed.");
}

main().catch(async (error) => {
  try {
    await runQuery(cleanupSql);
  } catch (cleanupError) {
    console.error(cleanupError);
  }
  console.error(error);
  process.exitCode = 1;
});
