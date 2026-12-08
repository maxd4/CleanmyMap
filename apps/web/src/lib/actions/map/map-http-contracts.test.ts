import { describe, expect, it } from "vitest";
import { buildMapResponseItems, mapFeedRowsToPublicContracts } from "./map-http-contracts";

function row(overrides: Record<string, unknown> = {}) {
  return {
    source: "actions",
    entity_type: "action",
    id: "action-1",
    created_at: "2026-10-29T10:00:00.000Z",
    updated_at: "2026-10-29T10:05:00.000Z",
    status: "approved",
    observed_at: "2026-10-29",
    location_label: "Paris",
    latitude: 48.85,
    longitude: 2.35,
    waste_kg: 1,
    cigarette_butts: 10,
    volunteers_count: 15,
    duration_minutes: 60,
    notes: null,
    derived_geometry_kind: "point",
    derived_geometry_geojson: null,
    geometry_confidence: 1,
    geometry_source: "fallback_point",
    ...overrides,
  };
}

describe("public action map classification hydration", () => {
  it("hydrates the three public classification fields without a creator identity", () => {
    const [contract] = mapFeedRowsToPublicContracts([row({
      action_context: "school",
      action_context_source: "automatic_children_ratio",
      school_context_confirmed: null,
    })]);

    expect(contract?.metadata).toMatchObject({
      actionContext: "school",
      actionContextSource: "automatic_children_ratio",
      schoolContextConfirmed: null,
    });
    expect(contract?.createdByClerkId).toBeNull();
  });

  it("keeps historical NULL context and sanitizes public preparation data", () => {
    const [contract] = mapFeedRowsToPublicContracts([row({
      action_context: null,
      action_context_source: null,
      school_context_confirmed: null,
      public_preparation_data: {
        routeTargetDistanceKm: 4,
        privateOwnerId: "must-not-cross-the-boundary",
      },
    })]);

    expect(contract?.metadata.actionContext).toBeNull();
    expect(contract?.metadata.actionContextSource).toBeNull();
    expect(contract?.metadata.preparationData).toMatchObject({ routeTargetDistanceKm: 4 });
    expect(contract?.metadata.preparationData).not.toHaveProperty("privateOwnerId");
  });

  it("keeps the application mapper bound to the public status projection", () => {
    expect(mapFeedRowsToPublicContracts([row({ status: "pending" })])).toEqual([]);
  });

  it("applies the same persisted context filter to the direct RPC fallback", () => {
    const contracts = mapFeedRowsToPublicContracts([
      row({ id: "citizen", action_context: "citizen" }),
      row({ id: "company", action_context: "company" }),
      row({ id: "unknown", action_context: null }),
    ]);

    const items = buildMapResponseItems({
      remoteContracts: contracts,
      scope: { kind: "global", value: null },
      types: null,
      pollutionScoreReferences: null,
      impact: null,
      qualityMin: null,
      contextFilter: "company",
      limit: 20,
    });

    expect(items.map((item) => item.id)).toEqual(["company"]);
  });

  it("restricts the direct RPC fallback to observed action entities when requested", () => {
    const contracts = mapFeedRowsToPublicContracts([
      row({ id: "action", entity_type: "action" }),
      row({ id: "spot", entity_type: "spot" }),
      row({ id: "clean-place", entity_type: "clean_place" }),
    ]);
    const items = buildMapResponseItems({
      remoteContracts: contracts,
      scope: { kind: "global", value: null },
      types: ["action"],
      pollutionScoreReferences: null,
      impact: null,
      qualityMin: null,
      contextFilter: "all",
      limit: 20,
    });
    expect(items.map((item) => item.id)).toEqual(["action"]);
  });
});
