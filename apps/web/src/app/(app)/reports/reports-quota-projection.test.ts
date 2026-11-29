import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ snapshotOnly: vi.fn() }));
vi.mock("@/lib/environmental-impact-estimator/dashboard-capture", () => ({
  loadEnvironmentalImpactDashboardSnapshotOnly: mocks.snapshotOnly,
}));

import { loadReportsQuotaProjection } from "./reports-quota-projection";

describe("Reports quota projection loader", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reads only the existing public snapshot and maps its quota data", async () => {
    const services = [{ key: "github", monthlyKgCo2eProxy: null }];
    mocks.snapshotOnly.mockResolvedValue({ model: { infrastructure: {
      services,
      monthlyKgCo2eProxy: 1,
      annualKgCo2eProxy: 12,
      totalKgCo2eProxy: 3,
      generatedAt: "2026-11-01T00:00:00.000Z",
    } } });

    await expect(loadReportsQuotaProjection()).resolves.toEqual({
      available: true,
      services,
      impactTotals: {
        monthlyKgCo2eProxy: 1,
        annualKgCo2eProxy: 12,
        totalKgCo2eProxy: 3,
        generatedAt: "2026-11-01T00:00:00.000Z",
      },
    });
    expect(mocks.snapshotOnly).toHaveBeenCalledWith({ historyLimit: 24 });
  });

  it("keeps missing snapshots and read errors explicit", async () => {
    mocks.snapshotOnly.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("snapshot unavailable"));
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(loadReportsQuotaProjection()).resolves.toEqual({
        available: false,
        services: [],
        impactTotals: {
          monthlyKgCo2eProxy: null,
          annualKgCo2eProxy: null,
          totalKgCo2eProxy: null,
          generatedAt: null,
        },
      });
    }
  });
});
