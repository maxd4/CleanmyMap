import { describe, expect, it } from "vitest";
import {
  isParisExperimentalMicroLocationSnapshot,
  PARIS_EXPERIMENTAL_MICRO_LOCATION_MAX_AGE_MS,
  PARIS_EXPERIMENTAL_MICRO_LOCATION_SCHEMA_VERSION,
  type ParisExperimentalMicroLocationSnapshot,
} from "./paris-experimental-micro-location-contract";

const now = Date.parse("2026-12-13T12:00:00.000Z");
const snapshot = {
  schemaVersion: PARIS_EXPERIMENTAL_MICRO_LOCATION_SCHEMA_VERSION,
  generatedAt: "2026-12-13T11:00:00.000Z",
  refreshedAt: "2026-12-13T11:00:00.000Z",
  rankingContribution: "inactive",
  territorialCoverage: { country: "FR", department: "75", commune: "75056", sourceGeometryPreserved: true },
  sources: [],
  records: [{ source: "velib", id: "1", label: null, category: null, geometry: null, temporal: null, attributes: {}, rankingContribution: "inactive" }],
} satisfies ParisExperimentalMicroLocationSnapshot;

describe("experimental micro-location snapshot freshness contract", () => {
  it("accepts a current Paris snapshot only while every signal remains inactive", () => {
    expect(isParisExperimentalMicroLocationSnapshot(snapshot, now)).toBe(true);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, records: [{ ...snapshot.records[0], rankingContribution: "active" }] }, now)).toBe(false);
  });

  it("rejects a missing, future-dated, or expired source snapshot", () => {
    expect(isParisExperimentalMicroLocationSnapshot(null, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, refreshedAt: new Date(now + 1).toISOString() }, now)).toBe(false);
    expect(isParisExperimentalMicroLocationSnapshot({ ...snapshot, refreshedAt: new Date(now - PARIS_EXPERIMENTAL_MICRO_LOCATION_MAX_AGE_MS - 1).toISOString() }, now)).toBe(false);
  });
});
