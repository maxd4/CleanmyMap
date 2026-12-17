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

test("runSpogomiEventChatConcurrencyProof verifies pg_blocking_pids across all three serialization orders", async () => {
  const observedApps = [];
  let cleanupEndCalled = false;

  const query = async (sql) => {
    if (sql.includes("delete from public.app_messages") && observedApps.length > 0) {
      cleanupEndCalled = true;
      return { stdout: "COMMIT\n" };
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

  await runSpogomiEventChatConcurrencyProof({ query, timeoutMs: 500, pollIntervalMs: 5 });
  assert.deepEqual(observedApps, [
    "spogomi-chat-o1-send",
    "spogomi-chat-o2-withdraw",
    "spogomi-chat-o3-send",
  ]);
  assert.equal(cleanupEndCalled, true);
});

test("runSpogomiEventChatConcurrencyProof fails on blocking observation timeout and cleanup failure", async () => {
  await assert.rejects(
    () =>
      runSpogomiEventChatConcurrencyProof({
        query: async (sql) => {
          if (sql.includes("HOLDER_LOCKED")) {
            await new Promise((resolve) => setTimeout(resolve, 60));
            return { stdout: "HOLDER_NOT_LOCKED\n" };
          }
          if (sql.includes("pg_sleep")) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            return { stdout: "COMMIT\n" };
          }
          return { stdout: "COMMIT\n" };
        },
        timeoutMs: 40,
        pollIntervalMs: 5,
      }),
    /Timed out waiting for order1 withdrawal lock/,
  );

  let startDone = false;
  await assert.rejects(
    () =>
      runSpogomiEventChatConcurrencyProof({
        query: async (sql) => {
          if (sql.includes("delete from public.app_messages")) {
            if (startDone) throw new Error("cleanup boom");
            startDone = true;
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
});
