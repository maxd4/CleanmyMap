import { getSupabaseServerClient } from "@/lib/supabase/server";

const DEFAULT_BATCH_SIZE = 100;
const MAX_BATCH_SIZE = 500;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

type RetentionOutcome = "would_purge" | "purged" | "conflict" | "already_purged";
type RetentionRow = { record_id: string; outcome: RetentionOutcome };

type BoundedRetentionResult = {
  status: "dry_run" | "completed" | "deferred";
  reason?: "dependency_unavailable";
  batchSize: number;
  cutoff: string;
  scannedCount: number;
  eligibleCount: number;
  purgedCount: number;
  conflictCount: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  return !Array.isArray(value);
}

function normalizeBatchSize(value: number | undefined): number {
  if (value === undefined) return DEFAULT_BATCH_SIZE;
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError("batchSize must be a positive integer.");
  }
  return Math.min(value, MAX_BATCH_SIZE);
}

function isMissingRpc(error: unknown, rpcName: string): boolean {
  if (!isRecord(error)) return false;
  const diagnostic = [error.message, error.details, error.hint]
    .filter((value): value is string => typeof value === "string")
    .join(" ");
  return error.code === "PGRST202"
    && diagnostic.includes(`public.${rpcName}`)
    && /could not find (?:the )?function/iu.test(diagnostic)
    && /schema cache/iu.test(diagnostic);
}

function parseRetentionRows(value: unknown): RetentionRow[] {
  if (!Array.isArray(value)) throw new Error("Invalid retention RPC response.");
  return value.map((row) => {
    if (
      !isRecord(row)
      || typeof row.record_id !== "string"
      || !UUID_PATTERN.test(row.record_id)
      || !["would_purge", "purged", "conflict", "already_purged"].includes(String(row.outcome))
    ) {
      throw new Error("Invalid retention RPC response.");
    }
    return { record_id: row.record_id, outcome: row.outcome as RetentionOutcome };
  });
}

async function callRetentionRpc(params: {
  rpcName: string;
  now: Date;
  batchSize: number;
  dryRun: boolean;
  expectedIds: string[] | null;
}): Promise<RetentionRow[] | null> {
  const response: unknown = await getSupabaseServerClient(true).rpc(params.rpcName, {
    p_as_of: params.now.toISOString(),
    p_dry_run: params.dryRun,
    p_batch_size: params.batchSize,
    p_expected_ids: params.expectedIds,
  });
  if (!isRecord(response)) throw new Error("Invalid retention RPC envelope.");
  if (response.error) {
    if (isMissingRpc(response.error, params.rpcName)) return null;
    throw response.error;
  }
  const rows = parseRetentionRows(response.data);
  if (rows.length > params.batchSize) throw new Error("Retention RPC exceeded its batch size.");
  return rows;
}

function summarize(rows: RetentionRow[]) {
  return {
    scannedCount: rows.length,
    eligibleCount: rows.filter((row) => row.outcome === "would_purge").length,
    purgedCount: rows.filter((row) => row.outcome === "purged").length,
    conflictCount: rows.filter((row) => row.outcome === "conflict").length,
  };
}

function emptyResult(now: Date, batchSize: number): BoundedRetentionResult {
  return {
    status: "deferred",
    reason: "dependency_unavailable",
    batchSize,
    cutoff: now.toISOString(),
    scannedCount: 0,
    eligibleCount: 0,
    purgedCount: 0,
    conflictCount: 0,
  };
}

async function executePreviewCandidates(params: {
  rpcName: string;
  now: Date;
  batchSize: number;
  previewRows: RetentionRow[];
}): Promise<RetentionRow[]> {
  const expectedIds = params.previewRows
    .filter((row) => row.outcome === "would_purge")
    .map((row) => row.record_id);
  if (expectedIds.length === 0) return [];
  const result = await callRetentionRpc({
    rpcName: params.rpcName,
    now: params.now,
    batchSize: params.batchSize,
    dryRun: false,
    expectedIds,
  });
  if (!result) throw new Error("Retention RPC became unavailable after dry-run.");
  return result;
}

async function runBoundedRetentionRpc(params: {
  rpcName: string;
  now?: Date;
  dryRun?: boolean;
  batchSize?: number;
}): Promise<BoundedRetentionResult> {
  const now = params.now ?? new Date();
  if (!Number.isFinite(now.getTime())) throw new RangeError("now must be a valid date.");
  const dryRun = params.dryRun ?? true;
  if (!dryRun && process.env.NODE_ENV === "production") {
    throw new Error("Destructive retention execution is disabled in production.");
  }
  const batchSize = normalizeBatchSize(params.batchSize);
  const cutoff = now.toISOString();
  const previewRows = await callRetentionRpc({
    rpcName: params.rpcName,
    now,
    batchSize,
    dryRun: true,
    expectedIds: null,
  });
  if (!previewRows) {
    console.info("[cron/maintenance] retention deferred", {
      rpc: params.rpcName,
      reason: "dependency_unavailable",
    });
    return emptyResult(now, batchSize);
  }

  const preview = summarize(previewRows);
  const executionRows = dryRun ? [] : await executePreviewCandidates({
    rpcName: params.rpcName,
    now,
    batchSize,
    previewRows,
  });
  const execution = summarize(executionRows);
  const result = {
    status: dryRun ? "dry_run" as const : "completed" as const,
    batchSize,
    cutoff,
    scannedCount: preview.scannedCount,
    eligibleCount: preview.eligibleCount,
    purgedCount: execution.purgedCount,
    conflictCount: preview.conflictCount + execution.conflictCount,
  };
  console.info("[cron/maintenance] retention", {
    rpc: params.rpcName,
    status: result.status,
    scannedCount: result.scannedCount,
    eligibleCount: result.eligibleCount,
    purgedCount: result.purgedCount,
    conflictCount: result.conflictCount,
  });
  return result;
}

export function createBoundedRetentionJob(rpcName: string): (params?: {
  now?: Date;
  dryRun?: boolean;
  batchSize?: number;
}) => Promise<BoundedRetentionResult> {
  return (params = {}) => runBoundedRetentionRpc({ ...params, rpcName });
}
