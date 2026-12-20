import { beforeEach, describe, expect, it, vi } from "vitest";
import { projectCollectionDistribution, type DistributionSource } from "@/lib/actions/participation/collection-distribution";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), read: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/actions/participation/collection-distribution-read.server", () => ({ readCollectionDistribution: mocks.read }));
import { adoptGoal, syncGoalBalance, readReconciledCollectionBalance, GoalError } from "./environmental-goals.server";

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
  it("removes actor identities and free-text reasons from organization history", async () => {
    const events = [{ operation: "allocate", at: "2026-01-01", actor: "private-account",
      payload: { reason: "private reason", declarationId: action } }];
    mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
      ? { data: [], error: null } : { data: { goals: [{ targets: {}, events }] }, error: null });
    const organization = await syncGoalBalance({ kind: "organization", id: org }, "manager");
    const personal = await syncGoalBalance({ kind: "personal" }, "member");
    expect(organization.goals[0].events).toEqual([{ operation: "allocate", at: "2026-01-01", actor: null, payload: {} }]);
    expect(JSON.stringify(organization)).not.toContain("private");
    expect(personal.goals[0].events).toEqual(events);
  });

  it("fails closed for malformed organization projections", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
      ? { data: [], error: null } : { data: { private: "secret" }, error: null });
    await expect(syncGoalBalance({ kind: "organization", id: org }, "manager")).rejects.toMatchObject({ status: 503 });
  });

  it("omits malformed organization history while preserving historical personal reads", async () => {
    const legacy = { private: "legacy" };
    mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
      ? { data: [], error: null } : { data: legacy, error: null });
    await expect(syncGoalBalance({ kind: "personal" }, "member")).resolves.toEqual(legacy);
    mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
      ? { data: [], error: null } : { data: { goals: [{ targets: {}, events: [{ actor: "private" }] }] }, error: null });
    const organization = await syncGoalBalance({ kind: "organization", id: org }, "manager");
    expect(organization.goals[0].events).toEqual([]);
    expect(JSON.stringify(organization)).not.toContain("private");
  });
  it.each(["database error", "rejected read", "invalid response", "missing reference", "changed reference", "unknown action", "duplicate reference", "invalid date"])(
    "preserves the committed mutation when the optional projection has a %s", async failure => {
      const allocation = { id: "00000000-0000-4000-8000-000000000003", metric: "wasteKg", quantity: 6_000_000 };
      const command = { operation: "allocate" as const, goalId: org, metric: "wasteKg" as const,
        quantity: "all" as const, requestId: action, reason: "Reviewed" };
      mocks.read.mockResolvedValue({ source, revision: "a".repeat(32), projection: projectCollectionDistribution(source),
        declaration: null, massDistribution: { "personal:p1": { "material:glass": 10_000_000 } } });
      mocks.rpc.mockImplementation(async (name: string) => {
        if (name.startsWith("list_")) return { data: [action], error: null };
        if (name === "sync_environmental_goal_balance") return { data: { goals: [{ targets: {}, allocations: [allocation] }] }, error: null };
        if (failure === "rejected read") throw new Error("offline");
        if (failure === "database error") return { data: null, error: { code: "42501" } };
        if (failure === "invalid response") return { data: { private: "secret" }, error: null };
        if (failure === "missing reference") return { data: [], error: null };
        const ref = { ...allocation, quantity: failure === "changed reference" ? 5_000_000 : allocation.quantity,
          actionId: failure === "unknown action" ? org : action, createdAt: failure === "invalid date" ? "invalid" : "2026-01-01" };
        return { data: failure === "duplicate reference" ? [ref, ref] : [ref], error: null };
      });
      const result = await syncGoalBalance({ kind: "personal" }, "member", command);
      expect(result.goals[0].allocations[0]).toMatchObject({ ...allocation, massBreakdown: null, massQualification: null, science: null });
      expect(result.availableMasses).toBeNull();
      expect(JSON.stringify(result)).not.toContain("secret");
      expect(mocks.rpc.mock.calls.filter(([name]) => name === "sync_environmental_goal_balance")).toHaveLength(1);
    });

  it("keeps zero allocations distinct from unknown breakdowns without a secondary read", async () => {
    const allocation = { id: "00000000-0000-4000-8000-000000000003", metric: "wasteKg", quantity: 0 };
    mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
      ? { data: [], error: null } : { data: { goals: [{ targets: {}, allocations: [allocation] }] }, error: null });
    const result = await syncGoalBalance({ kind: "personal" }, "member");
    expect(result.goals[0].allocations[0]).toMatchObject({ quantity: 0, massBreakdown: null, science: null });
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual(["list_my_collection_distribution_actions", "sync_environmental_goal_balance"]);
  });

  it("does not present a partial balance as a complete breakdown", async () => {
    const allocation = { id: "00000000-0000-4000-8000-000000000003", metric: "wasteKg", quantity: 1_000_000 };
    mocks.read.mockImplementation(async (id: string) => ({ source, revision: "a".repeat(32), projection: projectCollectionDistribution(source),
      declaration: null, massDistribution: id === action ? { "personal:p1": { "material:glass": 10_000_000 } } : null }));
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name.startsWith("list_")) return { data: [action, org], error: null };
      if (name === "sync_environmental_goal_balance") return { data: { goals: [{ targets: {}, allocations: [allocation] }] }, error: null };
      return { data: [{ ...allocation, actionId: action, createdAt: "2026-01-01" }], error: null };
    });
    const result = await syncGoalBalance({ kind: "personal" }, "member");
    expect(result.availableMasses).toBeNull();
    expect(result.goals[0].allocations[0]).toMatchObject({ massBreakdown: null, science: null });
  });

  it("preserves primary authorization and revision errors and reuses the same request on replay", async () => {
    const command = { operation: "revoke" as const, goalId: org, allocationId: action, metric: "butts" as const,
      quantity: 1, requestId: action, reason: "Correction" };
    for (const [code, status] of [["42501", 403], ["PT409", 409]] as const) {
      mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
        ? { data: [], error: null } : { data: null, error: { code } });
      await expect(syncGoalBalance({ kind: "personal" }, "member", command)).rejects.toMatchObject({ status });
    }
    mocks.rpc.mockClear();
    mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
      ? { data: [], error: null } : { data: { goals: [] }, error: null });
    await syncGoalBalance({ kind: "personal" }, "member", command);
    await syncGoalBalance({ kind: "personal" }, "member", command);
    const writes = mocks.rpc.mock.calls.filter(([name]) => name === "sync_environmental_goal_balance");
    expect(writes).toHaveLength(2);
    expect(writes[0][1]).toEqual(writes[1][1]);
    expect(writes[0][1].command.requestId).toBe(action);
  });

  it("projects only matching allocation references and hides a concurrently changed breakdown", async () => {
    const allocationId = "00000000-0000-4000-8000-000000000003";
    const allocation = { id: allocationId, metric: "wasteKg", quantity: 6_000_000 };
    let referenceQuantity = allocation.quantity;
    mocks.read.mockResolvedValue({ source, revision: "a".repeat(32), projection: projectCollectionDistribution(source),
      declaration: null, massDistribution: { "personal:p1": { "material:glass": 4_000_000, "material:plastic": 6_000_000 } } });
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name.startsWith("list_")) return { data: [action], error: null };
      if (name === "read_environmental_contributions") return { data: [], error: null };
      if (name === "read_environmental_goal_allocation_sources") return { data: [{ ...allocation,
        quantity: referenceQuantity, actionId: action, createdAt: "2026-01-01", privateOwner: "private-other" }], error: null };
      return { data: { goals: [{ targets: { contract: "ai-environmental-goal-v2", scope: "operational", carbonKg: 50, waterLiters: null }, allocations: [allocation] }] }, error: null };
    });
    const result = await syncGoalBalance({ kind: "personal" }, "member");
    expect(result.availableMasses).toEqual({ "material:glass": 1_600_000, "material:plastic": 2_400_000 });
    expect(result.goals[0].allocations[0].massBreakdown).toEqual({ "material:glass": 2_400_000, "material:plastic": 3_600_000 });
    expect(result.goals[0].footprintProgress).toMatchObject({ carbon: { target: 50, remaining: 50 }, water: null });
    expect(result.massProjectionStatus).toBe("available");
    expect(JSON.stringify(result)).not.toContain("private-other");
    expect(mocks.rpc).toHaveBeenCalledWith("read_environmental_goal_allocation_sources", { k: "personal", owner_id: "member", actor: "member" });
    referenceQuantity = 5_000_000;
    const stale = await syncGoalBalance({ kind: "personal" }, "member");
    expect(stale.availableMasses).toBeNull();
    expect(stale.goals[0].allocations[0].massBreakdown).toBeNull();
  });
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
              { state: "active", metric: "wasteKg", quantity: 90_000_000 },
              { state: "active", metric: "wasteKg", quantity: null },
              { state: "active", metric: "butts", quantity: 90 },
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

  it("excludes historical sources and fails closed on an unclassified snapshot", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
      ? { data: [], error: null }
      : { data: { goals: [], sources: [
          { metric: "wasteKg", quantity: 0, state: "ineligible" },
          { metric: "wasteKg", quantity: null, state: "active" },
          { metric: "butts", quantity: 0, state: "active" },
        ] }, error: null });
    const result = await readReconciledCollectionBalance({ kind: "personal" }, "member");
    expect(result.metrics.wasteKg).toEqual({ assigned: null, mobilized: 0, available: null, known: 0, unknown: 1 });
    expect(result.metrics.butts).toEqual({ assigned: 0, mobilized: 0, available: 0, known: 1, unknown: 0 });
    mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
      ? { data: [], error: null } : { data: { goals: [], sources: [{ metric: "butts", quantity: 0 }] }, error: null });
    await expect(readReconciledCollectionBalance({ kind: "personal" }, "member")).rejects.toThrow();
  });

  it("bounds concurrent source reads and never submits a partial set after a read failure", async () => {
    const ids = Array.from({ length: 5 }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
    let active = 0, peak = 0;
    mocks.rpc.mockImplementation(async (name: string) => name.startsWith("list_")
      ? { data: ids, error: null } : { data: { goals: [], sources: [] }, error: null });
    mocks.read.mockImplementation(async () => {
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return { source, revision: "a".repeat(32), projection: projectCollectionDistribution(source) };
    });
    await syncGoalBalance({ kind: "personal" }, "member");
    expect(peak).toBe(4);
    expect(mocks.rpc.mock.calls.at(-1)?.[1].sources.map((s: { actionId: string }) => s.actionId)).toEqual(ids);
    mocks.rpc.mockClear();
    mocks.read.mockRejectedValueOnce(new Error("source unavailable"));
    await expect(syncGoalBalance({ kind: "personal" }, "member")).rejects.toThrow("source unavailable");
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual(["list_my_collection_distribution_actions"]);
  });

  it("requires a qualified source before adopting and binds its fingerprint", async () => {
    const input = { footprintScope: "operational" as const, source: { kind: "report" as const, id: action, version: 1 }, requestId: action,
      title: "Plan", goalId: null, expected: null, reason: "Reviewed" };
    mocks.rpc.mockResolvedValueOnce({ data: { data: { aggregate: { carbonKg: null } }, fingerprint: "proof" }, error: null });
    await expect(adoptGoal({ kind: "organization", id: org }, "member", input)).rejects.toMatchObject({ status: 409 });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    mocks.rpc.mockResolvedValueOnce({ data: { data: { aggregate: { footprintContract: "organization-ai-footprint-v2", status: "DERIVED", carbonKg: 1, waterLiters: null } }, fingerprint: "proof" }, error: null })
      .mockResolvedValueOnce({ data: action, error: null });
    await expect(adoptGoal({ kind: "organization", id: org }, "member", input)).resolves.toBe(action);
    expect(mocks.rpc.mock.calls.at(-1)?.[1]).toMatchObject({ actor: "member", source_ref: { ...input.source, fingerprint: "proof" },
      targets: { contract: "ai-environmental-goal-v2", scope: "operational", carbonKg: 1, waterLiters: null }, reason: "Reviewed" });
  });

  it("never adopts an unauthorized source or retries a stale source as a new goal", async () => {
    const input = { footprintScope: "operational" as const, source: { kind: "declaration" as const, id: action, version: null }, requestId: action,
      title: "Plan", goalId: null, expected: null, reason: "Reviewed" };
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "source_forbidden" } });
    await expect(adoptGoal({ kind: "personal" }, "member", input)).rejects.toMatchObject({ status: 403 });
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual(["read_environmental_goal_source"]);
    mocks.rpc.mockClear();
    mocks.rpc.mockResolvedValueOnce({ data: { data: { snapshot: { physicalTotals: { operationalKgCo2e: 1 } } }, fingerprint: "old" }, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "PT409", message: "source_changed" } });
    await expect(adoptGoal({ kind: "personal" }, "member", input)).rejects.toMatchObject({ status: 409 });
    expect(mocks.rpc).toHaveBeenLastCalledWith("adopt_environmental_goal",
      expect.objectContaining({ request_id: action, source_ref: { ...input.source, fingerprint: "old" } }));
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });

  it("binds a personal goal to the explicitly selected scientific revision", async () => {
    const revisionId = org;
    const input = { footprintScope: "operational" as const,
      source: { kind: "declaration" as const, id: action, version: null, revisionId },
      requestId: action, title: "Revised", goalId: null, expected: null, reason: "New factors" };
    mocks.rpc.mockResolvedValueOnce({ data: { data: { snapshot: { physicalTotals: {
      operationalKgCo2e: 80, totalWaterLiters: 10 } }, method: "v2", factor: "f2" }, fingerprint: "revision-proof" }, error: null })
      .mockResolvedValueOnce({ data: action, error: null });
    await expect(adoptGoal({ kind: "personal" }, "member", input)).resolves.toBe(action);
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, "read_environmental_goal_revision",
      expect.objectContaining({ source_id: action, p_revision: revisionId, actor: "member" }));
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, "adopt_environmental_goal", expect.objectContaining({
      targets: { contract: "ai-environmental-goal-v2", scope: "operational", carbonKg: 80, waterLiters: 10 },
      source_ref: { ...input.source, fingerprint: "revision-proof" }, methodology: expect.objectContaining({ method: "v2", factor: "f2" }),
    }));
    await expect(adoptGoal({ kind: "organization", id: org }, "manager", input)).rejects.toMatchObject({ status: 403 });
  });

  it("preserves the request identity on replay and fails closed on technical database errors", async () => {
    const input = { footprintScope: "operational" as const, source: { kind: "report" as const, id: action, version: 1 }, requestId: action,
      title: "Plan", goalId: null, expected: null, reason: "Reviewed" };
    mocks.rpc.mockImplementation(async (name: string) => name === "read_environmental_goal_source"
      ? { data: { data: { aggregate: { footprintContract: "organization-ai-footprint-v2", status: "DERIVED", carbonKg: 1, waterLiters: null } }, fingerprint: "stable" }, error: null }
      : { data: action, error: null });
    await expect(adoptGoal({ kind: "organization", id: org }, "manager", input)).resolves.toBe(action);
    await expect(adoptGoal({ kind: "organization", id: org }, "manager", input)).resolves.toBe(action);
    const writes = mocks.rpc.mock.calls.filter(([name]) => name === "adopt_environmental_goal");
    expect(writes).toHaveLength(2);
    expect(writes[0][1]).toEqual(writes[1][1]);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "23505", message: "unexpected_unique_violation" } });
    await expect(adoptGoal({ kind: "organization", id: org }, "manager", input)).rejects.toMatchObject({ status: 503 });
  });
});
