import { describe, expect, it } from "vitest";
import type { CreateActionPayload } from "../types";
import { buildActionInsertPayload, buildCreateActionGeometry, resolveCreateActionRouteTopology } from "./create-contract";

function createPayload(overrides: Partial<CreateActionPayload> = {}): CreateActionPayload {
  return {
    actionDate: "2026-09-26",
    locationLabel: "Paris",
    wasteKg: null,
    cigaretteButts: null,
    volunteersCount: 1,
    durationMinutes: 60,
    ...overrides,
  };
}

describe("create-action route topology contract", () => {
  it("persists a spontaneous client-forced declaration as false", () => {
    const payload = createPayload({ organizerType: "spontaneous", cleanmymapCollaborationDeclared: true });
    const persistedGeometry = buildCreateActionGeometry(payload, null);
    const insert = buildActionInsertPayload({ userId: "creator-1", payload, persistedGeometry, finalDrawing: null, status: "pending" });
    expect(insert.cleanmymap_collaboration_declared).toBe(false);
  });

  it("uses the explicit topology before preparation or legacy arrival inference", () => {
    expect(
      resolveCreateActionRouteTopology(
        createPayload({
          routeTopology: "loop",
          arrivalLocationLabel: "Arrivée",
          preparationData: { routeTopology: "point_to_point" },
        }),
      ),
    ).toEqual({ recordType: "action", routeTopology: "loop" });
  });

  it("falls back to preparation data and then to the arrival label", () => {
    expect(
      resolveCreateActionRouteTopology(
        createPayload({ preparationData: { routeTopology: "point_to_point" } }),
      ),
    ).toEqual({ recordType: "action", routeTopology: "point_to_point" });
    expect(
      resolveCreateActionRouteTopology(createPayload({ arrivalLocationLabel: "Arrivée" })),
    ).toEqual({ recordType: "action", routeTopology: "point_to_point" });
  });

  it("keeps clean-place records on the loop topology", () => {
    expect(
      resolveCreateActionRouteTopology(
        createPayload({ recordType: "clean_place", arrivalLocationLabel: "Complément" }),
      ),
    ).toEqual({ recordType: "clean_place", routeTopology: "loop" });
  });
});
