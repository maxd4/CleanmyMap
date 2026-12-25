import { describe, expect, it } from "vitest";
import {
  isCleanwalkLogisticsSnapshot,
  isCleanwalkLogisticsSnapshotStale,
  isCleanwalkParisDataSnapshot,
  isCleanwalkParisDataSnapshotStale,
  type CleanwalkLogisticsSnapshot,
  type CleanwalkParisDataSnapshot,
} from "./cleanwalk-logistics-contract";

const snapshot: CleanwalkLogisticsSnapshot = {
  schemaVersion: 1,
  retrievedAt: "2026-12-25T00:00:00.000Z",
  coverage: { department: "75", exhaustive: false, note: "Présélection textuelle." },
  sources: {
    ademeQfdmo: { updatedAt: "2026-12-21T00:00:00.000Z", rowCount: 2, license: "LO 2.0" },
    sinoeDma: { updatedAt: "2026-12-20T00:00:00.000Z", rowCount: 1, license: "LO" },
  },
  facilities: [{
    id: "facility-1", source: "sinoe-dma", name: "Déchèterie", kind: "decheterie",
    latitude: 48.86, longitude: 2.35, address: null, postalCode: "75001",
    sourceUrl: "https://example.test", acceptedWasteCodes: ["01.3"], acceptedWasteOrigin: "DMA", services: [],
    attribution: "ADEME — SINOE", sourceYear: 2023, sourceUpdatedAt: "2025-01-01",
    geolocationQuality: "Qualité suffisante",
  }],
};

const parisDataSnapshot: CleanwalkParisDataSnapshot = {
  schemaVersion: "paris-experimental-micro-locations-v3",
  generatedAt: "2026-12-25T00:00:00.000Z",
  rankingContribution: "inactive",
  sources: [],
  records: [{
    source: "dmrWaste", recordKind: "report", id: "report-1", label: "Mégots", category: "waste_or_soiling_report",
    geometry: { type: "Point", coordinates: [2.35, 48.86] }, observedAt: "2026-09-24", attributes: { publicationLag: "about_3_months" },
  }],
};

describe("cleanwalk logistics snapshot contract", () => {
  it("accepts Paris infrastructure snapshots with coordinates and explicit non-exhaustive coverage", () => {
    expect(isCleanwalkLogisticsSnapshot(snapshot)).toBe(true);
    expect(isCleanwalkLogisticsSnapshot({ ...snapshot, coverage: { ...snapshot.coverage, exhaustive: true } })).toBe(false);
    expect(isCleanwalkLogisticsSnapshot({ ...snapshot, facilities: [{ ...snapshot.facilities[0], latitude: 91 }] })).toBe(false);
  });

  it("marks a snapshot stale only after its bounded age or an invalid date", () => {
    const now = Date.parse(snapshot.retrievedAt) + 45 * 86_400_000;
    expect(isCleanwalkLogisticsSnapshotStale(snapshot, now)).toBe(false);
    expect(isCleanwalkLogisticsSnapshotStale(snapshot, now + 1)).toBe(true);
    expect(isCleanwalkLogisticsSnapshotStale({ ...snapshot, retrievedAt: "invalid" }, now)).toBe(true);
  });

  it("keeps Paris Data reports and infrastructure typed separately and rejects future or stale captures", () => {
    expect(isCleanwalkParisDataSnapshot(parisDataSnapshot)).toBe(true);
    expect(isCleanwalkParisDataSnapshot({ ...parisDataSnapshot, records: [{ ...parisDataSnapshot.records[0], geometry: { type: "Point", coordinates: [200, 95] } }] })).toBe(false);
    const now = Date.parse(parisDataSnapshot.generatedAt);
    expect(isCleanwalkParisDataSnapshotStale(parisDataSnapshot, now)).toBe(false);
    expect(isCleanwalkParisDataSnapshotStale(parisDataSnapshot, now + 46 * 86_400_000)).toBe(true);
    expect(isCleanwalkParisDataSnapshotStale({ ...parisDataSnapshot, generatedAt: new Date(now + 1).toISOString() }, now)).toBe(true);
  });
});
