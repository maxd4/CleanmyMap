import { describe, expect, it } from "vitest";
import type { ApprovedActionForCalibration } from "./route-calibration-types";
import { buildCalibrationDataset } from "./route-calibration";

type CompletedActionForCalibration = ApprovedActionForCalibration & {
  actionPhase: "post_action_complete";
};

describe("route calibration readiness with real-world-shaped actions", () => {
  it("keeps five approved completed actions without route context excluded and data_insufficient", () => {
    const actions: CompletedActionForCalibration[] = [1.5, 0, null, null, null].map(
      (wasteKg, index) => ({
        id: `sample-action-${index + 1}`,
        status: "approved",
        actionPhase: "post_action_complete",
        actionDate: "2026-12-30",
        locationLabel: "Synthetic aggregate fixture",
        wasteKg,
        cigaretteButts: index + 1,
        volunteersCount: index + 2,
        durationMinutes: 45 + index,
        preparationData: { actionTitle: "Synthetic completed action" },
      }),
    );

    const dataset = buildCalibrationDataset(actions);

    expect(actions.map((action) => action.wasteKg)).toEqual([1.5, 0, null, null, null]);
    expect(dataset.entries).toEqual(actions.map((action) => ({
      status: "excluded",
      actionId: action.id,
      reason: "missing_historical_context",
    })));
    expect(dataset.samples).toEqual([]);
    expect(dataset.readiness.calibrationStatus).toBe("data_insufficient");
  });
});
