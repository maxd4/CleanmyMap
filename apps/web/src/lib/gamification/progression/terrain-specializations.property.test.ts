import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { propertyTestOptions } from "@/__tests__/support/property-test-options";
import {
  buildTerrainSpecializationFacts,
  TERRAIN_SPECIALIZATIONS,
  thresholdsReachedByCount,
} from "./terrain-specializations";

describe("terrain specialization properties", () => {
  it("has an increasing reached-threshold sequence bounded by the action count", async () => {
    await fc.assert(fc.property(fc.integer({ min: 0, max: 500 }), (count) => {
      const thresholds = thresholdsReachedByCount(count);
      expect(thresholds.every((threshold) => threshold > 0 && threshold <= count)).toBe(true);
      expect(thresholds.every((threshold, index) => index === 0 || threshold > thresholds[index - 1]!)).toBe(true);
      expect(thresholdsReachedByCount(count + 1).length).toBeGreaterThanOrEqual(thresholds.length);
    }), propertyTestOptions);
  });

  it("deduplicates repeated action and role evidence idempotently", async () => {
    const actionIds = fc.uniqueArray(fc.integer({ min: 1, max: 100_000 }), { minLength: 0, maxLength: 30 });
    await fc.assert(fc.property(actionIds, fc.integer({ min: 0, max: TERRAIN_SPECIALIZATIONS.length - 1 }), (ids, roleIndex) => {
      const role = TERRAIN_SPECIALIZATIONS[roleIndex]!;
      const evidence = ids.map((id) => ({
        actionId: `action-${id}`,
        actionDate: "2026-01-01",
        actionCreatedAt: "2026-01-01T10:00:00Z",
        specializationId: role.id,
        roleCode: role.roleCode,
        attestationId: `attestation-${id}`,
        attestationRevision: 1,
        provenance: "planned_assignment" as const,
      }));

      expect(buildTerrainSpecializationFacts("user-property", [...evidence, ...evidence]))
        .toEqual(buildTerrainSpecializationFacts("user-property", evidence));
    }), propertyTestOptions);
  });
});
