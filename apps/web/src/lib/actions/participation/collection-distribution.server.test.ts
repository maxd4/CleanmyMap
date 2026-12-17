import { beforeEach, describe, expect, it, vi } from "vitest";
import { projectCollectionDistribution, type DistributionSource } from "./collection-distribution";

const mocks = vi.hoisted(() => ({ reconcile: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: vi.fn() }) }));
vi.mock("@/lib/environmental-impact-estimator/environmental-goals.server", () => ({
  GoalError: class GoalError extends Error {
    constructor(public readonly status: number) {
      super("Environmental goal unavailable");
    }
  },
  readReconciledCollectionBalance: mocks.reconcile,
}));

import { GoalError } from "@/lib/environmental-impact-estimator/environmental-goals.server";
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
});
