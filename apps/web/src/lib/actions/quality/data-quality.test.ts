import { describe, expect, it } from "vitest";
import {
  auditActionData,
  buildMonthlyActionDataQualityReview,
} from "./data-quality";
import { buildActionDataContract } from "../contracts/contract-model";

function buildContract(overrides: {
  id: string;
  latitude: number | null;
  longitude: number | null;
  observedAt?: string;
}) {
  return buildActionDataContract({
    id: overrides.id,
    type: "action",
    status: "approved",
    source: "actions",
    observedAt: overrides.observedAt ?? "2026-08-04",
    locationLabel: "Quai de test",
    latitude: overrides.latitude,
    longitude: overrides.longitude,
    wasteKg: 4,
    cigaretteButts: 20,
    volunteersCount: 2,
    durationMinutes: 60,
  });
}

describe("action data quality contract", () => {
  it("blocks partial coordinates and keeps the anomaly explicit", () => {
    const result = auditActionData({
      observedAt: "2026-08-04",
      locationLabel: "Quai de test",
      latitude: 48.85,
      longitude: null,
      wasteKg: 4,
      volunteersCount: 2,
      durationMinutes: 60,
    });

    expect(result.status).toBe("blocking");
    expect(result.geolocation.state).toBe("partial");
    expect(result.blockingAnomalies.map((item) => item.code)).toContain(
      "partial_coordinates",
    );
  });

  it("distinguishes missing coordinates from invalid coordinates", () => {
    const missing = auditActionData({
      observedAt: "2026-08-04",
      locationLabel: "Quai de test",
      latitude: null,
      longitude: null,
      wasteKg: 4,
    });
    const invalid = auditActionData({
      observedAt: "2026-08-04",
      locationLabel: "Quai de test",
      latitude: 148.85,
      longitude: 2.35,
      wasteKg: 4,
    });

    expect(missing.geolocation.state).toBe("missing");
    expect(missing.status).toBe("warning");
    expect(invalid.geolocation.state).toBe("invalid");
    expect(invalid.status).toBe("blocking");
  });

  it("does not infer mass provenance from a photo estimate when no method is recorded", () => {
    const result = auditActionData({
      observedAt: "2026-08-04",
      locationLabel: "Quai de test",
      latitude: 48.85,
      longitude: 2.35,
      wasteKg: 4,
      geometrySource: "routed",
      geometryConfidence: 0.8,
      hasGeometry: true,
    });

    expect(result.provenance.measures).toBe("unknown");
    expect(result.provenance.geometry).toBe("reconstructed");
    expect(result.provenance.impact).toBe("derived");
    expect(result.warnings.map((item) => item.code)).not.toContain(
      "estimated_measure",
    );
  });

  it("keeps visual estimate, explicit zero, unknown, and measured mass distinct", () => {
    const result = auditActionData({
      observedAt: "2026-08-04",
      locationLabel: "Quai de test",
      wasteKg: 4,
      wasteMeasurementMethod: "estimation_visuelle",
    });

    expect(result.provenance.measures).toBe("estimated");
    expect(result.warnings.map((item) => item.code)).toContain("estimated_measure");
    expect(result.warnings.find((item) => item.code === "estimated_measure")?.message).toBe("Valeur estimée, non pesée");

    expect(auditActionData({ wasteKg: 0, wasteMeasurementMethod: "estimation_visuelle" }).provenance.measures).toBe("estimated");
    expect(auditActionData({ wasteKg: null, wasteMeasurementMethod: "estimation_visuelle" }).provenance.measures).toBe("missing");
    expect(auditActionData({ wasteKg: 4, wasteMeasurementMethod: null }).provenance.measures).toBe("unknown");
    expect(auditActionData({ wasteKg: 4, wasteMeasurementMethod: "balance_suspendue" }).provenance.measures).toBe("measured");
  });

  it.each([
    ["gpx_import", "observed"],
    ["gps_tracking", "observed"],
    ["manual", "declared"],
    ["reference", "reference"],
    ["routed", "reconstructed"],
    ["estimated_route", "estimated"],
    ["estimated_area", "estimated"],
    ["fallback_point", "fallback"],
  ] as const)("projects %s geometry source to %s provenance", (source, provenance) => {
    const result = auditActionData({
      observedAt: "2026-08-04",
      locationLabel: "Quai de test",
      latitude: 48.85,
      longitude: 2.35,
      wasteKg: 4,
      geometrySource: source,
      hasGeometry: true,
    });

    expect(result.provenance.geometry).toBe(provenance);
  });

  it("keeps absent and unknown geometry provenance explicit", () => {
    const missing = auditActionData({
      observedAt: "2026-08-04",
      locationLabel: "Quai de test",
      latitude: 48.85,
      longitude: 2.35,
      wasteKg: 4,
      hasGeometry: false,
    });
    const unknown = auditActionData({
      observedAt: "2026-08-04",
      locationLabel: "Quai de test",
      latitude: 48.85,
      longitude: 2.35,
      wasteKg: 4,
      hasGeometry: true,
    });

    expect(missing.provenance.geometry).toBe("missing");
    expect(unknown.provenance.geometry).toBe("unknown");
  });

  it("produces a monthly review and raises thresholds for blocking geolocation", () => {
    const review = buildMonthlyActionDataQualityReview({
      month: "2026-08",
      contracts: [
        buildContract({ id: "valid", latitude: 48.85, longitude: 2.35 }),
        buildContract({ id: "partial", latitude: 48.85, longitude: null }),
        buildContract({
          id: "outside-month",
          latitude: 48.85,
          longitude: 2.35,
          observedAt: "2026-07-31",
        }),
      ],
    });

    expect(review.inspectedCount).toBe(2);
    expect(review.geolocation.partial).toBe(1);
    expect(review.geometryProvenance.missing).toBe(1);
    expect(review.geometryProvenance.fallback).toBe(1);
    expect(review.status).toBe("blocking");
    expect(review.alerts.find((alert) => alert.id === "blocking-anomalies")?.message).toContain(
      "à revoir",
    );
    expect(review.alerts.map((alert) => alert.id)).toContain(
      "partial-geolocation",
    );
  });
});
