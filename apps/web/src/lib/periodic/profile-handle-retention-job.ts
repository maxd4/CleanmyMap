import { getSupabaseServerClient } from "@/lib/supabase/server";

const RPC_NAME = "purge_expired_profile_handles";
const DEFAULT_BATCH_SIZE = 100;
const MAX_BATCH_SIZE = 500;
type Outcome = "would_purge" | "purged";
type Row = { user_clerk_id: string; outcome: Outcome };

function parseRows(value: unknown): Row[] {
  if (!Array.isArray(value)) throw new Error("Invalid profile handle retention RPC response.");
  return value.map((row) => {
    if (
      !row
      || typeof row !== "object"
      || Array.isArray(row)
    ) {
      throw new Error("Invalid profile handle retention RPC response.");
    }
    const candidate = row as Record<string, unknown>;
    if (
      typeof candidate.user_clerk_id !== "string"
      || candidate.user_clerk_id.length < 1
      || candidate.user_clerk_id.length > 255
      || !["would_purge", "purged"].includes(String(candidate.outcome))
    ) {
      throw new Error("Invalid profile handle retention RPC response.");
    }
    return { user_clerk_id: candidate.user_clerk_id, outcome: candidate.outcome as Outcome };
  });
}

async function callRpc(params: {
  asOf: string;
  dryRun: boolean;
  batchSize: number;
  expectedUserIds: string[] | null;
}): Promise<Row[] | null> {
  const response = await getSupabaseServerClient(true).rpc(RPC_NAME, {
    p_as_of: params.asOf,
    p_dry_run: params.dryRun,
    p_batch_size: params.batchSize,
    p_expected_user_ids: params.expectedUserIds,
  });
  if (response.error) {
    const error = response.error as { code?: unknown; message?: unknown; details?: unknown };
    const diagnostic = [error.message, error.details]
      .filter((value) => typeof value === "string")
      .join(" ");
    const missingFunction = error.code === "PGRST202"
      && diagnostic.includes(`public.${RPC_NAME}`);
    if (missingFunction) return null;
    throw response.error;
  }
  const rows = parseRows(response.data);
  if (rows.length > params.batchSize) throw new Error("Profile handle retention exceeded its batch size.");
  return rows;
}

export async function runProfileHandleRetentionJob(params: {
  now?: Date;
  batchSize?: number;
} = {}): Promise<{
  status: "completed" | "deferred";
  reason?: "dependency_unavailable";
  batchSize: number;
  scannedCount: number;
  purgedCount: number;
}> {
  const now = params.now ?? new Date();
  if (!Number.isFinite(now.getTime())) throw new RangeError("now must be a valid date.");
  const requestedBatchSize = params.batchSize ?? DEFAULT_BATCH_SIZE;
  if (!Number.isInteger(requestedBatchSize) || requestedBatchSize < 1) {
    throw new RangeError("batchSize must be a positive integer.");
  }
  const batchSize = Math.min(requestedBatchSize, MAX_BATCH_SIZE);
  const asOf = now.toISOString();
  const preview = await callRpc({ asOf, dryRun: true, batchSize, expectedUserIds: null });
  if (!preview) return { status: "deferred", reason: "dependency_unavailable", batchSize, scannedCount: 0, purgedCount: 0 };
  const expectedUserIds = preview.filter((row) => row.outcome === "would_purge").map((row) => row.user_clerk_id);
  if (new Set(expectedUserIds).size !== expectedUserIds.length) {
    throw new Error("Profile handle retention returned duplicate candidates.");
  }
  const completed = expectedUserIds.length === 0
    ? []
    : await callRpc({ asOf, dryRun: false, batchSize, expectedUserIds });
  if (completed === null) throw new Error("Profile handle retention RPC became unavailable after preview.");
  return {
    status: "completed",
    batchSize,
    scannedCount: preview.length,
    purgedCount: completed.filter((row) => row.outcome === "purged").length,
  };
}
