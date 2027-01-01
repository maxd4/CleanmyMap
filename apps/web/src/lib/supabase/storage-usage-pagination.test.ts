import { describe, expect, it, vi } from "vitest";
import { fetchAllStorageObjects, StorageUsageEnumerationLimitError } from "./storage-usage-pagination";

describe("Storage usage object enumeration", () => {
  it("lists buckets through the Storage API and includes nested object paths", async () => {
    const receivedSignals: AbortSignal[] = [];
    const list = vi.fn(async (path: string, options: { limit?: number; offset?: number }, parameters: { signal?: AbortSignal }) => {
      if (options.limit !== 1000) throw new Error("Unexpected Storage page size.");
      if (parameters.signal) receivedSignals.push(parameters.signal);
      if (path === "") {
        return {
          data: [
            { name: "root.jpg", id: "root-id", created_at: "2026-11-01", updated_at: null, metadata: { size: 10 } },
            { name: "photos", id: null, created_at: null, updated_at: null, metadata: null },
          ],
          error: null,
        };
      }
      return {
        data: [
          { name: "nested.jpg", id: "nested-id", created_at: "2026-11-02", updated_at: null, metadata: { size: 20 } },
        ],
        error: null,
      };
    });
    const listBuckets = vi.fn(async () => ({
      data: [{ id: "action-media" }],
      error: null,
    }));
    const client = {
      storage: {
        listBuckets,
        from: vi.fn(() => ({ list })),
      },
    } as never;

    const objects = await fetchAllStorageObjects(client);

    expect(listBuckets).toHaveBeenCalledWith({
      limit: 1000,
      offset: 0,
      sortColumn: "id",
      sortOrder: "asc",
    });
    expect(receivedSignals).toHaveLength(2);
    expect(receivedSignals.every((signal) => signal instanceof AbortSignal)).toBe(true);
    expect(objects).toEqual([
      {
        bucket_id: "action-media",
        name: "root.jpg",
        created_at: "2026-11-01",
        updated_at: null,
        metadata: { size: 10 },
      },
      {
        bucket_id: "action-media",
        name: "photos/nested.jpg",
        created_at: "2026-11-02",
        updated_at: null,
        metadata: { size: 20 },
      },
    ]);
  });

  it("fails the capture instead of reporting a partial inventory", async () => {
    const client = {
      storage: {
        listBuckets: vi.fn(async () => ({ data: [{ id: "private" }], error: null })),
        from: vi.fn(() => ({
          list: vi.fn(async () => ({ data: null, error: { message: "access denied" } })),
        })),
      },
    } as never;

    await expect(fetchAllStorageObjects(client)).rejects.toThrow("access denied");
  });

  it("fails instead of returning the first page when a later object page errors", async () => {
    const list = vi.fn(async (_path: string, options: { offset?: number }) => options.offset === 0
      ? {
        data: Array.from({ length: 1000 }, (_, index) => ({
          name: `object-${index}.jpg`, id: `id-${index}`, created_at: null, updated_at: null, metadata: { size: 1 },
        })),
        error: null,
      }
      : { data: null, error: { message: "second page unavailable" } });
    const client = {
      storage: {
        listBuckets: vi.fn(async () => ({ data: [{ id: "paged" }], error: null })),
        from: vi.fn(() => ({ list })),
      },
    } as never;

    await expect(fetchAllStorageObjects(client)).rejects.toThrow("second page unavailable");
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("continues through object pages at the provider limit within the bounded inventory", async () => {
    const listBuckets = vi.fn(async () => ({ data: [{ id: "final-bucket" }], error: null }));
    const list = vi.fn(async (bucketId: string, _path: string, options: { offset: number }) => {
      if (bucketId !== "final-bucket") return { data: [], error: null };
      return {
        data: options.offset === 0
          ? Array.from({ length: 1000 }, (_, index) => ({
            name: `object-${index}.jpg`,
            id: `id-${index}`,
            created_at: null,
            updated_at: null,
            metadata: { size: index },
          }))
          : [{
            name: "last.jpg",
            id: "last-id",
            created_at: null,
            updated_at: null,
            metadata: { size: 2048 },
          }],
        error: null,
      };
    });
    const client = {
      storage: {
        listBuckets,
        from: vi.fn((bucketId: string) => ({
          list: (path: string, options: { offset: number }) => list(bucketId, path, options),
        })),
      },
    } as never;

    const objects = await fetchAllStorageObjects(client);

    expect(listBuckets).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith("final-bucket", "", expect.objectContaining({ offset: 1000 }));
    expect(objects).toHaveLength(1001);
    expect(objects.at(-1)).toEqual({
      bucket_id: "final-bucket",
      name: "last.jpg",
      created_at: null,
      updated_at: null,
      metadata: { size: 2048 },
    });
  });

  it("rejects an inventory over the object budget instead of returning a partial list", async () => {
    const client = {
      storage: {
        listBuckets: vi.fn(async () => ({ data: [{ id: "large" }], error: null })),
        from: vi.fn(() => ({
          list: vi.fn(async () => ({
            data: Array.from({ length: 1000 }, (_, index) => ({
              name: `object-${index}.jpg`, id: `id-${index}`, created_at: null, updated_at: null, metadata: { size: 1 },
            })),
            error: null,
          })),
        })),
      },
    } as never;

    await expect(fetchAllStorageObjects(client)).rejects.toMatchObject({
      name: "StorageUsageEnumerationLimitError",
      limit: "objects",
    });
  });

  it("rejects an excessive directory queue instead of retaining an unbounded traversal", async () => {
    const client = {
      storage: {
        listBuckets: vi.fn(async () => ({ data: [{ id: "deep" }], error: null })),
        from: vi.fn(() => ({
          list: vi.fn(async () => ({
            data: Array.from({ length: 5001 }, (_, index) => ({
              name: `directory-${index}`, id: null, created_at: null, updated_at: null, metadata: null,
            })),
            error: null,
          })),
        })),
      },
    } as never;

    await expect(fetchAllStorageObjects(client)).rejects.toMatchObject({
      name: "StorageUsageEnumerationLimitError",
      limit: "pending_paths",
    });
  });

  it("rejects when the global Storage listing-call budget is exhausted", async () => {
    const directories = Array.from({ length: 300 }, (_, index) => ({
      name: `directory-${index}`, id: null, created_at: null, updated_at: null, metadata: null,
    }));
    const list = vi.fn(async (path: string) => ({ data: path === "" ? directories : [], error: null }));
    const client = {
      storage: {
        listBuckets: vi.fn(async () => ({ data: [{ id: "wide" }], error: null })),
        from: vi.fn(() => ({ list })),
      },
    } as never;

    await expect(fetchAllStorageObjects(client)).rejects.toMatchObject({
      name: "StorageUsageEnumerationLimitError",
      limit: "list_calls",
    });
    expect(list).toHaveBeenCalledTimes(249);
  });

  it("rejects a directory tree deeper than the configured path-depth budget", async () => {
    const list = vi.fn(async () => ({
      data: [{ name: "nested", id: null, created_at: null, updated_at: null, metadata: null }],
      error: null,
    }));
    const client = {
      storage: {
        listBuckets: vi.fn(async () => ({ data: [{ id: "deep" }], error: null })),
        from: vi.fn(() => ({ list })),
      },
    } as never;

    await expect(fetchAllStorageObjects(client)).rejects.toMatchObject({
      name: "StorageUsageEnumerationLimitError",
      limit: "path_depth",
    });
    expect(list).toHaveBeenCalledTimes(65);
  });

  it("stops a provider request when the total deadline expires", async () => {
    vi.useFakeTimers();
    try {
      const client = {
        storage: {
          listBuckets: vi.fn(() => new Promise(() => {})),
          from: vi.fn(),
        },
      } as never;
      const pending = fetchAllStorageObjects(client);
      const rejection = expect(pending).rejects.toBeInstanceOf(StorageUsageEnumerationLimitError);
      await vi.advanceTimersByTimeAsync(8_001);
      await rejection;
    } finally {
      vi.useRealTimers();
    }
  });

  it("aborts an in-flight object listing when the deadline expires", async () => {
    vi.useFakeTimers();
    let requestSignal: AbortSignal | undefined;
    try {
      const client = {
        storage: {
          listBuckets: vi.fn(async () => ({ data: [{ id: "pending" }], error: null })),
          from: vi.fn(() => ({
            list: vi.fn((_path: string, _options: unknown, parameters: { signal?: AbortSignal }) => {
              requestSignal = parameters.signal;
              return new Promise(() => {});
            }),
          })),
        },
      } as never;
      const pending = fetchAllStorageObjects(client);
      const rejection = expect(pending).rejects.toMatchObject({ limit: "deadline" });
      await Promise.resolve();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(8_001);
      await rejection;
      expect(requestSignal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
