import assert from "node:assert/strict";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const owner = "spogomi-chat-race-owner";
const member = "spogomi-chat-race-member";
const actionId = "a2000000-0000-4000-8000-000000000001";
const eventId = "b2000000-0000-4000-8000-000000000001";
const participantId = "c2000000-0000-4000-8000-000000000001";

const run = (sql, timeoutMs = 20_000) => runLocalPsqlQuery(sql, { timeoutMs, rawError: true, tuplesOnly: true });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runStage(stage, sql, timeoutMs = 20_000) {
  console.log(`SQL_STAGE: ${stage}`);
  try {
    return await run(sql, timeoutMs);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = message.match(/(?:SQLSTATE|SQL state)\s*[:=]?\s*([0-9A-Z]{5})/i)?.[1]
      ?? message.match(/ERROR:\s*([0-9A-Z]{5}):/i)?.[1]
      ?? "unknown";
    throw new Error(`PROOF_PHASE=${stage} SQLSTATE=${code} ${message.slice(0, 200)}`);
  }
}

async function waitForActivity(marker, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await run(`select count(*)::int from pg_stat_activity where pid <> pg_backend_pid() and query like '%${marker}%';`);
    if (Number.parseInt(res.stdout.trim(), 10) > 0) return;
    await pause(50);
  }
  throw new Error(`Timed out waiting for PostgreSQL activity marker ${marker}`);
}

const serviceClaims = `
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role","sub":"service-role"}',true);
select set_config('request.jwt.claim.role','service_role',true);
`;

const cleanup = `
begin;
set local role postgres;
delete from public.app_messages where spogomi_event_id = '${eventId}'::uuid;
delete from public.spogomi_participants where event_id = '${eventId}'::uuid;
delete from public.spogomi_events where id = '${eventId}'::uuid;
delete from public.actions where id = '${actionId}'::uuid;
delete from public.profiles where id in ('${owner}', '${member}');
commit;
`;

try {
  await runStage("cleanup-start", cleanup);
  await runStage("fixture-setup", `
    begin;
    set local role postgres;
    insert into public.profiles (id, display_name, role_label) values
      ('${owner}', 'Race owner', 'coordinateur'),
      ('${member}', 'Race member', 'benevole')
    on conflict (id) do nothing;
    insert into public.actions (id, created_by_clerk_id, action_date, location_label, status) values
      ('${actionId}'::uuid, '${owner}', current_date, 'Synthetic race action', 'pending');
    insert into public.spogomi_events (id, action_id, created_by_clerk_id, name, location_label, mode, state, starts_at, regulation_version, public_visibility) values
      ('${eventId}'::uuid, '${actionId}'::uuid, '${owner}', 'Race event', 'Paris', 'casual', 'registration_open', now(), 'chat-v1', 'published');
    ${serviceClaims}
    select public.spogomi_ensure_parent_divisions('${eventId}'::uuid, 'casual');
    reset role;
    set local role postgres;
    insert into public.spogomi_participants (id, event_id, external_reference, display_name, registration_status, account_link_status, clerk_id) values
      ('${participantId}'::uuid, '${eventId}'::uuid, 'race-member-ref', 'Race member', 'registered', 'verified', '${member}');
    commit;
  `);

  // Order 1: Withdrawal acquires row lock on spogomi_participants first; concurrent send blocks on FOR SHARE and must return NULL.
  const order1Withdraw = runStage("order1-withdraw-lock", `
    begin;
    set local role postgres;
    update public.spogomi_participants set registration_status = 'withdrawn' where id = '${participantId}'::uuid;
    select pg_sleep(0.5);
    commit;
  `, 25_000);
  await waitForActivity("registration_status = 'withdrawn'");
  const order1Send = await runStage("order1-send-blocked", `
    begin;
    ${serviceClaims}
    select coalesce(public.send_spogomi_chat_message_for_server('${member}', '${eventId}'::uuid, 'general', 'race-withdraw-first')::text, 'NULL');
    commit;
  `, 25_000);
  await order1Withdraw;
  assert.equal(order1Send.stdout.trim(), "NULL", "send serialized after concurrent withdrawal must return NULL");

  const countAfterOrder1 = (await runStage("order1-verify-count", `
    select count(*)::int from public.app_messages where spogomi_event_id = '${eventId}'::uuid and content = 'race-withdraw-first';
  `)).stdout.trim();
  assert.equal(countAfterOrder1, "0", "withdrawn user message must not be persisted");

  // Restore participant to registered for Order 2.
  await runStage("restore-registered", `
    begin;
    set local role postgres;
    update public.spogomi_participants set registration_status = 'registered' where id = '${participantId}'::uuid;
    commit;
  `);

  // Order 2: Send acquires FOR SHARE lock on spogomi_participants first; concurrent withdrawal blocks until send commits, then revokes subsequent reads/writes.
  const order2Send = runStage("order2-send-lock", `
    begin;
    ${serviceClaims}
    select coalesce(public.send_spogomi_chat_message_for_server('${member}', '${eventId}'::uuid, 'general', 'race-send-first')::text, 'NULL');
    select pg_sleep(0.5);
    commit;
  `, 25_000);
  await waitForActivity("race-send-first");
  const order2Withdraw = await runStage("order2-withdraw-blocked", `
    begin;
    set local role postgres;
    update public.spogomi_participants set registration_status = 'withdrawn' where id = '${participantId}'::uuid;
    commit;
  `, 25_000);
  const send2Result = await order2Send;
  await order2Withdraw;
  assert.match(send2Result.stdout.trim(), /^[0-9a-f-]{36}$/i, "send holding FOR SHARE before withdrawal must succeed");

  const readAfterWithdraw = (await runStage("order2-verify-revoked-read", `
    begin;
    ${serviceClaims}
    select coalesce(public.read_spogomi_chat_room_for_server('${member}', '${eventId}'::uuid, 'general')::text, 'NULL');
    commit;
  `)).stdout.trim();
  assert.equal(readAfterWithdraw, "NULL", "subsequent read after withdrawal must be revoked");

  // Restore participant to registered for Order 3 (event state change to cancelled).
  await runStage("restore-for-cancel-race", `
    begin;
    set local role postgres;
    update public.spogomi_participants set registration_status = 'registered' where id = '${participantId}'::uuid;
    commit;
  `);

  // Order 3: Event state transition to 'cancelled' acquires row lock on spogomi_events; concurrent send blocks on FOR SHARE and must return NULL while read remains available.
  const order3Cancel = runStage("order3-cancel-lock", `
    begin;
    set local role postgres;
    update public.spogomi_events set state = 'cancelled' where id = '${eventId}'::uuid;
    select pg_sleep(0.5);
    commit;
  `, 25_000);
  await waitForActivity("set state = 'cancelled'");
  const order3Send = await runStage("order3-send-blocked", `
    begin;
    ${serviceClaims}
    select coalesce(public.send_spogomi_chat_message_for_server('${member}', '${eventId}'::uuid, 'general', 'race-cancel-first')::text, 'NULL');
    commit;
  `, 25_000);
  await order3Cancel;
  assert.equal(order3Send.stdout.trim(), "NULL", "send serialized after concurrent event cancellation must return NULL");

  const readCancelled = (await runStage("order3-verify-readonly-read", `
    begin;
    ${serviceClaims}
    select public.read_spogomi_chat_room_for_server('${member}', '${eventId}'::uuid, 'general')->'event'->>'state';
    commit;
  `)).stdout.trim();
  assert.equal(readCancelled, "cancelled", "cancelled event room remains readable in read-only mode");

  console.log("EXECUTED_DB_CONTRACT: SPOGOMI event chat two-session withdrawal and state-change serialization passed.");
} finally {
  await runStage("cleanup-end", cleanup).catch((err) => {
    console.error("Cleanup failed:", err);
  });
}
