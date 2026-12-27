// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { RouteRiskHeatmapControls } from "./route-map-risk-layer";
import type { RouteRiskHeatmap, RouteRiskHeatmapCategory } from "@/lib/route/route-risk-heatmap-contract";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const heatmap = {
  schemaVersion: "route-risk-heatmap-v1",
  projectionKey: "paris-pantheon-jardin-des-plantes",
  projectionVersionId: "projection-1",
  networkVersionId: "network-1",
  generatedAt: "2026-11-04T10:00:00.000Z",
  counts: { sourceEdges: 1, projectedSegments: 3, predictedSegments: 2, unavailableSegments: 1, zonesIntersected: 1 },
  sourceVersions: {
    networkKey: "pilot",
    networkImporterVersion: "importer-v1",
    networkSourceSha256: "sha256",
    networkSourceRetrievedAt: "2026-11-04T08:00:00.000Z",
    pressureSnapshotId: "pressure-1",
    pressureSchemaVersion: "paris-pressure-v1",
    pressureGeneratedAt: "2026-11-04T08:30:00.000Z",
    pressureRefreshedAt: "2026-11-04T09:00:00.000Z",
    riskModelVersion: "risk-v3",
    serviceabilitySnapshotId: null,
    serviceabilitySchemaVersion: null,
    serviceabilityModelVersion: null,
    serviceabilityGeneratedAt: null,
    serviceabilityRefreshedAt: null,
  },
  segments: [{
    projectionSegmentId: "segment-1",
    coordinates: [[48.86, 2.36], [48.861, 2.361]],
    lengthM: 100,
    zoneId: "iris-1",
    intersectedZoneIds: ["iris-1"],
    effectiveResolution: "iris",
    riskStatus: "predicted",
    wasteRisk: 80,
    cigaretteButtRisk: 25,
    mixedRisk: 52,
    wasteConfidence: {
      dataCompleteness: 0.8,
      sourceCompleteness: 0.9,
      cleanlinessCorrectionCompleteness: 0.7,
      cleanlinessCorrectionSourceReliability: 0.8,
      score: 0.7,
      level: "medium",
      availableFactors: 4,
      totalFactors: 5,
      missingFactors: [],
    },
    cigaretteButtConfidence: {
      dataCompleteness: 0.5,
      sourceCompleteness: 0.6,
      cleanlinessCorrectionCompleteness: 0.4,
      cleanlinessCorrectionSourceReliability: 0.5,
      score: 0.4,
      level: "low",
      availableFactors: 3,
      totalFactors: 6,
      missingFactors: [],
    },
    sourceVersions: {
      networkKey: "pilot",
      networkImporterVersion: "importer-v1",
      networkSourceSha256: "sha256",
      networkSourceRetrievedAt: "2026-11-04T08:00:00.000Z",
      pressureSnapshotId: "pressure-1",
      pressureSchemaVersion: "paris-pressure-v1",
      pressureGeneratedAt: "2026-11-04T08:30:00.000Z",
      pressureRefreshedAt: "2026-11-04T09:00:00.000Z",
      riskModelVersion: "risk-v3",
      serviceabilitySnapshotId: null,
      serviceabilitySchemaVersion: null,
      serviceabilityModelVersion: null,
      serviceabilityGeneratedAt: null,
      serviceabilityRefreshedAt: null,
    },
    provenance: [],
    notes: [],
  }],
} satisfies RouteRiskHeatmap;

afterEach(() => document.body.replaceChildren());

describe("RouteRiskHeatmapControls", () => {
  it("changes local layer controls when activated", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root: Root = createRoot(host);

    function Harness() {
      const [category, setCategory] = useState<RouteRiskHeatmapCategory>("mixed");
      const [visible, setVisible] = useState(true);
      return <RouteRiskHeatmapControls
        heatmap={heatmap}
        category={category}
        onChange={(nextCategory) => setCategory(nextCategory)}
        visible={visible}
        onToggleVisibility={() => setVisible((current) => !current)}
        fr
      />;
    }

    act(() => root.render(<Harness />));

    const wasteButton = Array.from(host.querySelectorAll("button")).find((button) => button.textContent?.includes("Déchets"));
    const visibilityButton = Array.from(host.querySelectorAll("button")).find((button) => button.textContent?.includes("Masquer la projection"));
    expect(wasteButton?.getAttribute("aria-pressed")).toBe("false");
    expect(visibilityButton?.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      wasteButton?.click();
      visibilityButton?.click();
    });

    expect(host.querySelector('button[aria-pressed="true"]')?.textContent).toContain("Déchets");
    expect(Array.from(host.querySelectorAll("button")).find((button) => button.textContent?.includes("Afficher la projection"))?.getAttribute("aria-pressed")).toBe("false");
    expect(host.querySelector('[role="group"][aria-label="Filtrer la couche de risque"]')).not.toBeNull();
    act(() => root.unmount());
    host.remove();
  });

  it("exposes native focusable buttons with accessible names and pressed states", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root: Root = createRoot(host);

    act(() => root.render(<RouteRiskHeatmapControls heatmap={heatmap} category="mixed" visible={true}
      onToggleVisibility={() => undefined} fr />));

    const group = host.querySelector('[role="group"][aria-label="Filtrer la couche de risque"]');
    const wasteButton = Array.from(group?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent?.includes("Déchets"));
    const mixedButton = Array.from(group?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent?.includes("Mixte"));
    const visibilityButton = Array.from(host.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Masquer la projection"));

    expect(group?.getAttribute("aria-label")).toBe("Filtrer la couche de risque");
    expect(wasteButton?.getAttribute("type")).toBe("button");
    expect(wasteButton?.tabIndex).toBe(0);
    wasteButton?.focus();
    expect(document.activeElement).toBe(wasteButton);
    expect(wasteButton?.getAttribute("aria-pressed")).toBe("false");
    expect(mixedButton?.getAttribute("aria-pressed")).toBe("true");
    expect(visibilityButton?.getAttribute("type")).toBe("button");
    expect(visibilityButton?.getAttribute("aria-pressed")).toBe("true");

    act(() => root.unmount());
    host.remove();
  });
});
