import type { SupabaseClient } from "@supabase/supabase-js";
import type { StorageUsageObjectRow } from "./storage-usage-types";

const STORAGE_OBJECT_PAGE_SIZE = 1000;
const STORAGE_USAGE_MAX_LIST_CALLS = 250;
const STORAGE_USAGE_MAX_OBJECTS = 25_000;
const STORAGE_USAGE_MAX_PENDING_PATHS = 5_000;
const STORAGE_USAGE_MAX_PATH_DEPTH = 64;
const STORAGE_USAGE_DEADLINE_MS = 8_000;

export class StorageUsageEnumerationLimitError extends Error {
  constructor(readonly limit: "deadline" | "list_calls" | "objects" | "pending_paths" | "path_depth") {
    super("Storage usage enumeration was incomplete because its resource limit was reached.");
    this.name = "StorageUsageEnumerationLimitError";
  }
}

type StorageListEntry = {
  name: string;
  id: string | null;
  created_at: string | null;
  updated_at: string | null;
  metadata: Record<string, unknown> | null;
};

async function listStoragePage(
  supabase: SupabaseClient,
  bucketId: string,
  path: string,
  offset: number,
  requestPage: <T>(createRequest: (signal: AbortSignal) => PromiseLike<T>) => Promise<T>,
): Promise<StorageListEntry[]> {
  const { data, error } = await requestPage((signal) => supabase.storage.from(bucketId).list(path, {
    limit: STORAGE_OBJECT_PAGE_SIZE,
    offset,
    sortBy: { column: "name", order: "asc" },
  }, { signal }));

  if (error) throw new Error(error.message);
  if (!Array.isArray(data)) {
    throw new Error("Supabase Storage returned an invalid object listing.");
  }

  return data as StorageListEntry[];
}

async function listBucketObjects(
  supabase: SupabaseClient,
  bucketId: string,
  state: { rows: StorageUsageObjectRow[]; pendingPaths: number; requestPage: <T>(createRequest: (signal: AbortSignal) => PromiseLike<T>) => Promise<T> },
): Promise<StorageUsageObjectRow[]> {
  const pendingPaths = [""];

  while (pendingPaths.length > 0) {
    const path = pendingPaths.shift()!;
    state.pendingPaths -= 1;
    if (path.split("/").filter(Boolean).length > STORAGE_USAGE_MAX_PATH_DEPTH) {
      throw new StorageUsageEnumerationLimitError("path_depth");
    }
    let offset = 0;

    for (;;) {
      const entries = await listStoragePage(supabase, bucketId, path, offset, state.requestPage);
      for (const entry of entries) {
        const name = path ? `${path}/${entry.name}` : entry.name;
        if (entry.id === null && entry.metadata === null) {
          state.pendingPaths += 1;
          if (state.pendingPaths > STORAGE_USAGE_MAX_PENDING_PATHS) {
            throw new StorageUsageEnumerationLimitError("pending_paths");
          }
          pendingPaths.push(name);
          continue;
        }

        if (state.rows.length >= STORAGE_USAGE_MAX_OBJECTS) {
          throw new StorageUsageEnumerationLimitError("objects");
        }
        state.rows.push({
          bucket_id: bucketId,
          name,
          created_at: entry.created_at,
          updated_at: entry.updated_at,
          metadata: entry.metadata,
        });
      }

      if (entries.length < STORAGE_OBJECT_PAGE_SIZE) break;
      offset += entries.length;
    }
  }

  return state.rows;
}

/** Enumerates all current Storage objects through the privileged Storage API. */
export async function fetchAllStorageObjects(
  supabase: SupabaseClient,
): Promise<StorageUsageObjectRow[]> {
  const rows: StorageUsageObjectRow[] = [];
  const deadline = Date.now() + STORAGE_USAGE_DEADLINE_MS;
  let listCalls = 0;
  const requestPage = async <T>(createRequest: (signal: AbortSignal) => PromiseLike<T>): Promise<T> => {
    listCalls += 1;
    if (listCalls > STORAGE_USAGE_MAX_LIST_CALLS) {
      throw new StorageUsageEnumerationLimitError("list_calls");
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new StorageUsageEnumerationLimitError("deadline");
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        Promise.resolve(createRequest(controller.signal)),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new StorageUsageEnumerationLimitError("deadline"));
          }, remaining);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };
  const state = { rows, pendingPaths: 0, requestPage };
  let offset = 0;

  for (;;) {
    const { data, error } = await requestPage(() => supabase.storage.listBuckets({
      limit: STORAGE_OBJECT_PAGE_SIZE,
      offset,
      sortColumn: "id",
      sortOrder: "asc",
    }));
    if (error) throw new Error(error.message);
    if (!Array.isArray(data)) {
      throw new Error("Supabase Storage returned an invalid bucket listing.");
    }

    for (const bucket of data) {
      await listBucketObjects(supabase, bucket.id, state);
    }

    if (data.length < STORAGE_OBJECT_PAGE_SIZE) break;
    offset += data.length;
  }

  return rows;
}
