import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { runLocalPsqlQuery } from "../../../../e2e/supabase-local-psql.mjs";

const token = randomUUID().replaceAll("-", "").slice(0, 20);
const ownerA = `profiles-handle-race-a-${token}`;
const ownerB = `profiles-handle-race-b-${token}`;
const handle = `race_${token}`;
const initialA = `owner_${token}a`;
const initialB = `owner_${token}b`;
const applicationA = `profiles_handle_race_a_${token}`;
const applicationB = `profiles_handle_race_b_${token}`;
const pauseMs = 2_000;
const deadlineMs = Date.now() + 10_000;

async function query(sql, { tuplesOnly = false } = {}) {
  return runLocalPsqlQuery(sql, { rawError: true, timeoutMs: 15_000, tuplesOnly });
}

async function waitForActivity(predicateSql, label) {
  while (Date.now() < deadlineMs) {
    const result = await query(predicateSql, { tuplesOnly: true });
    if (result.stdout.trim() === "1") return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for PostgreSQL ${label} activity`);
}

const setup = `
  set role service_role;
  select set_config('request.jwt.claims', '{"role":"service_role","sub":"profiles-handle-race-setup"}', false);
  insert into public.profiles (id, display_name, role_label, display_name_mode, metadata, leaderboard_public_opt_in, handle)
  values
    ('${ownerA}', '${initialA}', 'benevole', 'pseudo', '{}'::jsonb, false, '${initialA}'),
    ('${ownerB}', '${initialB}', 'benevole', 'pseudo', '{}'::jsonb, false, '${initialB}');
`;

const cleanup = `
  delete from public.profiles where id = any(array['${ownerA}', '${ownerB}']::text[]);
`;

let writerA;
let writerB;
let writerAOutcome;
let writerBOutcome;
try {
  await query(setup);

  writerA = query(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"${ownerA}"}', true);
    select set_config('application_name', '${applicationA}', true);
    select * from public.change_profile_handle('${ownerA}', '${handle}');
    select pg_sleep(${pauseMs / 1000});
    commit;
  `);
  writerAOutcome = writerA.then(
    (value) => ({ status: "fulfilled", value }),
    (reason) => ({ status: "rejected", reason }),
  );

  await waitForActivity(
    `select count(*)::text from pg_stat_activity where application_name = '${applicationA}' and state = 'active' and query ilike '%pg_sleep%'`,
    "first writer lock holder",
  );

  writerB = query(`
    begin;
    set local role service_role;
    select set_config('request.jwt.claims', '{"role":"service_role","sub":"${ownerB}"}', true);
    select set_config('application_name', '${applicationB}', true);
    select * from public.change_profile_handle('${ownerB}', '${handle}');
    commit;
  `);
  writerBOutcome = writerB.then(
    (value) => ({ status: "fulfilled", value }),
    (reason) => ({ status: "rejected", reason }),
  );

  await waitForActivity(
    `select count(*)::text from pg_stat_activity where application_name = '${applicationB}' and state = 'active' and wait_event_type = 'Lock'`,
    "second writer unique-index wait",
  );

  const firstWriter = await writerAOutcome;
  assert.equal(firstWriter.status, "fulfilled", firstWriter.reason?.message);
  const secondWriter = await writerBOutcome;
  assert.equal(secondWriter.status, "rejected", "the second writer must lose the unique-handle race");
  assert.match(secondWriter.reason.message, /ERROR:\s+PTH02:/u);

  const persisted = await query(
    `select id || ':' || coalesce(handle, '<null>') from public.profiles where id = any(array['${ownerA}', '${ownerB}']::text[]) order by id`,
    { tuplesOnly: true },
  );
  assert.deepEqual(persisted.stdout.trim().split(/\r?\n/u), [
    `${ownerA}:${handle}`,
    `${ownerB}:${initialB}`,
  ]);
  console.log("EXECUTED_DB_CONTRACT: service-only handle RPC serialized two competing reservations and preserved both profile identities.");
} finally {
  await Promise.allSettled([writerA, writerB].filter(Boolean));
  await query(cleanup);
}
