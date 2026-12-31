import { beforeEach, describe, expect, it, vi } from "vitest";

const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));

import { runContactRetentionJob } from "./contact-retention-job";
import { stubMissingRetentionRpc } from "./retention-job-test-support";

describe("contact retention job", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns only aggregate dry-run data and never sends candidates to execution", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [
        { record_id: "00000000-0000-4000-8000-000000000001", outcome: "would_purge" },
        { record_id: "00000000-0000-4000-8000-000000000002", outcome: "conflict" },
      ],
      error: null,
    });
    getSupabaseServerClientMock.mockReturnValue({ rpc });
    const log = vi.spyOn(console, "info").mockImplementation(() => undefined);

    await expect(runContactRetentionJob({ now: new Date("2026-12-31T12:00:00.000Z"), dryRun: true }))
      .resolves.toMatchObject({ status: "dry_run", scannedCount: 2, eligibleCount: 1, purgedCount: 0, conflictCount: 1 });
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith("purge_expired_contact_requests", expect.objectContaining({ p_dry_run: true, p_expected_ids: null }));
    expect(JSON.stringify(log.mock.calls)).not.toContain("00000000");
    log.mockRestore();
  });

  it("returns deferred only for an explicitly missing RPC", async () => {
    stubMissingRetentionRpc(getSupabaseServerClientMock, "purge_expired_contact_requests");

    await expect(runContactRetentionJob()).resolves.toMatchObject({ status: "deferred", reason: "dependency_unavailable" });
  });

  it("revalidates only the bounded dry-run candidates during simulated execution", async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: [{ record_id: "00000000-0000-4000-8000-000000000001", outcome: "would_purge" }], error: null })
      .mockResolvedValueOnce({ data: [{ record_id: "00000000-0000-4000-8000-000000000001", outcome: "purged" }], error: null });
    getSupabaseServerClientMock.mockReturnValue({ rpc });

    await expect(runContactRetentionJob({ dryRun: false, batchSize: 1 })).resolves.toMatchObject({ status: "completed", eligibleCount: 1, purgedCount: 1 });
    expect(rpc).toHaveBeenNthCalledWith(2, "purge_expired_contact_requests", expect.objectContaining({
      p_dry_run: false,
      p_batch_size: 1,
      p_expected_ids: ["00000000-0000-4000-8000-000000000001"],
    }));
  });
});
