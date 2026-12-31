import "server-only";
import { assertDestructiveExecutionDisabled, type AccountErasureDomainHandler, type AccountErasureDryRun } from "./server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

const BATCH_SIZE = 100;
const PRIVATE_TABLES = ["app_notifications", "notification_preferences", "notification_information_mutes", "quiz_srs", "quiz_type_progress", "progression_profiles", "progression_events"] as const;
type PrivateTable = (typeof PRIVATE_TABLES)[number];

export type PrivateDataErasureRepository = {
  resolveRequest(requestId: string): Promise<{ owner: string; state: string }>;
  count(table: PrivateTable, owner: string): Promise<number>;
  deleteBatch(table: PrivateTable, owner: string, limit: number): Promise<number>;
};

function requireNoError(error: unknown): void {
  if (error) throw new Error("Private account erasure storage operation failed.");
}

function extractIds(rows: unknown, field: string): Array<string | number> {
  if (!Array.isArray(rows)) return [];
  const ids: Array<string | number> = [];
  for (const row of rows as unknown[]) {
    if (typeof row !== "object" || row === null || Array.isArray(row)) throw new Error("Private account erasure storage result is invalid.");
    const id = (row as Record<string, unknown>)[field];
    if (typeof id !== "string" && typeof id !== "number") throw new Error("Private account erasure storage result is invalid.");
    ids.push(id);
  }
  return ids;
}

function createRepository(): PrivateDataErasureRepository {
  const client = getSupabaseAdminClient();
  return {
    async resolveRequest(requestId) {
      const { data, error } = await client.from("account_erasure_requests").select("user_clerk_id,state").eq("id", requestId).maybeSingle();
      requireNoError(error);
      const row: unknown = data;
      if (typeof row !== "object" || row === null || Array.isArray(row)) throw new Error("Account erasure request is unavailable.");
      const record = row as Record<string, unknown>;
      const owner = record["user_clerk_id"];
      const state = record["state"];
      if (typeof owner !== "string" || !owner || typeof state !== "string" || !state) throw new Error("Account erasure request is unavailable.");
      return { owner, state };
    },
    async count(table, owner) {
      const { count, error } = await client.from(table).select("*", { count: "exact", head: true }).eq("user_id", owner);
      requireNoError(error);
      return count ?? 0;
    },
    async deleteBatch(table, owner, limit) {
      if (table === "notification_preferences" || table === "progression_profiles") {
        const { count, error: countError } = await client.from(table).select("user_id", { count: "exact", head: true }).eq("user_id", owner);
        requireNoError(countError);
        if (!count) return 0;
        const { error } = await client.from(table).delete().eq("user_id", owner);
        requireNoError(error);
        return count;
      }
      if (table === "notification_information_mutes") {
        const selection = await client.from(table).select("action_id").eq("user_id", owner).order("action_id", { ascending: true }).limit(limit);
        requireNoError(selection.error);
        const ids = extractIds(selection.data, "action_id");
        if (!ids.length) return 0;
        const { error } = await client.from(table).delete().in("action_id", ids).eq("user_id", owner);
        requireNoError(error);
        return ids.length;
      }
      const selection = await client.from(table).select("id").eq("user_id", owner).order("id", { ascending: true }).limit(limit);
      requireNoError(selection.error);
      const ids = extractIds(selection.data, "id");
      if (!ids.length) return 0;
      const { error } = await client.from(table).delete().in("id", ids).eq("user_id", owner);
      requireNoError(error);
      return ids.length;
    },
  };
}

function assertSafeKey(key: string): void {
  if (!key.trim() || key.length > 255) throw new TypeError("A valid account erasure idempotency key is required.");
}

function assertTestSeam(params: { repository?: PrivateDataErasureRepository; testExecutionGuard?: () => void }): void {
  if (params.testExecutionGuard && !params.repository) throw new TypeError("A synthetic private-data repository is required for the test execution guard.");
  (params.testExecutionGuard ?? assertDestructiveExecutionDisabled)();
}

export function createPrivateDataAccountErasureHandler(params: {
  repository?: PrivateDataErasureRepository;
  testExecutionGuard?: () => void;
} = {}): AccountErasureDomainHandler {
  const repository = params.repository ?? createRepository();
  return {
    id: "private-clerk-owned-data",
    async dryRun(requestId): Promise<AccountErasureDryRun> {
      const request = await repository.resolveRequest(requestId);
      const counts = await Promise.all(PRIVATE_TABLES.map((table) => repository.count(table, request.owner)));
      return {
        handlerId: "private-clerk-owned-data",
        classification: "DELETE",
        eligibleRecords: counts.reduce((total, count) => total + count, 0),
        retainedRecords: null,
        warnings: ["Only rows directly keyed by the request Clerk id are counted. Newsletter, AI declarations, avatars, GPS, profile fields, and legacy UUID-owned records remain unresolved."],
      };
    },
    async execute(requestId, idempotencyKey): Promise<void> {
      assertSafeKey(idempotencyKey);
      assertTestSeam(params);
      const request = await repository.resolveRequest(requestId);
      if (!["processing", "retrying", "verifying"].includes(request.state)) throw new Error("Account erasure request is not in an executable state.");
      for (const table of PRIVATE_TABLES) await repository.deleteBatch(table, request.owner, BATCH_SIZE);
    },
    async verify(requestId): Promise<{ complete: boolean; warnings: string[] }> {
      const request = await repository.resolveRequest(requestId);
      const counts = await Promise.all(PRIVATE_TABLES.map((table) => repository.count(table, request.owner)));
      const remaining = counts.reduce((total, count) => total + count, 0);
      return {
        complete: false,
        warnings: remaining === 0
          ? ["Private Clerk-keyed rows are clear, but other personal-data families remain unresolved outside this handler."]
          : ["Private Clerk-keyed records remain and require another bounded execution pass; other personal-data families are also unresolved."],
      };
    },
  };
}
