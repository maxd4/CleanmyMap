import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), reconcile: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/gamification/reconciliation/gamification-reconciliation", () => ({
  reconcileUserGamification: mocks.reconcile,
}));
vi.mock("@/lib/environmental-impact-estimator/environmental-goals.server", () => ({
  GoalError: class GoalError extends Error {}, readReconciledCollectionBalance: vi.fn(),
}));
import {
  readCollectionDistribution, setCollectionDistribution, readExternalCollectionParts, setExternalCollectionParts,
} from "./collection-distribution.server";

const participant = "11111111-1111-4111-8111-111111111111";
const org = "22222222-2222-4222-8222-222222222222";
const revision = "a".repeat(32);
const input = { actionId: "action", actor: "member", requestId: "request", sourceRevision: revision,
  expectedRevision: 1, decision: "organization" as const, organizationId: org, reason: null };
function snapshot() {
  return {
    revision, action: { waste_kg: 12, cigarette_butts: 9, collectors_count: 1, notes: null },
    participants: [{ id: participant, user_id: "member", participation_status: "confirmed",
      collection_status: "collected", individual_waste_kg: 4, individual_cigarette_butts_count: 3 }],
    structures: [{ key: org, entryId: "directory", organizationId: org }],
    decisions: [], options: [], organizationRole: null,
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.rpc.mockImplementation(async (name: string) => {
    if (name === "read_collection_distribution") return { data: snapshot(), error: null };
    if (name === "set_collection_part_decision") return { data: { revision: 2 }, error: null };
    if (name === "refresh_environmental_goal_action") return { error: null };
    if (name === "set_external_collection_parts") return { data: true, error: null };
    throw new Error("Unexpected RPC: " + name);
  });
  mocks.reconcile.mockResolvedValue(undefined);
});

describe("collection distribution server mutations", () => {
  it("writes the authorized decision and refreshes quantities in integer units", async () => {
    await expect(setCollectionDistribution(input)).resolves.toEqual({
      revision: 2, recognitionReconciliation: "completed", goalReconciliation: "completed",
    });
    expect(mocks.rpc).toHaveBeenCalledWith("set_collection_part_decision", {
      p_action: "action", p_actor: "member", p_participant: participant, p_request: "request",
      p_source: revision, p_expected: 1, p_decision: "organization", p_org: org, p_reason: null,
    });
    expect(mocks.rpc).toHaveBeenCalledWith("refresh_environmental_goal_action", expect.objectContaining({
      p_decisions: { [participant]: 0 }, p_quantities: expect.objectContaining({ known: { wasteKg: true, butts: true } }),
    }));
    expect(mocks.reconcile).toHaveBeenCalledWith(expect.anything(), "member", expect.objectContaining({ persistReceipt: false }));
  });

  it.each([
    ["42501", 403], ["PT409", 409], ["P0002", 404], ["other", 400],
  ])("maps RPC error %s to %i", async (code, status) => {
    mocks.rpc.mockResolvedValue({ error: { code } });
    await expect(readCollectionDistribution("action", "actor")).rejects.toMatchObject({ status });
  });

  it("rejects missing participants and stale source revisions before writing", async () => {
    await expect(setCollectionDistribution({ ...input, actor: "other" })).rejects.toMatchObject({ status: 403 });
    await expect(setCollectionDistribution({ ...input, participantId: "missing" })).rejects.toMatchObject({ status: 403 });
    await expect(setCollectionDistribution({ ...input, sourceRevision: "old" })).rejects.toMatchObject({ status: 409 });
    expect(mocks.rpc.mock.calls.every(([name]) => name === "read_collection_distribution")).toBe(true);
  });

  it("rejects decisions without a measurable historical allocation", async () => {
    const data = snapshot();
    data.participants[0].participation_status = "pending";
    mocks.rpc.mockResolvedValue({ data, error: null });
    await expect(setCollectionDistribution(input)).rejects.toMatchObject({ status: 400 });
    data.participants[0].participation_status = "confirmed";
    data.participants[0].collection_status = "not_collected";
    await expect(setCollectionDistribution(input)).rejects.toMatchObject({ status: 400 });
  });

  it("keeps a committed decision when follow-up reconciliation fails", async () => {
    const original = mocks.rpc.getMockImplementation();
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "refresh_environmental_goal_action") throw new Error("refresh unavailable");
      return original?.(name);
    });
    mocks.reconcile.mockRejectedValue(new Error("reconcile unavailable"));
    await expect(setCollectionDistribution(input)).resolves.toMatchObject({
      revision: 2, recognitionReconciliation: "pending", goalReconciliation: "pending",
    });
  });

  it("propagates rejected writes without attempting reconciliation", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: snapshot(), error: null }).mockResolvedValueOnce({ error: { code: "PT409" } });
    await expect(setCollectionDistribution({ ...input, participantId: participant, scopeOrg: org })).rejects.toMatchObject({ status: 409 });
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });

  it("reads and changes external collection access with boolean validation", async () => {
    await expect(readExternalCollectionParts("actor", org)).resolves.toBe(true);
    expect(mocks.rpc).toHaveBeenLastCalledWith("set_external_collection_parts", { p_actor: "actor", p_org: org, p_open: null });
    await expect(setExternalCollectionParts("actor", org, false, "request")).resolves.toBe(true);
    expect(mocks.rpc).toHaveBeenLastCalledWith("set_external_collection_parts", {
      p_actor: "actor", p_org: org, p_open: false, p_request: "request",
    });
    mocks.rpc.mockResolvedValue({ data: "true", error: null });
    await expect(readExternalCollectionParts("actor", org)).rejects.toThrow();
  });
});
