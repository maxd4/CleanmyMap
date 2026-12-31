import { beforeEach, describe, expect, it, vi } from "vitest";

const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));

import { runVolunteerProposalRetentionJob } from "./volunteer-proposal-retention-job";

function mockRpcResponse(response: unknown) {
  const rpc = vi.fn().mockResolvedValue(response);
  getSupabaseServerClientMock.mockReturnValue({ rpc });
  return rpc;
}

describe("volunteer proposal retention job", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("refuses destructive execution in production before any database read", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const rpc = mockRpcResponse(undefined);

    await expect(runVolunteerProposalRetentionJob({ dryRun: false })).rejects.toThrow("disabled in production");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("fails closed on an invalid RPC result instead of swallowing the error", async () => {
    mockRpcResponse({ data: [{ record_id: "private-data", outcome: "would_purge" }], error: null });

    await expect(runVolunteerProposalRetentionJob()).rejects.toThrow("Invalid retention RPC response.");
  });
});
