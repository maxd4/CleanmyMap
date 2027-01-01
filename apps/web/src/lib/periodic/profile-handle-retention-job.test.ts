import { beforeEach, describe, expect, it, vi } from "vitest";

const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));

import { runProfileHandleRetentionJob } from "./profile-handle-retention-job";

describe("profile handle retention job", () => {
  beforeEach(() => vi.clearAllMocks());

  it("revalidates only the bounded expired candidate identities before purging", async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: [
        { user_clerk_id: "user-a", outcome: "would_purge" },
        { user_clerk_id: "user-b", outcome: "would_purge" },
      ], error: null })
      .mockResolvedValueOnce({ data: [
        { user_clerk_id: "user-a", outcome: "purged" },
      ], error: null });
    getSupabaseServerClientMock.mockReturnValue({ rpc });

    await expect(runProfileHandleRetentionJob({ now: new Date("2027-01-08T00:00:00Z") }))
      .resolves.toEqual({ status: "completed", batchSize: 100, scannedCount: 2, purgedCount: 1 });
    expect(rpc).toHaveBeenNthCalledWith(1, "purge_expired_profile_handles", {
      p_as_of: "2027-01-08T00:00:00.000Z",
      p_dry_run: true,
      p_batch_size: 100,
      p_expected_user_ids: null,
    });
    expect(rpc).toHaveBeenNthCalledWith(2, "purge_expired_profile_handles", {
      p_as_of: "2027-01-08T00:00:00.000Z",
      p_dry_run: false,
      p_batch_size: 100,
      p_expected_user_ids: ["user-a", "user-b"],
    });
  });

  it("defers cleanly until the migration RPC is available", async () => {
    getSupabaseServerClientMock.mockReturnValue({ rpc: vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find function public.purge_expired_profile_handles in the schema cache" },
    }) });
    await expect(runProfileHandleRetentionJob()).resolves.toMatchObject({
      status: "deferred", reason: "dependency_unavailable", purgedCount: 0,
    });
  });
});
