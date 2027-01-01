import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchActionPollutionScoreReferences,
  invalidateActionPollutionScoreReferencesCache,
} from "./pollution-score-references";
import { POLLUTION_SCORE_REFERENCE_FORMULA_VERSION } from "@/lib/impact/scientific-projection-versions";

const globalReference = {
  wastePerVolunteer: 12,
  buttsPerVolunteer: 345,
  wasteSourceCount: 7,
  buttsSourceCount: 6,
};

describe("fetchActionPollutionScoreReferences", () => {
  beforeEach(() => {
    invalidateActionPollutionScoreReferencesCache();
  });

  it("reads the canonical V2 global row and keeps the reference units", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        scope: "global", region_country_code: null,
        region_code: null,
        region_name: null,
        waste_per_volunteer: "12",
        butts_per_volunteer: "345",
        waste_source_count: 7,
        butts_source_count: 6,
        formula_version: POLLUTION_SCORE_REFERENCE_FORMULA_VERSION,
        updated_at: "2026-09-13T03:00:00.000Z",
      }],
      error: null,
    });

    const references = await fetchActionPollutionScoreReferences({ rpc } as never);

    expect(rpc).toHaveBeenCalledWith("action_pollution_score_references_v3");
    expect(references).toEqual({
      global: globalReference,
      regionalReferences: {},
      formulaVersion: POLLUTION_SCORE_REFERENCE_FORMULA_VERSION,
    });
  });

  it("bypasses the process cache for a forced refresh after eligibility changes", async () => {
    const makeRpc = (waste: number) => vi.fn().mockResolvedValue({
      data: [{
        scope: "global", region_country_code: null, region_code: null, region_name: null,
        waste_per_volunteer: waste, butts_per_volunteer: 345,
        waste_source_count: 7, butts_source_count: 6,
        formula_version: POLLUTION_SCORE_REFERENCE_FORMULA_VERSION,
      }],
      error: null,
    });
    const firstRpc = makeRpc(12);
    await fetchActionPollutionScoreReferences({ rpc: firstRpc } as never);
    const freshRpc = makeRpc(9);

    const refreshed = await fetchActionPollutionScoreReferences({ rpc: freshRpc } as never, { bypassCache: true });

    expect(firstRpc).toHaveBeenCalledOnce();
    expect(freshRpc).toHaveBeenCalledOnce();
    expect(refreshed?.global.wastePerVolunteer).toBe(9);
  });

  it("normalizes distinct string region codes and keeps insufficient rows", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [
        {
          scope: "global", region_country_code: null,
          region_code: null,
          region_name: null,
          waste_per_volunteer: 20,
          butts_per_volunteer: 400,
          waste_source_count: 8,
          butts_source_count: 7,
          eligible_action_count: 9,
          formula_version: POLLUTION_SCORE_REFERENCE_FORMULA_VERSION,
        },
        {
          scope: "region", region_country_code: "FR",
          region_code: "01",
          region_name: "Ain",
          waste_per_volunteer: 12,
          butts_per_volunteer: 220,
          waste_source_count: 2,
          butts_source_count: 2,
          eligible_action_count: 2,
        },
        {
          scope: "region", region_country_code: "FR",
          region_code: "94",
          region_name: "Corse",
          waste_per_volunteer: 4,
          butts_per_volunteer: null,
          waste_source_count: 2,
          butts_source_count: 0,
          eligible_action_count: 2,
        },
        {
          scope: "region", region_country_code: "FR",
          region_code: "11",
          region_name: "Corse",
          waste_per_volunteer: 8,
          butts_per_volunteer: 180,
          waste_source_count: 1,
          butts_source_count: 1,
          eligible_action_count: 1,
        },
        {
          scope: "region", region_country_code: "FR",
          region_code: "04",
          region_name: "Guadeloupe",
          waste_per_volunteer: 10,
          butts_per_volunteer: 200,
          waste_source_count: 2,
          butts_source_count: 2,
          eligible_action_count: 2,
        },
      ],
      error: null,
    });

    const references = await fetchActionPollutionScoreReferences({ rpc } as never);

    expect(references?.regionalReferences).toEqual({
      "FR:01": { countryCode: "FR", regionCode: "01",
        regionName: "Ain",
        wastePerVolunteer: 12,
        buttsPerVolunteer: 220,
        wasteSourceCount: 2,
        buttsSourceCount: 2,
        eligibleActionCount: 2,
      },
      "FR:94": { countryCode: "FR", regionCode: "94",
        regionName: "Corse",
        wastePerVolunteer: 4,
        buttsPerVolunteer: null,
        wasteSourceCount: 2,
        buttsSourceCount: 0,
        eligibleActionCount: 2,
      },
      "FR:11": { countryCode: "FR", regionCode: "11",
        regionName: "Corse",
        wastePerVolunteer: 8,
        buttsPerVolunteer: 180,
        wasteSourceCount: 1,
        buttsSourceCount: 1,
        eligibleActionCount: 1,
      },
      "FR:04": { countryCode: "FR", regionCode: "04",
        regionName: "Guadeloupe",
        wastePerVolunteer: 10,
        buttsPerVolunteer: 200,
        wasteSourceCount: 2,
        buttsSourceCount: 2,
        eligibleActionCount: 2,
      },
    });
  });

  it("does not accept a region row as the global source", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        scope: "region", region_country_code: "FR",
        region_code: "01",
        region_name: "Ain",
        waste_per_volunteer: 12,
        butts_per_volunteer: 345,
        waste_source_count: 2,
        butts_source_count: 2,
      }],
      error: null,
    });

    await expect(fetchActionPollutionScoreReferences({ rpc } as never)).resolves.toBeNull();
  });

  it("does not serve a global reference fetched with an obsolete formula version", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        scope: "global", region_country_code: null,
        region_code: null,
        region_name: null,
        waste_per_volunteer: 12,
        butts_per_volunteer: 345,
        waste_source_count: 7,
        butts_source_count: 6,
        formula_version: "pollution-score-references-v1",
      }],
      error: null,
    });

    await expect(fetchActionPollutionScoreReferences({ rpc } as never)).resolves.toBeNull();
  });

  it("returns no reference when both components have no positive source", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{
        scope: "global", region_country_code: null,
        region_code: null,
        region_name: null,
        waste_per_volunteer: null,
        butts_per_volunteer: 0,
        waste_source_count: 0,
        butts_source_count: 0,
      }],
      error: null,
    });

    await expect(fetchActionPollutionScoreReferences({ rpc } as never)).resolves.toBeNull();
  });

  it("propagates the RPC error instead of falling back to old defaults", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: new Error("rpc unavailable"),
    });

    await expect(fetchActionPollutionScoreReferences({ rpc } as never)).rejects.toThrow(
      "rpc unavailable",
    );
  });
});
