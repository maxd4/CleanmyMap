import os from "node:os";

const MIB = 1024 ** 2;
const GIB = 1024 * MIB;

// Fix the budget once per audit. A worker can exceed its RSS budget during a
// batch; the next batch then starts in a fresh process.
export function typeSafetyBatchPolicy({ availableBytes = os.freemem(), batchSize = 256, batchesPerWorker = 16 } = {}) {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) throw new RangeError("webBatchSize must be a positive integer");
  if (!Number.isSafeInteger(batchesPerWorker) || batchesPerWorker < 1) throw new RangeError("batchesPerWorker must be a positive integer");
  if (!Number.isFinite(availableBytes) || availableBytes < 0) throw new RangeError("availableBytes must be non-negative");
  const rssBudgetBytes = Math.max(256 * MIB, Math.min(4 * GIB, Math.floor(availableBytes * 0.9)));
  const resourceBatchSize = Math.max(1, Math.floor(rssBudgetBytes / (4 * MIB)));
  return {
    batchSize: Math.min(batchSize, resourceBatchSize),
    batchesPerWorker: Math.min(batchesPerWorker, 16),
    rssBudgetBytes,
    heapLimitMiB: Math.max(128, Math.floor(rssBudgetBytes / MIB * 0.85)),
  };
}

export function isTypedWorkerMemoryFailure(result) {
  return /heap out of memory|allocation failed|out of memory/i.test(result.stderr ?? "");
}
