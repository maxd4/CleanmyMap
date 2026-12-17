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

function startQuery(sql, query, activeQueries) {
  const controller = new AbortController();
  let failure;
  const promise = Promise.resolve().then(() => query(sql, { signal: controller.signal, timeoutMs: CONCURRENCY_QUERY_TIMEOUT_MS }));
  const handle = {
    promise,
    settled: null,
    get failure() {
      return failure;
    },
    cancel: () => controller.abort(),
  };
  handle.settled = promise.then(
    (result) => {
      activeQueries?.delete(handle);
      return { status: "fulfilled", result };
    },
    (error) => {
      failure = error;
      activeQueries?.delete(handle);
      return { status: "rejected", reason: error };
    },
  );
  activeQueries?.add(handle);
  return handle;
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
${serviceClaims}
reset role;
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

async function runSerializedOrder({
  gateApp,
  holderApp,
  blockedApp,
  lockKey,
  holderSql,
  blockedSql,
  gateLabel,
  holderLabel,
  blockedLabel,
  query,
  activeQueries,
  timeoutMs,
  pollIntervalMs,
}) {
  const gate = startQuery(`
    select set_config('application_name', '${gateApp}', false);
    select pg_advisory_lock(${lockKey});
    select pg_sleep(15);
  `, query, activeQueries);
  await waitForDatabaseObservation(holderSleepProbeSql(gateApp), "HOLDER_LOCKED", gateLabel, {
    query,
    command: gate,
    timeoutMs,
    pollIntervalMs,
  });

  const holder = startQuery(holderSql, query, activeQueries);
  await waitForDatabaseObservation(blockingProbeSql(gateApp, holderApp), "BLOCKING_CONFIRMED", holderLabel, {
    query,
    command: holder,
    timeoutMs,
    pollIntervalMs,
  });

  const blocked = startQuery(blockedSql, query, activeQueries);
  await waitForDatabaseObservation(blockingProbeSql(holderApp, blockedApp), "BLOCKING_CONFIRMED", blockedLabel, {
    query,
    command: blocked,
    timeoutMs,
    pollIntervalMs,
  });

  // Explicitly release the advisory gate once blocking is confirmed instead of waiting on a fixed sleep.
  gate.cancel();
  await gate.settled;

  const holderResult = await holder.promise;
  const blockedResult = await blocked.promise;
  return { holderResult, blockedResult };
}

export async function runSpogomiEventChatConcurrencyProof({
  query = defaultQuery,
  timeoutMs = CONCURRENCY_SYNC_TIMEOUT_MS,
  pollIntervalMs = CONCURRENCY_POLL_INTERVAL_MS,
} = {}) {
  let primaryError = null;
  const activeQueries = new Set();
  try {
    await runStage("cleanup-start", cleanup, query);
    await runStage("fixture-setup", `
      begin;
      ${serviceClaims}
      reset role;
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
    const { blockedResult: o1SendResult } = await runSerializedOrder({
      gateApp: "spogomi-chat-o1-gate",
      holderApp: "spogomi-chat-o1-withdraw",
      blockedApp: "spogomi-chat-o1-send",
      lockKey: 928173645901,
      gateLabel: "order1 gate lock",
      holderLabel: "order1 withdrawal lock",
      blockedLabel: "order1 send blocked by withdrawal",
      holderSql: `
        begin;
        set local role postgres;
        select set_config('application_name', 'spogomi-chat-o1-withdraw', true);
        update public.spogomi_participants set registration_status = 'withdrawn' where id = '${participantId}'::uuid;
        select pg_advisory_xact_lock(928173645901);
        commit;
      `,
      blockedSql: `
        begin;
        ${serviceClaims}
        select set_config('application_name', 'spogomi-chat-o1-send', true);
        select 'CHAT_RACE_RESULT:' || coalesce(public.send_spogomi_chat_message_for_server('${member}', '${eventId}'::uuid, 'general', 'race-withdraw-first')::text, 'NULL');
        commit;
      `,
      query,
      activeQueries,
      timeoutMs,
      pollIntervalMs,
    });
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
    const { holderResult: o2SendResult } = await runSerializedOrder({
      gateApp: "spogomi-chat-o2-gate",
      holderApp: "spogomi-chat-o2-send",
      blockedApp: "spogomi-chat-o2-withdraw",
      lockKey: 928173645902,
      gateLabel: "order2 gate lock",
      holderLabel: "order2 send lock",
      blockedLabel: "order2 withdrawal blocked by send",
      holderSql: `
        begin;
        ${serviceClaims}
        select set_config('application_name', 'spogomi-chat-o2-send', true);
        select 'CHAT_RACE_RESULT:' || coalesce(public.send_spogomi_chat_message_for_server('${member}', '${eventId}'::uuid, 'general', 'race-send-first')::text, 'NULL');
        select pg_advisory_xact_lock(928173645902);
        commit;
      `,
      blockedSql: `
        begin;
        set local role postgres;
        select set_config('application_name', 'spogomi-chat-o2-withdraw', true);
        update public.spogomi_participants set registration_status = 'withdrawn' where id = '${participantId}'::uuid;
        commit;
      `,
      query,
      activeQueries,
      timeoutMs,
      pollIntervalMs,
    });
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
    const { blockedResult: o3SendResult } = await runSerializedOrder({
      gateApp: "spogomi-chat-o3-gate",
      holderApp: "spogomi-chat-o3-cancel",
      blockedApp: "spogomi-chat-o3-send",
      lockKey: 928173645903,
      gateLabel: "order3 gate lock",
      holderLabel: "order3 cancel lock",
      blockedLabel: "order3 send blocked by cancellation",
      holderSql: `
        begin;
        set local role postgres;
        select set_config('application_name', 'spogomi-chat-o3-cancel', true);
        update public.spogomi_events set state = 'cancelled' where id = '${eventId}'::uuid;
        select pg_advisory_xact_lock(928173645903);
        commit;
      `,
      blockedSql: `
        begin;
        ${serviceClaims}
        select set_config('application_name', 'spogomi-chat-o3-send', true);
        select 'CHAT_RACE_RESULT:' || coalesce(public.send_spogomi_chat_message_for_server('${member}', '${eventId}'::uuid, 'general', 'race-cancel-first')::text, 'NULL');
        commit;
      `,
      query,
      activeQueries,
      timeoutMs,
      pollIntervalMs,
    });
    assert.equal(parseLabeledMarker(o3SendResult.stdout, "CHAT_RACE_RESULT:"), "NULL", "send serialized after concurrent cancellation must return NULL");

    const readCancelledRes = await runStage("order3-verify-readonly-read", `
      begin;
      ${serviceClaims}
      select 'CHAT_RACE_STATE:' || coalesce(public.read_spogomi_chat_room_for_server('${member}', '${eventId}'::uuid, 'general')->'event'->>'state', 'NULL');
      commit;
    `, query);
    assert.equal(parseLabeledMarker(readCancelledRes.stdout, "CHAT_RACE_STATE:"), "cancelled", "cancelled event room remains readable in read-only mode");
  } catch (error) {
    primaryError = error instanceof Error ? error : new Error(String(error));
    throw primaryError;
  } finally {
    const pending = [...activeQueries];
    for (const handle of pending) {
      handle.cancel();
    }
    if (pending.length > 0) {
      await Promise.allSettled(pending.map((handle) => handle.settled));
    }
    try {
      await runStage("cleanup-end", cleanup, query);
    } catch (cleanupError) {
      const err = cleanupError instanceof Error ? cleanupError : new Error(String(cleanupError));
      if (!primaryError) {
        throw err;
      }
      throw new Error(`${primaryError.message}; cleanup failed: ${err.message}`);
    }
    if (!primaryError) {
      console.log("EXECUTED_DB_CONTRACT: SPOGOMI event chat two-session withdrawal and state-change serialization passed.");
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runSpogomiEventChatConcurrencyProof();
}
