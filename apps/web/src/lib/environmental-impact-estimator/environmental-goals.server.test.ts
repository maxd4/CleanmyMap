import { beforeEach, describe, expect, it, vi } from "vitest";
import { projectCollectionDistribution, type DistributionSource } from "@/lib/actions/participation/collection-distribution";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), read: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/actions/participation/collection-distribution.server", () => ({ readCollectionDistribution: mocks.read }));
import { syncGoalBalance, readReconciledCollectionBalance, GoalError } from "./environmental-goals.server";

const action = "00000000-0000-4000-8000-000000000001";
const org = "00000000-0000-4000-8000-000000000002";
const source: DistributionSource = {
  wasteKg: 100, butts: 100, collectorsCount: 2, attributionVersion: "collectors-v1",
  structures: [{ key: "structure", entryId: "entry", organizationId: org }],
  participants: [
    { id: "p1", user_id: "member", participation_status: "confirmed", collection_status: "collected",
      measurement: { individual_waste_kg: 10, individual_cigarette_butts_count: 10 }, decision: "personal", organizationId: null, revision: 1 },
    { id: "p2", user_id: "other", participation_status: "confirmed", collection_status: "collected",
      measurement: { individual_waste_kg: 90, individual_cigarette_butts_count: 90 }, decision: null, organizationId: null, revision: 0 },
  ],
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
    ? { data: [action], error: null } : { data: { goals: [] }, error: null });
  mocks.read.mockResolvedValue({ source, revision: "a".repeat(32), projection: projectCollectionDistribution(source) });
});
describe("goal source synchronization", () => {
  it("uses only the beneficiary's effective share in integer units", async () => {
    await syncGoalBalance({ kind: "organization", id: org }, "manager");
    const args = mocks.rpc.mock.calls.find(([name]) => name === "sync_environmental_goal_balance")?.[1];
    expect(args).toMatchObject({ k: "organization", owner_id: org, actor: "manager", command: null,
      sources: [{ actionId: action, wasteKg: 90_000_000, butts: 90, decisions: { p1: 1, p2: 0 } }] });
  });
  it("does not turn a personal historical share into an allocation", async () => {
    await syncGoalBalance({ kind: "personal" }, "member");
    const args = mocks.rpc.mock.calls.find(([name]) => name === "sync_environmental_goal_balance")?.[1];
    expect(args.sources[0]).toMatchObject({ wasteKg: 10_000_000, butts: 10 });
    expect(args.command).toBeNull();
  });
  it("preserves unknown metrics and rejects an authorization failure", async () => {
    const unknown = { ...source, wasteKg: null };
    mocks.read.mockResolvedValue({ source: unknown, revision: "a".repeat(32), projection: projectCollectionDistribution(unknown) });
    await syncGoalBalance({ kind: "personal" }, "member");
    expect(mocks.rpc.mock.calls.at(-1)?.[1].sources[0].wasteKg).toBeNull();
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    await expect(syncGoalBalance({ kind: "organization", id: org }, "outsider")).rejects.toMatchObject({ status: 403 });
    expect(GoalError).toBeDefined();
  });

  it("reconciles assigned, mobilized, and available in one pass and propagates revision conflicts", async () => {
    const unknown = { ...source, wasteKg: null };
    mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
      ? { data: [action, "00000000-0000-4000-8000-000000000009"], error: null }
      : {
          data: {
            goals: [{ progress: { wasteKg: 20_000_000, butts: 15 } }],
            sources: [
              { metric: "wasteKg", quantity: 90_000_000 },
              { metric: "wasteKg", quantity: null },
              { metric: "butts", quantity: 90 },
            ],
          },
          error: null,
        });
    mocks.read
      .mockResolvedValueOnce({ source, revision: "a".repeat(32), projection: projectCollectionDistribution(source) })
      .mockResolvedValueOnce({ source: unknown, revision: "b".repeat(32), projection: projectCollectionDistribution(unknown) });

    const reconciled = await readReconciledCollectionBalance({ kind: "organization", id: org }, "manager");
    expect(reconciled.metrics.wasteKg).toEqual({ assigned: 90, mobilized: 20, available: 70, known: 1, unknown: 1 });
    expect(reconciled.metrics.butts).toEqual({ assigned: 90, mobilized: 15, available: 75, known: 1, unknown: 0 });
    expect(mocks.read).toHaveBeenCalledTimes(2);

    mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
      ? { data: [action], error: null }
      : { data: null, error: { code: "PT409" } });
    mocks.read.mockResolvedValueOnce({ source, revision: "a".repeat(32), projection: projectCollectionDistribution(source) });
    await expect(readReconciledCollectionBalance({ kind: "personal" }, "member")).rejects.toMatchObject({ status: 409 });
  });
});
