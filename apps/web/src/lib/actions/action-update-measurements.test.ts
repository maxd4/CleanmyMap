import { describe, expect, it } from "vitest";
import type { ActionRow } from "@/types/database";
import {
  AmbiguousCigaretteButtsLotsUpdateError,
  buildActionUpdateMeasurements,
  type ActionUpdateMeasurements,
} from "./action-update-measurements";
import { CigaretteButtsLotsTotalLimitError } from "@/lib/waste/cigarette-butts";
import { extractActionMetadataFromNotes } from "./metadata";
import { buildActionUpdateNotes } from "./action-update-notes";
import { buildPersistedNotes } from "./persistence/notes";
import { normalizeCigaretteButtsMeasurements } from "../waste/cigarette-butts-lot-normalization";
import { normalizeVolunteerParticipation } from "./volunteer-participation";

function buildCurrent(notes: string | null): ActionRow {
  return {
    id: "action-42",
    created_at: "2026-09-15T09:00:00.000Z",
    updated_at: "2026-09-15T09:00:00.000Z",
    created_by_clerk_id: "creator-1",
    actor_name: "Test",
    organizer_type: null,
    action_date: "2026-09-20",
    location_label: "Paris",
    department_code: null,
    department_name: null,
    latitude: null,
    longitude: null,
    derived_geometry_kind: "point",
    derived_geometry_geojson: null,
    geometry_confidence: null,
    waste_kg: null,
    cigarette_butts: 1_750,
    volunteers_count: 1,
    duration_minutes: 30,
    event_start_time: "09:00:00",
    event_end_time: "10:00:00",
    notes,
    status: "approved",
    published_at: null,
    action_phase: "post_action_complete",
    preparation_data: null,
  } as unknown as ActionRow;
}

function buildMeasurementsMetadata(source: "mass" | "unknown") {
  const cigaretteButtsMeasurements = source === "mass"
    ? normalizeCigaretteButtsMeasurements({
        cigaretteButtsMassKg: 1,
        cigaretteButtsCondition: "humide",
        deriveMissingFromMassOrCount: true,
      })
    : normalizeCigaretteButtsMeasurements({
        cigaretteButtsCount: 1_700,
        cigaretteButtsMassKg: 1,
        cigaretteButtsCondition: "humide",
        cigaretteButtsCountProvenance: "unknown",
        cigaretteButtsMassProvenance: "unknown",
      });
  const notes = buildPersistedNotes({
    notes: "Action terrain",
    cigaretteButtsMeasurements,
  }, {
    resolvedCigaretteButtsMeasurements: cigaretteButtsMeasurements,
  });
  return { notes, metadata: extractActionMetadataFromNotes(notes) };
}

function updateMeasurements(
  current: ActionRow,
  body: Record<string, unknown>,
): ActionUpdateMeasurements {
  return buildActionUpdateMeasurements({
    current,
    body: body as never,
    currentMetadata: extractActionMetadataFromNotes(current.notes),
  });
}

describe("buildActionUpdateMeasurements cigarette-butt provenance", () => {
  it("keeps unknown typed demographic categories instead of restoring divergent notes on update", () => {
    const historicalNotes = buildPersistedNotes({
      notes: "Action",
      volunteerParticipation: normalizeVolunteerParticipation({
        childrenCount: 2,
        adultCount: 5,
        retiredCount: 3,
      }),
    });
    const current = {
      ...buildCurrent(historicalNotes),
      volunteers_count: 10,
      children_count: 4,
      adult_count: null,
      retired_count: null,
    } as ActionRow;

    const result = updateMeasurements(current, { volunteersCount: 12 });

    expect(result.updateData).toMatchObject({
      volunteers_count: 12,
      children_count: 4,
      adult_count: null,
      retired_count: null,
    });
    expect(result.nextVolunteerParticipation).toMatchObject({
      childrenCount: 4,
      adultCount: null,
      retiredCount: null,
    });
  });

  it("replaces, reprojects, and aggregates explicit lots without double counting", () => {
    const initial = normalizeCigaretteButtsMeasurements({
      cigaretteButtsLots: [
        { id: "count", source: "count", value: 100, condition: "propre" },
        { id: "volume", source: "volume_l", value: 1, condition: "propre" },
      ],
    });
    const notes = buildPersistedNotes({
      notes: "Action lots",
      cigaretteButtsMeasurements: initial,
    }, { resolvedCigaretteButtsMeasurements: initial });

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsLots: [
          { id: "count", source: "count", value: 100, condition: "propre" },
          { id: "mass", source: "mass_kg", value: 1, condition: "humide" },
        ],
      },
    });

    expect(result.nextCigaretteButtsMeasurements?.cigaretteButtsCount).toBe(2_100);
    expect(result.nextCigaretteButtsMeasurements?.cigaretteButtsLotsSummary).toMatchObject({
      totalCount: 2_100,
      countedCount: 100,
      estimatedCount: 2_000,
    });
    expect(result.updateData).toEqual({ cigarette_butts: 2_100 });
  });

  it("refuses a legacy scalar PATCH that could silently replace persisted lots", () => {
    const initial = normalizeCigaretteButtsMeasurements({
      cigaretteButtsLots: [{ id: "count", source: "count", value: 100, condition: "propre" }],
    });
    const notes = buildPersistedNotes({
      notes: "Action lots",
      cigaretteButtsMeasurements: initial,
    }, { resolvedCigaretteButtsMeasurements: initial });

    expect(() => updateMeasurements(buildCurrent(notes), { cigaretteButtsCount: 999 })).toThrow(
      AmbiguousCigaretteButtsLotsUpdateError,
    );
  });

  it("refuses a PATCH before building SQL update data when the derived total is too large", () => {
    expect(() => updateMeasurements(buildCurrent(null), {
      cigaretteButtsMeasurements: {
        cigaretteButtsLots: [
          { id: "first", source: "count", value: 5_000_000, condition: "propre" },
          { id: "second", source: "count", value: 5_000_000, condition: "propre" },
        ],
      },
    })).toThrow(CigaretteButtsLotsTotalLimitError);
  });

  it("recalculates only the derived count after a hydrated mass-source condition change", () => {
    const { notes } = buildMeasurementsMetadata("mass");

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: 1_750,
        cigaretteButtsMassKg: 1,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "propre",
        cigaretteButtsInputSource: "mass",
      },
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: 4_545,
      cigaretteButtsMassKg: 1,
      cigaretteButtsCondition: "propre",
      cigaretteButtsCountProvenance: "weight_converted",
      cigaretteButtsMassProvenance: "measured",
    });
    expect(result.updateData).toEqual({ cigarette_butts: 4_545 });
  });

  it("preserves an independent historical pair when its source is unknown", () => {
    const { notes } = buildMeasurementsMetadata("unknown");

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: 1_700,
        cigaretteButtsMassKg: 1,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "propre",
        cigaretteButtsInputSource: "unknown",
      },
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: 1_700,
      cigaretteButtsMassKg: 1,
      cigaretteButtsCountProvenance: "unknown",
      cigaretteButtsMassProvenance: "unknown",
      cigaretteButtsConversionFormulaVersion: null,
    });
  });

  it("does not requalify an ambiguous pair when no butt field is submitted", () => {
    const { notes } = buildMeasurementsMetadata("unknown");

    const result = updateMeasurements(buildCurrent(notes), {
      notes: "Correction indépendante",
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: 1_700,
      cigaretteButtsMassKg: 1,
      cigaretteButtsCountProvenance: "unknown",
      cigaretteButtsMassProvenance: "unknown",
      cigaretteButtsConversionFormulaVersion: null,
    });
    expect(result.hasButtsMeasurementUpdate).toBe(false);
  });

  it("does not trust a forged source hint when historical values are unchanged", () => {
    const { notes } = buildMeasurementsMetadata("unknown");

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: 1_700,
        cigaretteButtsMassKg: 1,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "propre",
        cigaretteButtsInputSource: "count",
      },
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCountProvenance: "unknown",
      cigaretteButtsMassProvenance: "unknown",
      cigaretteButtsConversionFormulaVersion: null,
    });
  });

  it("persists the preserved provenance through the update notes boundary", () => {
    const { notes } = buildMeasurementsMetadata("unknown");
    const currentMetadata = extractActionMetadataFromNotes(notes);
    const body = {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: 1_700,
        cigaretteButtsMassKg: 1,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "propre",
        cigaretteButtsInputSource: "unknown",
      },
      notes: "Action reprise",
    };
    const result = updateMeasurements(buildCurrent(notes), body);
    const nextNotes = buildActionUpdateNotes({
      body: body as never,
      currentMetadata,
      hasButtsMeasurementUpdate: result.hasButtsMeasurementUpdate,
      nextCigaretteButtsMeasurements: result.nextCigaretteButtsMeasurements,
      nextVolunteerParticipation: result.nextVolunteerParticipation,
    });

    expect(extractActionMetadataFromNotes(nextNotes).cigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: 1_700,
      cigaretteButtsMassKg: 1,
      cigaretteButtsCountProvenance: "unknown",
      cigaretteButtsMassProvenance: "unknown",
      cigaretteButtsConversionFormulaVersion: null,
    });
  });

  it("round trips an unchanged volume provenance through hydration, edit and notes serialization", () => {
    const measurements = normalizeCigaretteButtsMeasurements({
      cigaretteButtsCount: 1_700,
      cigaretteButtsMassKg: 1,
      cigaretteButtsVolumeLiters: 2.5,
      cigaretteButtsCondition: "humide",
      cigaretteButtsCountProvenance: "unknown",
      cigaretteButtsMassProvenance: "unknown",
      cigaretteButtsVolumeProvenance: "unknown",
    });
    const notes = buildPersistedNotes({
      notes: "Action terrain",
      cigaretteButtsMeasurements: measurements,
    }, {
      resolvedCigaretteButtsMeasurements: measurements,
    });
    const currentMetadata = extractActionMetadataFromNotes(notes);
    const body = {
      cigaretteButtsCount: 1_800,
      notes: "Volume historique conservé",
    };
    const result = updateMeasurements(buildCurrent(notes), body);
    const nextNotes = buildActionUpdateNotes({
      body: body as never,
      currentMetadata,
      hasButtsMeasurementUpdate: result.hasButtsMeasurementUpdate,
      nextCigaretteButtsMeasurements: result.nextCigaretteButtsMeasurements,
      nextVolunteerParticipation: result.nextVolunteerParticipation,
    });
    const reread = extractActionMetadataFromNotes(nextNotes).cigaretteButtsMeasurements;

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsVolumeLiters: 1_800 / 600,
      cigaretteButtsVolumeProvenance: "volume_converted",
    });
    expect(reread).toMatchObject({
      cigaretteButtsVolumeLiters: 1_800 / 600,
      cigaretteButtsVolumeProvenance: "volume_converted",
    });
  });

  it("keeps established independent observations when the condition changes", () => {
    const measurements = normalizeCigaretteButtsMeasurements({
      cigaretteButtsCount: 1_700,
      cigaretteButtsMassKg: 1,
      cigaretteButtsCondition: "humide",
      cigaretteButtsCountProvenance: "counted",
      cigaretteButtsMassProvenance: "measured",
    });
    const notes = buildPersistedNotes({
      notes: "Action terrain",
      cigaretteButtsMeasurements: measurements,
    }, {
      resolvedCigaretteButtsMeasurements: measurements,
    });

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: 1_700,
        cigaretteButtsMassKg: 1,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "propre",
        cigaretteButtsInputSource: "unknown",
      },
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: 1_700,
      cigaretteButtsMassKg: 1,
      cigaretteButtsCountProvenance: "counted",
      cigaretteButtsMassProvenance: "measured",
      cigaretteButtsConversionFormulaVersion: null,
    });
  });

  it("lets an explicit count edit replace an ambiguous historical source", () => {
    const { notes } = buildMeasurementsMetadata("unknown");

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: 2_000,
        cigaretteButtsMassKg: 1.1428571428571428,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "humide",
        cigaretteButtsInputSource: "count",
      },
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: 2_000,
      cigaretteButtsMassProvenance: "weight_converted",
      cigaretteButtsCountProvenance: "counted",
    });
    expect(result.nextCigaretteButtsMeasurements?.cigaretteButtsConversionFormulaVersion).toBe(
      "impact-terrain-2026-butts-mass-v3",
    );
  });

  it("lets an explicit mass edit replace an ambiguous historical source", () => {
    const { notes } = buildMeasurementsMetadata("unknown");

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: 1_750,
        cigaretteButtsMassKg: 1.2,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "humide",
        cigaretteButtsInputSource: "mass",
      },
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: 2_400,
      cigaretteButtsMassKg: 1.2,
      cigaretteButtsCountProvenance: "weight_converted",
      cigaretteButtsMassProvenance: "measured",
    });
  });

  it("keeps an explicit clear request as null values", () => {
    const { notes } = buildMeasurementsMetadata("mass");

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: null,
        cigaretteButtsMassKg: null,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: null,
        cigaretteButtsInputSource: null,
      },
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: null,
      cigaretteButtsMassKg: null,
      cigaretteButtsVolumeLiters: null,
      cigaretteButtsConversionFormulaVersion: null,
    });
    expect(result.updateData).toEqual({ cigarette_butts: null });
  });

  it("preserves the other unknown historical value when the PATCH clears only count", () => {
    const { notes } = buildMeasurementsMetadata("unknown");

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: null,
        cigaretteButtsMassKg: 1,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "humide",
        cigaretteButtsInputSource: "unknown",
      },
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: null,
      cigaretteButtsMassKg: 1,
      cigaretteButtsCountProvenance: "unknown",
      cigaretteButtsMassProvenance: "unknown",
    });
    expect(result.updateData).toEqual({ cigarette_butts: null });

    const nextNotes = buildActionUpdateNotes({
      body: {
        cigaretteButtsMeasurements: {
          cigaretteButtsCount: null,
          cigaretteButtsMassKg: 1,
          cigaretteButtsVolumeLiters: null,
          cigaretteButtsCondition: "humide",
          cigaretteButtsInputSource: "unknown",
        },
      } as never,
      currentMetadata: extractActionMetadataFromNotes(notes),
      hasButtsMeasurementUpdate: result.hasButtsMeasurementUpdate,
      nextCigaretteButtsMeasurements: result.nextCigaretteButtsMeasurements,
      nextVolunteerParticipation: result.nextVolunteerParticipation,
    });
    expect(extractActionMetadataFromNotes(nextNotes).cigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: null,
      cigaretteButtsMassKg: 1,
      cigaretteButtsMassProvenance: "unknown",
    });
  });

  it("preserves the other unknown historical value when the PATCH clears only mass", () => {
    const { notes } = buildMeasurementsMetadata("unknown");

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: 1_700,
        cigaretteButtsMassKg: null,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "humide",
        cigaretteButtsInputSource: "unknown",
      },
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: 1_700,
      cigaretteButtsMassKg: null,
      cigaretteButtsCountProvenance: "unknown",
      cigaretteButtsMassProvenance: "unknown",
    });
  });

  it("preserves an independent measured mass when the PATCH clears the count", () => {
    const measurements = normalizeCigaretteButtsMeasurements({
      cigaretteButtsCount: 1_700,
      cigaretteButtsMassKg: 1,
      cigaretteButtsCondition: "humide",
      cigaretteButtsCountProvenance: "counted",
      cigaretteButtsMassProvenance: "measured",
    });
    const notes = buildPersistedNotes({
      notes: "Action terrain",
      cigaretteButtsMeasurements: measurements,
    }, { resolvedCigaretteButtsMeasurements: measurements });

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: null,
        cigaretteButtsMassKg: 1,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "humide",
        cigaretteButtsInputSource: "count",
      },
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: null,
      cigaretteButtsMassKg: 1,
      cigaretteButtsCountProvenance: "unknown",
      cigaretteButtsMassProvenance: "measured",
    });
  });

  it("does not retain a derived mass when its counted source is cleared through PATCH", () => {
    const measurements = normalizeCigaretteButtsMeasurements({
      cigaretteButtsCount: 1_700,
      cigaretteButtsCondition: "humide",
      deriveMissingFromMassOrCount: true,
    });
    const notes = buildPersistedNotes({
      notes: "Action terrain",
      cigaretteButtsMeasurements: measurements,
    }, { resolvedCigaretteButtsMeasurements: measurements });

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: null,
        cigaretteButtsMassKg: measurements.cigaretteButtsMassKg,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "humide",
        cigaretteButtsInputSource: "count",
      },
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: null,
      cigaretteButtsMassKg: null,
      cigaretteButtsConversionFormulaVersion: null,
    });
  });

  it("keeps a source when the PATCH clears only its derived counterpart", () => {
    const measurements = normalizeCigaretteButtsMeasurements({
      cigaretteButtsMassKg: 1,
      cigaretteButtsCondition: "humide",
      deriveMissingFromMassOrCount: true,
    });
    const notes = buildPersistedNotes({
      notes: "Action terrain",
      cigaretteButtsMeasurements: measurements,
    }, { resolvedCigaretteButtsMeasurements: measurements });

    const result = updateMeasurements(buildCurrent(notes), {
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: null,
        cigaretteButtsMassKg: 1,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "humide",
        cigaretteButtsInputSource: "mass",
      },
    });

    expect(result.nextCigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: null,
      cigaretteButtsMassKg: 1,
      cigaretteButtsMassProvenance: "measured",
      cigaretteButtsConversionFormulaVersion: "impact-terrain-2026-butts-mass-v3",
    });
  });
});
