import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runLocalPsqlQuery } from "./supabase-local-psql.mjs";

const owner = "spogomi-chat-race-owner";
const member = "spogomi-chat-race-member";
const actionId = "a2000000-0000-4000-8000-000000000001";
const eventId = "b2000000-0000-4000-8000-000000000001";
const participantId = "c2000000-0000-4000-8000-000000000001";
const CONCURRENCY_QUERY_TIMEOUT_MS = 20_000;
const CONCURRENCY_SYNC_TIMEOUT_MS = 10_000;
const CONCURRENCY_POLL_INTERVAL_MS = 50;

export function parseLabeledMarker(stdout, prefix) {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = String(stdout ?? "").match(new RegExp(`^\\s*${escaped}([^\\r\\n]+)$`, "m"));
  if (!match) {
    throw new Error(`Missing labeled SQL marker ${prefix} in output.`);
  }
  return match[1].trim();
}

async function defaultQuery(sql, { signal, timeoutMs = CONCURRENCY_QUERY_TIMEOUT_MS } = {}) {
  return runLocalPsqlQuery(sql, { signal, timeoutMs, rawError: true, tuplesOnly: true });
}

function startQuery(sql, query) {
  const controller = new AbortController();
  let failure;
  const promise = Promise.resolve().then(() => query(sql, { signal: controller.signal, timeoutMs: CONCURRENCY_QUERY_TIMEOUT_MS }));
  promise.catch((error) => {
    failure = error;
  });
  return {
    promise,
    settled: promise.then(
      (result) => ({ status: "fulfilled", result }),
      (error) => ({ status: "rejected", reason: error }),
    ),
    get failure() {
      return failure;
    },
    cancel: () => controller.abort(),
  };
}

async function runStage(stage, sql, query) {
  console.log(`SQL_STAGE: ${stage}`);
  try {
    return await query(sql, { timeoutMs: CONCURRENCY_QUERY_TIMEOUT_MS });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = message.match(/(?:SQLSTATE|SQL state)\s*[:=]?\s*([0-9A-Z]{5})/i)?.[1]
      ?? message.match(/ERROR:\s*([0-9A-Z]{5}):/i)?.[1]
      ?? "unknown";
    throw new Error(`PROOF_PHASE=${stage} SQLSTATE=${code} ${message.slice(0, 200)}`);
  }
}

async function waitForDatabaseObservation(
  sql,
  marker,
  description,
  { query, command, timeoutMs = CONCURRENCY_SYNC_TIMEOUT_MS, pollIntervalMs = CONCURRENCY_POLL_INTERVAL_MS },
) {
  const deadline = Date.now() + timeoutMs;
  let lastObservation = "none";
  while (Date.now() < deadline) {
    if (command?.failure) throw command.failure;
    const observationController = new AbortController();
    const remaining = Math.max(1, deadline - Date.now());
    const observationTimeout = setTimeout(() => observationController.abort(), remaining);
    const observation = Promise.resolve()
      .then(() => query(sql, { signal: observationController.signal, timeoutMs: remaining }))
      .then(
        (result) => ({ type: "observation", result }),
        (error) => ({ type: "observation-error", error }),
      );
    const commandState = command?.settled.then((result) =>
      result.status === "rejected"
        ? { type: "command-error", error: result.reason }
        : { type: "command-completed" },
    );
    let outcome;
    try {
      outcome = await Promise.race([observation, commandState].filter(Boolean));
    } finally {
      clearTimeout(observationTimeout);
    }
    if (outcome.type === "command-error" || outcome.type === "command-completed") {
      observationController.abort();
      await observation;
      if (outcome.type === "command-error") throw outcome.error;
      throw new Error(`${description} command completed before the expected observation`);
    }
    if (outcome.type === "observation-error") {
      throw outcome.error;
    }
    lastObservation = outcome.result?.stdout ?? "";
    if (lastObservation.includes(marker)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
  throw new Error(`Timed out waiting for ${description} (${marker}); last=${lastObservation.trim()}`);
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

function blockingProbeSql(holderApp, blockedApp) {
  return `
    select case when exists (
      select 1
      from pg_stat_activity blocked
      join pg_stat_activity holder on holder.application_name = '${holderApp}'
      where blocked.application_name = '${blockedApp}'
        and blocked.wait_event_type = 'Lock'
        and holder.pid = any(pg_blocking_pids(blocked.pid))
    ) then 'BLOCKING_CONFIRMED' else 'NOT_BLOCKING' end;
  `;
}

function holderSleepProbeSql(holderApp) {
  return `
    select case when exists (
      select 1
      from pg_stat_activity
      where application_name = '${holderApp}'
        and state = 'active'
        and wait_event = 'PgSleep'
    ) then 'HOLDER_LOCKED' else 'HOLDER_NOT_LOCKED' end;
  `;
}

export async function runSpogomiEventChatConcurrencyProof({
  query = defaultQuery,
  timeoutMs = CONCURRENCY_SYNC_TIMEOUT_MS,
  pollIntervalMs = CONCURRENCY_POLL_INTERVAL_MS,
} = {}) {
  let primaryError = null;
  try {
    await runStage("cleanup-start", cleanup, query);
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
    `, query);

    // Order 1: Withdrawal holds row lock on spogomi_participants; concurrent send blocks on FOR SHARE and returns NULL.
    const o1HolderApp = "spogomi-chat-o1-withdraw";
    const o1BlockedApp = "spogomi-chat-o1-send";
    const o1Withdraw = startQuery(`
      begin;
      set local role postgres;
      select set_config('application_name', '${o1HolderApp}', true);
      update public.spogomi_participants set registration_status = 'withdrawn' where id = '${participantId}'::uuid;
      select pg_sleep(1.5);
      commit;
    `, query);
    await waitForDatabaseObservation(holderSleepProbeSql(o1HolderApp), "HOLDER_LOCKED", "order1 withdrawal lock", {
      query,
      command: o1Withdraw,
      timeoutMs,
      pollIntervalMs,
    });
    const o1Send = startQuery(`
      begin;
      ${serviceClaims}
      select set_config('application_name', '${o1BlockedApp}', true);
      select 'CHAT_RACE_RESULT:' || coalesce(public.send_spogomi_chat_message_for_server('${member}', '${eventId}'::uuid, 'general', 'race-withdraw-first')::text, 'NULL');
      commit;
    `, query);
    await waitForDatabaseObservation(blockingProbeSql(o1HolderApp, o1BlockedApp), "BLOCKING_CONFIRMED", "order1 send blocked by withdrawal", {
      query,
      command: o1Send,
      timeoutMs,
      pollIntervalMs,
    });
    await o1Withdraw.promise;
    const o1SendResult = await o1Send.promise;
    assert.equal(parseLabeledMarker(o1SendResult.stdout, "CHAT_RACE_RESULT:"), "NULL", "send serialized after concurrent withdrawal must return NULL");

    const countOrder1Res = await runStage("order1-verify-count", `
      select 'CHAT_RACE_COUNT:' || count(*)::int from public.app_messages where spogomi_event_id = '${eventId}'::uuid and content = 'race-withdraw-first';
    `, query);
    assert.equal(parseLabeledMarker(countOrder1Res.stdout, "CHAT_RACE_COUNT:"), "0", "withdrawn user message must not be persisted");

    // Restore participant to registered for Order 2.
    await runStage("restore-registered", `
      begin;
      set local role postgres;
      update public.spogomi_participants set registration_status = 'registered' where id = '${participantId}'::uuid;
      commit;
    `, query);

    // Order 2: Send holds FOR SHARE lock; concurrent withdrawal blocks on lock, then revokes subsequent reads.
    const o2HolderApp = "spogomi-chat-o2-send";
    const o2BlockedApp = "spogomi-chat-o2-withdraw";
    const o2Send = startQuery(`
      begin;
      ${serviceClaims}
      select set_config('application_name', '${o2HolderApp}', true);
      select 'CHAT_RACE_RESULT:' || coalesce(public.send_spogomi_chat_message_for_server('${member}', '${eventId}'::uuid, 'general', 'race-send-first')::text, 'NULL');
      select pg_sleep(1.5);
      commit;
    `, query);
    await waitForDatabaseObservation(holderSleepProbeSql(o2HolderApp), "HOLDER_LOCKED", "order2 send lock", {
      query,
      command: o2Send,
      timeoutMs,
      pollIntervalMs,
    });
    const o2Withdraw = startQuery(`
      begin;
      set local role postgres;
      select set_config('application_name', '${o2BlockedApp}', true);
      update public.spogomi_participants set registration_status = 'withdrawn' where id = '${participantId}'::uuid;
      commit;
    `, query);
    await waitForDatabaseObservation(blockingProbeSql(o2HolderApp, o2BlockedApp), "BLOCKING_CONFIRMED", "order2 withdrawal blocked by send", {
      query,
      command: o2Withdraw,
      timeoutMs,
      pollIntervalMs,
    });
    const o2SendResult = await o2Send.promise;
    await o2Withdraw.promise;
    assert.match(parseLabeledMarker(o2SendResult.stdout, "CHAT_RACE_RESULT:"), /^[0-9a-f-]{36}$/i, "send holding FOR SHARE before withdrawal must succeed");

    const readAfterWithdrawRes = await runStage("order2-verify-revoked-read", `
      begin;
      ${serviceClaims}
      select 'CHAT_RACE_READ:' || coalesce(public.read_spogomi_chat_room_for_server('${member}', '${eventId}'::uuid, 'general')::text, 'NULL');
      commit;
    `, query);
    assert.equal(parseLabeledMarker(readAfterWithdrawRes.stdout, "CHAT_RACE_READ:"), "NULL", "subsequent read after withdrawal must be revoked");

    // Restore participant to registered for Order 3.
    await runStage("restore-for-cancel-race", `
      begin;
      set local role postgres;
      update public.spogomi_participants set registration_status = 'registered' where id = '${participantId}'::uuid;
      commit;
    `, query);

    // Order 3: Event cancellation holds lock on spogomi_events; concurrent send blocks on FOR SHARE and returns NULL.
    const o3HolderApp = "spogomi-chat-o3-cancel";
    const o3BlockedApp = "spogomi-chat-o3-send";
    const o3Cancel = startQuery(`
      begin;
      set local role postgres;
      select set_config('application_name', '${o3HolderApp}', true);
      update public.spogomi_events set state = 'cancelled' where id = '${eventId}'::uuid;
      select pg_sleep(1.5);
      commit;
    `, query);
    await waitForDatabaseObservation(holderSleepProbeSql(o3HolderApp), "HOLDER_LOCKED", "order3 cancel lock", {
      query,
      command: o3Cancel,
      timeoutMs,
      pollIntervalMs,
    });
    const o3Send = startQuery(`
      begin;
      ${serviceClaims}
      select set_config('application_name', '${o3BlockedApp}', true);
      select 'CHAT_RACE_RESULT:' || coalesce(public.send_spogomi_chat_message_for_server('${member}', '${eventId}'::uuid, 'general', 'race-cancel-first')::text, 'NULL');
      commit;
    `, query);
    await waitForDatabaseObservation(blockingProbeSql(o3HolderApp, o3BlockedApp), "BLOCKING_CONFIRMED", "order3 send blocked by cancellation", {
      query,
      command: o3Send,
      timeoutMs,
      pollIntervalMs,
    });
    await o3Cancel.promise;
    const o3SendResult = await o3Send.promise;
    assert.equal(parseLabeledMarker(o3SendResult.stdout, "CHAT_RACE_RESULT:"), "NULL", "send serialized after concurrent cancellation must return NULL");

    const readCancelledRes = await runStage("order3-verify-readonly-read", `
      begin;
      ${serviceClaims}
      select 'CHAT_RACE_STATE:' || coalesce(public.read_spogomi_chat_room_for_server('${member}', '${eventId}'::uuid, 'general')->'event'->>'state', 'NULL');
      commit;
    `, query);
    assert.equal(parseLabeledMarker(readCancelledRes.stdout, "CHAT_RACE_STATE:"), "cancelled", "cancelled event room remains readable in read-only mode");

    console.log("EXECUTED_DB_CONTRACT: SPOGOMI event chat two-session withdrawal and state-change serialization passed.");
  } catch (error) {
    primaryError = error instanceof Error ? error : new Error(String(error));
    throw primaryError;
  } finally {
    try {
      await runStage("cleanup-end", cleanup, query);
    } catch (cleanupError) {
      const err = cleanupError instanceof Error ? cleanupError : new Error(String(cleanupError));
      if (!primaryError) {
        throw err;
      }
      throw new Error(`${primaryError.message}; cleanup failed: ${err.message}`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runSpogomiEventChatConcurrencyProof();
}
