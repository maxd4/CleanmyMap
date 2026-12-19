import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ client: vi.fn(), query: vi.fn(), result: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.client }));
import { resolveCollectionDirectoryIdentities } from "./collection-directory.server";

beforeEach(() => {
  vi.resetAllMocks();
  const query = { select: mocks.query, eq: vi.fn(), in: vi.fn(), order: vi.fn(), limit: mocks.result };
  mocks.query.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.in.mockReturnValue(query);
  query.order.mockReturnValue(query);
  mocks.client.mockReturnValue({ from: vi.fn(() => query) });
  mocks.result.mockResolvedValue({ data: [], count: 0, error: null });
});

describe("collection directory resolution", () => {
  it("uses accepted explicit bridges in a single bounded query", async () => {
    mocks.result.mockResolvedValue({ data: [
      { id: "z", public_data: { organizerDirectoryId: "org" } },
      { id: "a", public_data: { organizerDirectoryId: "org" } },
      { id: "other", public_data: null },
    ], count: 3, error: null });
    expect(await resolveCollectionDirectoryIdentities(["org"])).toEqual({ org: "a" });
    expect(mocks.client).toHaveBeenCalledTimes(1);
    expect(mocks.result).toHaveBeenCalledWith(1000);
  });
  it("does not turn a failed or truncated directory into an empty mapping", async () => {
    expect(await resolveCollectionDirectoryIdentities([])).toEqual({});
    expect(mocks.client).not.toHaveBeenCalled();
    mocks.result.mockResolvedValueOnce({ data: [], count: 1001, error: null });
    await expect(resolveCollectionDirectoryIdentities(["org"])).rejects.toThrow();
    mocks.result.mockResolvedValueOnce({ data: [], count: 1, error: null });
    await expect(resolveCollectionDirectoryIdentities(["org"])).rejects.toThrow();
    mocks.result.mockResolvedValueOnce({ data: null, count: null, error: { code: "failure" } });
    await expect(resolveCollectionDirectoryIdentities(["org"])).rejects.toThrow();
  });
});
