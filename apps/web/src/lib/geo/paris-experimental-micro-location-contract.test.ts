import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  isParisExperimentalMicroLocationSnapshot,
  PARIS_EXPERIMENTAL_MICRO_LOCATION_MAX_AGE_MS,
  PARIS_EXPERIMENTAL_MICRO_LOCATION_SCHEMA_VERSION,
  type ParisExperimentalMicroLocationSnapshot,
} from "./paris-experimental-micro-location-contract";

const now = Date.parse("2026-12-13T12:00:00.000Z");
const experimentalSnapshot: unknown = JSON.parse(readFileSync(new URL("../../../data/geospatial/paris-micro-locations-experimental.json", import.meta.url), "utf8"));
const snapshot = {
  schemaVersion: PARIS_EXPERIMENTAL_MICRO_LOCATION_SCHEMA_VERSION,
  generatedAt: "2026-12-13T11:00:00.000Z",
  refreshedAt: "2026-12-13T11:00:00.000Z",
  rankingContribution: "inactive",
  territorialCoverage: { country: "FR", sourceScope: "catalogue-defined", spatialFilter: "broad_bbox_guard_only", exactCommuneAttribution: false, sourceGeometryPreserved: true },
  sources: [],
  records: [{ source: "velib", id: "1", label: null, category: null, geometry: null, temporal: null, attributes: {}, rankingContribution: "inactive" }],
} satisfies ParisExperimentalMicroLocationSnapshot;

describe("experimental micro-location snapshot freshness contract", () => {
  it("accepts the checked-in snapshot only under its honest, inactive coverage contract", () => {
    expect(isParisExperimentalMicroLocationSnapshot(experimentalSnapshot, Date.parse("2026-12-14T00:00:00.000Z"))).toBe(true);
    if (isParisExperimentalMicroLocationSnapshot(experimentalSnapshot, Date.parse("2026-12-14T00:00:00.000Z"))) {
      expect(experimentalSnapshot.rankingContribution).toBe("inactive");
      expect(experimentalSnapshot.records).toHaveLength(7_024);
      expect(experimentalSnapshot.records.every((record) => record.geometry !== null)).toBe(true);
      expect(new Set(experimentalSnapshot.records.map((record) => `${record.source}:${record.id}`)).size).toBe(7_024);
      expect(experimentalSnapshot.records.every((record) => record.rankingContribution === "inactive")).toBe(true);
    }
  });

  it("accepts a current Paris snapshot only while every signal remains inactive", () => {
    expect(isParisExperimentalMicroLocationSnapshot(snapshot, now)).toBe(true);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [{ ...snapshot.records[0], rankingContribution: "active" }] }, now)).toBe(false);
  });

  it("rejects a missing, future-dated, or expired source snapshot", () => {
    expect(isParisExperimentalMicroLocationSnapshot(null, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, refreshedAt: new Date(now + 1).toISOString() }, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, refreshedAt: new Date(now - PARIS_EXPERIMENTAL_MICRO_LOCATION_MAX_AGE_MS - 1).toISOString() }, now)).toBe(false);
  });

  it("rejects the retired snapshot version that asserted an unverified commune", () => {
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, schemaVersion: "paris-experimental-micro-locations-v1", territorialCoverage: { country: "FR", department: "75", commune: "75056", sourceGeometryPreserved: true } }, now)).toBe(false);
  });
});
