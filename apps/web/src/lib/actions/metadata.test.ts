import { describe, expect, it } from "vitest";
import {
  appendActionMetadataToNotes,
  deriveActionTitleFromMetadata,
  extractActionMetadataFromNotes,
  hasUnsupportedCigaretteButtsVisionEstimate,
  setActionGroupJoinEnabledInNotes,
} from "./metadata";
import { buildMetadataPayload, hasActionMetadata } from "./metadata-payload";
import { normalizeCigaretteButtsMeasurements } from "@/lib/waste/cigarette-butts-lot-normalization";
import { normalizeCigaretteButtsMeasurementsFromUserInput } from "@/lib/waste/cigarette-butts-user-normalization";

describe("action metadata notes", () => {
  it("derives a title from the first available non-blank source", () => {
    expect(deriveActionTitleFromMetadata({
      associationName: "  Association  ",
      actorName: "Organisateur",
      locationLabel: "Parc",
    })).toBe("Association");
    expect(deriveActionTitleFromMetadata({
      associationName: "  ",
      actorName: "  Organisateur  ",
      locationLabel: "Parc",
    })).toBe("Organisateur");
    expect(deriveActionTitleFromMetadata({ locationLabel: "  Parc  " })).toBe("Parc");
    expect(deriveActionTitleFromMetadata({ fallback: "Action importée" })).toBe("Action importée");
    expect(deriveActionTitleFromMetadata({})).toBe("Action sans structure");
  });

  it("appends and extracts submission mode and waste breakdown", () => {
    const notes = appendActionMetadataToNotes("Observation terrain", {
      submissionMode: "complete",
      associationName: "Collectif Nettoyons Paris",
      placeType: "Bois/Parc/Jardin/Square/Sentier",
      routeStyle: "souple",
      routeAdjustmentMessage: "Contourner l'avenue principale",
      wasteMeasurementMethod: "balance_suspendue",
      cigaretteButtsKg: 0,
      wasteBreakdown: {
        recyclablesKg: 2.4,
        glassKg: null,
        householdWasteKg: 0,
        otherWasteKg: null,
      },
    });
    const parsed = extractActionMetadataFromNotes(notes);

    expect(parsed.cleanNotes).toBe("Observation terrain");
    expect(parsed.submissionMode).toBe("complete");
    expect(parsed.associationName).toBe("Collectif Nettoyons Paris");
    expect(parsed.placeType).toBe("Bois/Parc/Jardin/Square/Sentier");
    expect(parsed.routeStyle).toBe("souple");
    expect(parsed.routeAdjustmentMessage).toBe("Contourner l'avenue principale");
    expect(parsed.wasteMeasurementMethod).toBe("balance_suspendue");
    expect(parsed.cigaretteButtsKg).toBe(0);
    expect(parsed.wasteBreakdown?.recyclablesKg).toBe(2.4);
    expect(parsed.wasteBreakdown?.householdWasteKg).toBe(0);
  });

  it("keeps plain notes when no metadata is provided", () => {
    const notes = appendActionMetadataToNotes("Simple note", {});
    const parsed = extractActionMetadataFromNotes(notes);

    expect(parsed.cleanNotes).toBe("Simple note");
    expect(parsed.submissionMode).toBeNull();
    expect(parsed.associationName).toBeNull();
    expect(parsed.wasteBreakdown).toBeNull();
    expect(parsed.groupJoinEnabled).toBe(false);
  });

  it("preserves the legacy routeStyle normalization when extracting metadata", () => {
    const parsed = extractActionMetadataFromNotes(
      `[cmm-meta]${JSON.stringify({ routeStyle: "direct" })}`,
    );

    expect(parsed.routeStyle).toBe("souple");
  });

  it("persists an open group form flag in metadata", () => {
    const notes = appendActionMetadataToNotes("Simple note", {
      groupJoinEnabled: true,
    });
    const parsed = extractActionMetadataFromNotes(notes);

    expect(parsed.cleanNotes).toBe("Simple note");
    expect(parsed.groupJoinEnabled).toBe(true);
  });

  it("persists a closed group form flag in metadata", () => {
    const notes = appendActionMetadataToNotes("Simple note", {
      groupJoinEnabled: false,
    });
    const parsed = extractActionMetadataFromNotes(notes);

    expect(parsed.cleanNotes).toBe("Simple note");
    expect(parsed.groupJoinEnabled).toBe(false);
  });

  it("extracts legacy association line and strips it from plain notes", () => {
    const parsed = extractActionMetadataFromNotes(
      "Observation locale\nAssociation: AEBCPEV",
    );
    expect(parsed.cleanNotes).toBe("Observation locale");
    expect(parsed.associationName).toBe("AEBCPEV");
  });

  it("drops the ingestion sync marker from clean notes", () => {
    const parsed = extractActionMetadataFromNotes(
      "Observation locale\n[google-sheet-sync]",
    );
    expect(parsed.cleanNotes).toBe("Observation locale");
  });

  it("toggles the persisted group join flag in-place", () => {
    const closedNotes = appendActionMetadataToNotes("Observation terrain", {
      submissionMode: "complete",
      groupJoinEnabled: false,
    });
    const reopenedNotes = setActionGroupJoinEnabledInNotes(closedNotes, true);
    const parsed = extractActionMetadataFromNotes(reopenedNotes);

    expect(parsed.cleanNotes).toBe("Observation terrain");
    expect(parsed.submissionMode).toBe("complete");
    expect(parsed.groupJoinEnabled).toBe(true);
  });

  it("round-trips raw, derived and provenance fields without collapsing them", () => {
    const cigaretteButtsMeasurements = normalizeCigaretteButtsMeasurements({
      cigaretteButtsMassKg: 1.2,
      cigaretteButtsCondition: "propre",
      deriveMissingFromMassOrCount: true,
    });
    const notes = appendActionMetadataToNotes("Observation terrain", {
      cigaretteButtsMeasurements,
    });
    const parsed = extractActionMetadataFromNotes(notes);

    expect(parsed.cigaretteButtsMeasurements).toEqual(
      cigaretteButtsMeasurements,
    );
    expect(parsed.cigaretteButtsMeasurements?.cigaretteButtsMassKg).toBe(1.2);
    expect(parsed.cigaretteButtsMeasurements?.cigaretteButtsCount).toBe(5_455);
    expect(parsed.cigaretteButtsMeasurements?.cigaretteButtsCountProvenance).toBe(
      "weight_converted",
    );
    expect(parsed.cigaretteButtsKg).toBe(1.2);
  });

  it("keeps a measured volume and leaves unavailable derivatives null", () => {
    const notes = appendActionMetadataToNotes(undefined, {
      cigaretteButtsMeasurements: normalizeCigaretteButtsMeasurements({
        cigaretteButtsVolumeLiters: 2,
      }),
    });
    const parsed = extractActionMetadataFromNotes(notes);

    expect(parsed.cigaretteButtsMeasurements?.cigaretteButtsVolumeLiters).toBe(2);
    expect(parsed.cigaretteButtsMeasurements?.cigaretteButtsMassKg).toBeNull();
    expect(parsed.cigaretteButtsMeasurements?.cigaretteButtsCount).toBeNull();
  });

  it("round-trips the latest scalar source and its volume conversion version", () => {
    const cigaretteButtsMeasurements = normalizeCigaretteButtsMeasurementsFromUserInput({
      cigaretteButtsVolumeLiters: 2.5,
      cigaretteButtsCondition: "humide",
      cigaretteButtsInputSource: "volume_l",
    });
    const notes = appendActionMetadataToNotes(undefined, { cigaretteButtsMeasurements });
    const parsed = extractActionMetadataFromNotes(notes);

    expect(parsed.cigaretteButtsMeasurements).toMatchObject({
      cigaretteButtsCount: 1_500,
      cigaretteButtsMassKg: 0.75,
      cigaretteButtsVolumeLiters: 2.5,
      cigaretteButtsInputSource: "volume_l",
      cigaretteButtsVolumeProvenance: "measured",
      cigaretteButtsVolumeConversionFormulaVersion: "cleanmymap-butts-volume-v3",
    });
  });

  it("round-trips volunteer sources and derived values without changing legacy notes", () => {
    const notes = appendActionMetadataToNotes("Action", {
      volunteerParticipation: {
        childrenCount: 2,
        adultCount: 4,
        retiredCount: 2,
        participantsCount: 8,
        effectiveVolunteerUnits: 6,
        effectiveVolunteerUnitsFormulaVersion: "effective-volunteer-units-v1",
      },
    });
    const parsed = extractActionMetadataFromNotes(notes);

    expect(parsed.volunteerParticipation).toMatchObject({
      childrenCount: 2,
      adultCount: 4,
      retiredCount: 2,
      participantsCount: 8,
      effectiveVolunteerUnits: 6,
    });
    expect(extractActionMetadataFromNotes("Legacy action").volunteerParticipation).toBeNull();
  });

  it("round-trips an explicitly unknown collector count as distinct from historical unknown", () => {
    const notes = appendActionMetadataToNotes("Bilan", {
      collectorsCountProvenance: "user_unknown",
    });

    expect(extractActionMetadataFromNotes(notes).collectorsCountProvenance).toBe("user_unknown");
  });

  it("keeps explicit zero and false metadata while ignoring an empty waste breakdown", () => {
    const metadata = {
      cigaretteButtsKg: 0,
      groupJoinEnabled: false,
      routeStyle: "direct" as const,
      wasteBreakdown: {
        recyclablesKg: null,
        glassKg: null,
        householdWasteKg: null,
        otherWasteKg: null,
      },
    };

    expect(hasActionMetadata(metadata)).toBe(true);
    expect(buildMetadataPayload(metadata)).toEqual({
      cigaretteButtsKg: 0,
      groupJoinEnabled: false,
      routeStyle: "souple",
    });
    expect(hasActionMetadata({ wasteBreakdown: metadata.wasteBreakdown })).toBe(false);
  });

  it("rejects a visual or AI butt estimate inside the persisted metadata marker without rewriting notes", () => {
    const raw = '[cmm-meta]{"visionEstimate":{"modelVersion":"legacy","cigaretteButts":{"value":12}}}';
    expect(hasUnsupportedCigaretteButtsVisionEstimate(raw)).toBe(true);
    expect(extractActionMetadataFromNotes(raw).visionEstimate).toBeNull();
    expect(raw).toContain('"cigaretteButts"');
  });
});
