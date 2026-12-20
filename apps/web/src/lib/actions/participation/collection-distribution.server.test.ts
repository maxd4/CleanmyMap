import { beforeEach, describe, expect, it, vi } from "vitest";
import { projectCollectionDistribution, type DistributionSource } from "./collection-distribution";

const mocks = vi.hoisted(() => ({ reconcile: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/environmental-impact-estimator/environmental-goals.server", () => ({
  GoalError: class GoalError extends Error {
    constructor(public readonly status: number) {
      super("Environmental goal unavailable");
    }
  },
  readReconciledCollectionBalance: mocks.reconcile,
}));

import { GoalError } from "@/lib/environmental-impact-estimator/environmental-goals.server";
import { readCollectionDistribution } from "./collection-distribution-read.server";
import {
  CollectionDistributionError,
  readOrganizationCollectionDistribution,
  readPersonalCollectionDistribution,
} from "./collection-distribution.server";

const action1 = "00000000-0000-4000-8000-000000000001";
const action2 = "00000000-0000-4000-8000-000000000002";
const org = "00000000-0000-4000-8000-000000000003";

const sourceKnown: DistributionSource = {
  wasteKg: 100,
  butts: 100,
  collectorsCount: 2,
  attributionVersion: "collectors-v1",
  structures: [{ key: "structure", entryId: "entry", organizationId: org }],
  participants: [
    {
      id: "p1",
      user_id: "member",
      participation_status: "confirmed",
      collection_status: "collected",
      measurement: { individual_waste_kg: 30, individual_cigarette_butts_count: 40 },
      decision: "personal",
      organizationId: null,
      revision: 1,
    },
    {
      id: "p2",
      user_id: "other",
      participation_status: "confirmed",
      collection_status: "collected",
      measurement: { individual_waste_kg: 70, individual_cigarette_butts_count: 60 },
      decision: "organization",
      organizationId: org,
      revision: 2,
    },
  ],
};

const sourceUnknown: DistributionSource = {
  ...sourceKnown,
  wasteKg: null,
  butts: null,
  participants: sourceKnown.participants.map((p) => ({
    ...p,
    measurement: { individual_waste_kg: null, individual_cigarette_butts_count: null },
  })),
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe("collection distribution read boundary", () => {
  it("projects the authorized snapshot and rejects duplicate confirmed participants", async () => {
    const snapshot = {
      revision: "a".repeat(32), action: { waste_kg: 10, cigarette_butts: null, collectors_count: 1, notes: null },
      participants: [{ id: action1, user_id: "member", participation_status: "confirmed", collection_status: "collected" }],
      structures: [], decisions: [], options: [], organizationRole: null,
    };
    mocks.rpc.mockResolvedValueOnce({ data: snapshot, error: null });
    const view = await readCollectionDistribution(action1, "member");
    expect(view.revision).toBe(snapshot.revision);
    expect(view.projection.wasteKg.unassigned).not.toBeNull();
    expect(view.projection.butts.unassigned).toBeNull();
    mocks.rpc.mockResolvedValueOnce({ data: { ...snapshot, participants: [
      ...snapshot.participants, { ...snapshot.participants[0], id: action2 },
    ] }, error: null });
    await expect(readCollectionDistribution(action1, "member")).rejects.toMatchObject({ status: 409 });
  });

  it("requests the authorized summary and rejects unavailable or conflicting sources", async () => {
    for (const [code, status] of [["42501", 403], ["PT409", 409], ["P0002", 404], ["22023", 400]] as const) {
      mocks.rpc.mockResolvedValueOnce({ data: null, error: { code } });
      await expect(readCollectionDistribution(action1, "manager", org, true)).rejects.toMatchObject({ status });
      expect(mocks.rpc).toHaveBeenLastCalledWith("read_collection_distribution", {
        p_action: action1, p_actor: "manager", p_org: org, p_summary: true,
      });
    }
  });
});

describe("reconciled collection distribution readers", () => {
  it("projects personal assigned, mobilized, and available from a single reconciled state", async () => {
    mocks.reconcile.mockResolvedValue({
      ids: [action1, action2],
      views: [
        { source: sourceKnown, revision: "a".repeat(32), organizationRole: null, projection: projectCollectionDistribution(sourceKnown) },
        { source: sourceUnknown, revision: "b".repeat(32), organizationRole: null, projection: projectCollectionDistribution(sourceUnknown) },
      ],
      metrics: {
        wasteKg: { assigned: 30, mobilized: 12, available: 18, known: 1, unknown: 1 },
        butts: { assigned: 40, mobilized: 10, available: 30, known: 1, unknown: 1 },
      },
    });

    const result = await readPersonalCollectionDistribution("member");
    expect(mocks.reconcile).toHaveBeenCalledTimes(1);
    expect(result.wasteKg).toMatchObject({ historical: 30, assigned: 30, mobilized: 12, available: 18, known: 1, unknown: 1 });
    expect(result.butts).toMatchObject({ historical: 40, assigned: 40, mobilized: 10, available: 30, known: 1, unknown: 1 });
  });

  it("returns only the beneficiary's known mass breakdown for personal and organization balances", async () => {
    const view = { source: sourceKnown, revision: "a".repeat(32), organizationRole: "organizer",
      projection: projectCollectionDistribution(sourceKnown),
      massDistribution: { "personal:p1": { "material:plastic": 30_000_000 },
        ["org:" + org]: { "material:glass": 70_000_000 }, "personal:p2": { "material:paper_cardboard": 5_000_000 } } };
    const metric = { assigned: 30, mobilized: 0, available: 30, known: 1, unknown: 0 };
    mocks.reconcile.mockResolvedValue({ ids: [action1], views: [view], metrics: { wasteKg: metric, butts: metric } });
    expect((await readPersonalCollectionDistribution("member")).assignedMasses).toEqual({ "material:plastic": 30_000_000 });
    expect((await readOrganizationCollectionDistribution("manager", org)).assignedMasses).toEqual({ "material:glass": 70_000_000 });
    expect((await readPersonalCollectionDistribution("unrelated")).assignedMasses).toBeNull();
  });

  it("projects organization effective, mobilized, and available from a single reconciled state", async () => {
    mocks.reconcile.mockResolvedValue({
      ids: [action1],
      views: [
        { source: sourceKnown, revision: "a".repeat(32), organizationRole: "organizer", projection: projectCollectionDistribution(sourceKnown) },
      ],
      metrics: {
        wasteKg: { assigned: 70, mobilized: 25, available: 45, known: 1, unknown: 0 },
        butts: { assigned: 60, mobilized: 20, available: 40, known: 1, unknown: 0 },
      },
    });

    const result = await readOrganizationCollectionDistribution("manager", org);
    expect(mocks.reconcile).toHaveBeenCalledTimes(1);
    expect(result.wasteKg).toMatchObject({ effective: 70, mobilized: 25, available: 45, known: 1, unknown: 0 });
    expect(result.butts).toMatchObject({ effective: 60, mobilized: 20, available: 40, known: 1, unknown: 0 });
  });

  it("maps concurrent revision conflicts to CollectionDistributionError(409)", async () => {
    mocks.reconcile.mockRejectedValue(new GoalError(409));
    await expect(readPersonalCollectionDistribution("member")).rejects.toMatchObject({
      name: "Error",
      status: 409,
    });
    await expect(readOrganizationCollectionDistribution("manager", org)).rejects.toBeInstanceOf(CollectionDistributionError);
  });

  it("counts unique confirmed contributors across organized and coorganized actions", async () => {
    const external = { ...sourceKnown.participants[0], decision: "organization" as const, organizationId: org };
    const transferred = { ...sourceKnown, participants: [external, sourceKnown.participants[1]] };
    mocks.reconcile.mockResolvedValue({
      ids: [action1, action2, "unknown"],
      views: [
        { source: sourceKnown, revision: "a".repeat(32), organizationRole: "organizer", projection: projectCollectionDistribution(sourceKnown) },
        { source: transferred, revision: "b".repeat(32), organizationRole: "coorganizer", projection: projectCollectionDistribution(transferred) },
        { source: sourceUnknown, revision: "c".repeat(32), organizationRole: "organizer", projection: projectCollectionDistribution(sourceUnknown) },
      ],
      metrics: {
        wasteKg: { assigned: 100, mobilized: 30, available: 70, known: 2, unknown: 1 },
        butts: { assigned: 100, mobilized: 20, available: 80, known: 2, unknown: 1 },
      },
    });
    const result = await readOrganizationCollectionDistribution("manager", org);
    expect(result).toMatchObject({ actionCount: 3, organizedCount: 2, coorganizedCount: 1,
      uniqueContributors: 2, participations: 4 });
    expect(result.wasteKg).toMatchObject({ organized: null, coorganized: 100, effective: 100, known: 2, unknown: 1 });
    expect(result.decisions).toEqual(expect.arrayContaining([
      expect.objectContaining({ actionId: action2, participantId: "p1", expectedRevision: 1 }),
    ]));
  });

  it("returns only positive confirmed personal history and preserves unknown metrics", async () => {
    const collective = { ...sourceKnown, participants: [
      { ...sourceKnown.participants[0], decision: "collective" as const },
      sourceKnown.participants[1],
    ] };
    mocks.reconcile.mockResolvedValue({
      ids: [action1, action2],
      views: [
        { source: collective, revision: "a".repeat(32), organizationRole: null, projection: projectCollectionDistribution(collective) },
        { source: sourceUnknown, revision: "b".repeat(32), organizationRole: null, projection: projectCollectionDistribution(sourceUnknown) },
      ],
      metrics: {
        wasteKg: { assigned: 0, mobilized: 0, available: 0, known: 1, unknown: 1 },
        butts: { assigned: 0, mobilized: 0, available: 0, known: 1, unknown: 1 },
      },
    });
    const result = await readPersonalCollectionDistribution("member");
    expect(result.history).toEqual([{ actionId: action1, decision: "collective", organizationId: null, wasteKg: 30, butts: 40 }]);
    expect(result.collectiveActionCount).toBe(1);
    expect(result.wasteKg.historical).toBe(30);
  });

  it("propagates unexpected reconciliation errors and bounds organization decisions", async () => {
    const error = new Error("storage unavailable");
    mocks.reconcile.mockRejectedValueOnce(error);
    await expect(readPersonalCollectionDistribution("member")).rejects.toBe(error);
    mocks.reconcile.mockRejectedValueOnce(error);
    await expect(readOrganizationCollectionDistribution("manager", org)).rejects.toBe(error);
    const many = { ...sourceKnown, participants: Array.from({ length: 1001 }, (_, index) => ({
      ...sourceKnown.participants[1], id: String(index),
    })) };
    mocks.reconcile.mockResolvedValue({
      ids: [action1], views: [{ source: many, revision: "a".repeat(32), organizationRole: null,
        projection: { wasteKg: { unassigned: null, organizations: new Map() }, butts: { unassigned: null, organizations: new Map() } } }],
      metrics: { wasteKg: {}, butts: {} },
    });
    await expect(readOrganizationCollectionDistribution("manager", org)).rejects.toMatchObject({ status: 400 });
  });
});
