import assert from "node:assert/strict";
import test from "node:test";
import { parseLabeledMarker, runSpogomiEventChatConcurrencyProof } from "./spogomi-event-chat-concurrency.mjs";

test("parseLabeledMarker extracts exact values from noisy psql transaction output", () => {
  const noisyStdout = [
    "BEGIN",
    "SET",
    "{\"role\":\"service_role\",\"sub\":\"service-role\"}",
    "service_role",
    "CHAT_RACE_RESULT:NULL",
    "COMMIT",
  ].join("\n");
  assert.equal(parseLabeledMarker(noisyStdout, "CHAT_RACE_RESULT:"), "NULL");
  assert.throws(() => parseLabeledMarker(noisyStdout, "MISSING_MARKER:"), /Missing labeled SQL marker/);
});

test("runSpogomiEventChatConcurrencyProof verifies pg_blocking_pids, service_role claims, explicit gate release, and post-cleanup marker", async () => {
  const observedApps = [];
  const stageLog = [];
  const originalLog = console.log;
  console.log = (...args) => stageLog.push(args.join(" "));
  let cleanupEndCalled = false;
  let gateAbortedCount = 0;

  const query = async (sql, { signal } = {}) => {
    if (sql.includes("insert into public.actions")) {
      assert.match(sql, /'request\.jwt\.claim\.role','service_role'/);
      assert.ok(sql.indexOf("'request.jwt.claim.role','service_role'") < sql.indexOf("set local role postgres;"));
    }
    if (sql.includes("delete from public.app_messages") && observedApps.length > 0) {
      assert.match(sql, /'request\.jwt\.claim\.role','service_role'/);
      cleanupEndCalled = true;
      return { stdout: "COMMIT\n" };
    }
    if (sql.includes("pg_advisory_lock(")) {
      await new Promise((resolve) => {
        if (signal?.aborted) {
          gateAbortedCount += 1;
          resolve();
          return;
        }
        signal?.addEventListener("abort", () => {
          gateAbortedCount += 1;
          resolve();
        }, { once: true });
      });
      return { stdout: "ABORTED\n" };
    }
    if (sql.includes("HOLDER_LOCKED")) {
      return { stdout: "HOLDER_LOCKED\n" };
    }
    if (sql.includes("BLOCKING_CONFIRMED")) {
      const match = sql.match(/blocked\.application_name = '([^']+)'/);
      if (match) observedApps.push(match[1]);
      return { stdout: "BLOCKING_CONFIRMED\n" };
    }
    if (sql.includes("race-withdraw-first") && sql.includes("CHAT_RACE_RESULT:")) {
      return { stdout: "BEGIN\nservice_role\nCHAT_RACE_RESULT:NULL\nCOMMIT\n" };
    }
    if (sql.includes("CHAT_RACE_COUNT:")) {
      return { stdout: "CHAT_RACE_COUNT:0\n" };
    }
    if (sql.includes("race-send-first") && sql.includes("CHAT_RACE_RESULT:")) {
      return { stdout: "BEGIN\nservice_role\nCHAT_RACE_RESULT:11111111-1111-4111-8111-111111111111\nCOMMIT\n" };
    }
    if (sql.includes("CHAT_RACE_READ:")) {
      return { stdout: "BEGIN\nservice_role\nCHAT_RACE_READ:NULL\nCOMMIT\n" };
    }
    if (sql.includes("race-cancel-first") && sql.includes("CHAT_RACE_RESULT:")) {
      return { stdout: "BEGIN\nservice_role\nCHAT_RACE_RESULT:NULL\nCOMMIT\n" };
    }
    if (sql.includes("CHAT_RACE_STATE:")) {
      return { stdout: "BEGIN\nservice_role\nCHAT_RACE_STATE:cancelled\nCOMMIT\n" };
    }
    return { stdout: "COMMIT\n" };
  };

  try {
    await runSpogomiEventChatConcurrencyProof({ query, timeoutMs: 500, pollIntervalMs: 5 });
  } finally {
    console.log = originalLog;
  }

  assert.deepEqual(observedApps, [
    "spogomi-chat-o1-withdraw",
    "spogomi-chat-o1-send",
    "spogomi-chat-o2-send",
    "spogomi-chat-o2-withdraw",
    "spogomi-chat-o3-cancel",
    "spogomi-chat-o3-send",
  ]);
  assert.equal(gateAbortedCount, 3);
  assert.equal(cleanupEndCalled, true);
  const cleanupIdx = stageLog.indexOf("SQL_STAGE: cleanup-end");
  const contractIdx = stageLog.findIndex((line) => line.startsWith("EXECUTED_DB_CONTRACT:"));
  assert.ok(cleanupIdx >= 0 && contractIdx > cleanupIdx, "EXECUTED_DB_CONTRACT must be emitted after cleanup-end");
});

test("runSpogomiEventChatConcurrencyProof cancels active queries before cleanup on failure and withholds marker on cleanup failure", async () => {
  const events = [];
  await assert.rejects(
    () =>
      runSpogomiEventChatConcurrencyProof({
        query: async (sql, { signal } = {}) => {
          if (sql.includes("delete from public.app_messages")) {
            events.push(events.length === 0 ? "cleanup-start" : "cleanup-end");
            return { stdout: "COMMIT\n" };
          }
          if (sql.includes("pg_advisory_lock(")) {
            await new Promise((resolve) => {
              signal?.addEventListener("abort", () => {
                events.push("gate-aborted");
                resolve();
              }, { once: true });
            });
            return { stdout: "ABORTED\n" };
          }
          if (sql.includes("HOLDER_LOCKED")) {
            await new Promise((resolve) => setTimeout(resolve, 55));
            return { stdout: "HOLDER_NOT_LOCKED\n" };
          }
          return { stdout: "COMMIT\n" };
        },
        timeoutMs: 40,
        pollIntervalMs: 5,
      }),
    /Timed out waiting for order1 gate lock/,
  );
  assert.deepEqual(events, ["cleanup-start", "gate-aborted", "cleanup-end"]);

  let startDone = false;
  const failureLogs = [];
  const originalLog = console.log;
  console.log = (...args) => failureLogs.push(args.join(" "));
  try {
    await assert.rejects(
      () =>
        runSpogomiEventChatConcurrencyProof({
          query: async (sql, { signal } = {}) => {
            if (sql.includes("delete from public.app_messages")) {
              if (startDone) throw new Error("cleanup boom");
              startDone = true;
            }
            if (sql.includes("pg_advisory_lock(")) {
              await new Promise((resolve) => {
                signal?.addEventListener("abort", resolve, { once: true });
              });
              return { stdout: "ABORTED\n" };
            }
            if (sql.includes("HOLDER_LOCKED")) return { stdout: "HOLDER_LOCKED\n" };
            if (sql.includes("BLOCKING_CONFIRMED")) return { stdout: "BLOCKING_CONFIRMED\n" };
            if (sql.includes("race-withdraw-first")) return { stdout: "CHAT_RACE_RESULT:NULL\n" };
            if (sql.includes("CHAT_RACE_COUNT:")) return { stdout: "CHAT_RACE_COUNT:0\n" };
            if (sql.includes("race-send-first")) return { stdout: "CHAT_RACE_RESULT:11111111-1111-4111-8111-111111111111\n" };
            if (sql.includes("CHAT_RACE_READ:")) return { stdout: "CHAT_RACE_READ:NULL\n" };
            if (sql.includes("race-cancel-first")) return { stdout: "CHAT_RACE_RESULT:NULL\n" };
            if (sql.includes("CHAT_RACE_STATE:")) return { stdout: "CHAT_RACE_STATE:cancelled\n" };
            return { stdout: "COMMIT\n" };
          },
          timeoutMs: 500,
          pollIntervalMs: 5,
        }),
      /PROOF_PHASE=cleanup-end/,
    );
  } finally {
    console.log = originalLog;
  }
  assert.equal(failureLogs.some((line) => line.startsWith("EXECUTED_DB_CONTRACT:")), false);
});
