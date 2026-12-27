import { describe, expect, it } from "vitest";
import { preparationDataSchema } from "@/lib/validation/action-preparation";
import {
  ACTION_PREPARATION_CHECKLIST_DEFAULTS,
  normalizeActionPreparationContract,
  normalizeActionOrganizationalRelations,
  normalizeActionOrganizationalRelationsForFrame,
  resolveActionExpectedParticipants,
  normalizeEquipmentInventory,
  normalizeRefreshmentsProvided,
  normalizePreparationChecklist,
  normalizeSuggestedMaterials,
} from "./preparation-contract";

describe("ActionPreparationData preparation extensions", () => {
  it("accepts an explicit plogging choice and rejects a non-boolean value", () => {
    expect(preparationDataSchema.parse({ plogging: true }).plogging).toBe(true);
    expect(preparationDataSchema.parse({ plogging: false }).plogging).toBe(false);
    expect(preparationDataSchema.safeParse({ plogging: "yes" }).success).toBe(false);
  });

  it("keeps declared session distance, steps and provenance separate from trace geometry", () => {
    const declared = {
      durationMinutesDeclared: true,
      declaredTotalDistanceMeters: 520,
      declaredStepCount: 908,
      declaredActivitySummarySource: "user_declared",
      routeObservedDistanceKm: 0.302,
    };

    expect(preparationDataSchema.parse(declared)).toEqual(declared);
    expect(preparationDataSchema.parse({
      declaredTotalDistanceMeters: 0,
      declaredStepCount: 0,
      declaredActivitySummarySource: "unknown",
    })).toMatchObject({ declaredTotalDistanceMeters: 0, declaredStepCount: 0 });
    expect(preparationDataSchema.parse({
      declaredTotalDistanceMeters: null,
      declaredStepCount: null,
      declaredActivitySummarySource: "strava_declared",
    })).toMatchObject({ declaredTotalDistanceMeters: null, declaredStepCount: null });
    for (const invalid of [
      { declaredTotalDistanceMeters: Number.NaN },
      { declaredTotalDistanceMeters: Number.POSITIVE_INFINITY },
      { declaredTotalDistanceMeters: -0.01 },
      { declaredTotalDistanceMeters: 1_000_001 },
      { declaredStepCount: -1 },
      { declaredStepCount: 1.5 },
      { declaredStepCount: 10_000_001 },
      { declaredActivitySummarySource: "verified_strava" },
    ]) {
      expect(preparationDataSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("keeps the default checklist explicit and entirely unchecked", () => {
    expect(ACTION_PREPARATION_CHECKLIST_DEFAULTS).toHaveLength(4);
    expect(ACTION_PREPARATION_CHECKLIST_DEFAULTS.every((item) => !item.checked)).toBe(true);
  });

  it("normalizes declared organizational relations without granting identity", () => {
    expect(normalizeActionOrganizationalRelations({
      initiator: { kind: "external_structure", organizerType: "school", name: " Université Exemple " },
      partners: [{ organizerType: "local_authority", name: " Ville Exemple ", role: "funding" }, { organizerType: "school", name: "", role: "other" }],
      participantOrigins: [{ category: " Lycée " }, { category: " Lycée " }, { category: "" }],
    })).toEqual({
      initiator: { kind: "external_structure", organizerType: "school", name: "Université Exemple" },
      partners: [{ organizerType: "local_authority", name: "Ville Exemple", role: "funding" }],
      participantOrigins: [{ category: "Lycée" }],
    });
    expect(normalizeActionPreparationContract({ organizationalRelations: { partners: [{ organizerType: "school", name: "École", role: "admin" }] } })).toEqual({});
  });

  it("preserves stable coorganizer keys and bounded expected headcounts", () => {
    const key = "71c7013e-ace8-4a82-bf27-108f9b1d995e";
    expect(normalizeActionOrganizationalRelations({
      primaryExpectedParticipants: 4,
      independentExpectedParticipants: 2,
      coorganizers: [
        { structureKey: key, organizerType: "association", organizerId: "association-verified", name: " Collectif local ", expectedParticipants: 3 },
        { structureKey: key, organizerType: "school", organizerId: null, name: "Duplicate key", expectedParticipants: 9 },
        { structureKey: "invalid", organizerType: "school", organizerId: null, name: "Invalid key", expectedParticipants: 1 },
      ],
    })).toEqual({
      primaryExpectedParticipants: 4,
      independentExpectedParticipants: 2,
      coorganizers: [{ structureKey: key, organizerType: "association", organizerId: "association-verified", name: "Collectif local", expectedParticipants: 3 }],
    });
  });

  it("converts legacy per-origin team counts to one global count and removes them", () => {
    const key = "71c7013e-ace8-4a82-bf27-108f9b1d995e";
    expect(normalizeActionOrganizationalRelations({
      primaryExpectedTeams: 2,
      independentExpectedTeams: 1,
      coorganizers: [{ structureKey: key, organizerType: "association", organizerId: null, name: "Association", expectedParticipants: 3, expectedTeams: 2 }],
    })).toEqual({ expectedTeamCount: 5, coorganizers: [{ structureKey: key, organizerType: "association", organizerId: null, name: "Association", expectedParticipants: 3 }] });
  });

  it("keeps spontaneous participants individual and removes organizational attribution", () => {
    expect(normalizeActionOrganizationalRelationsForFrame("spontaneous", {
      primaryExpectedParticipants: 4,
      independentExpectedParticipants: 1,
      expectedTeamCount: 2,
      initiator: { kind: "organizer" },
      coorganizers: [{ structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e", organizerType: "association", organizerId: null, name: "Fictive", expectedParticipants: 8 }],
    })).toEqual({ primaryExpectedParticipants: 0, independentExpectedParticipants: 13, expectedTeamCount: 2 });
  });

  it("resolves legacy aggregates idempotently without inventing their unknown primary share", () => {
    const key = "71c7013e-ace8-4a82-bf27-108f9b1d995e";
    const coorganizer = { structureKey: key, organizerType: "association" as const, organizerId: null, name: "Association", expectedParticipants: 3 };
    for (const relations of [
      normalizeActionOrganizationalRelations({ independentExpectedParticipants: 2 }),
      normalizeActionOrganizationalRelations({ coorganizers: [coorganizer] }),
      normalizeActionOrganizationalRelations({ independentExpectedParticipants: 2, coorganizers: [coorganizer] }),
    ]) {
      const first = resolveActionExpectedParticipants({ legacyTotal: 10, relations });
      const second = resolveActionExpectedParticipants({ legacyTotal: first.total, relations });
      expect(first).toEqual({ primary: undefined, total: 10 });
      expect(second).toEqual(first);
    }
    expect(resolveActionExpectedParticipants({ legacyTotal: 10001, relations: { coorganizers: [coorganizer] } }).total).toBeUndefined();
    expect(resolveActionExpectedParticipants({ relations: { coorganizers: [coorganizer] } }).total).toBe(3);
    expect(resolveActionExpectedParticipants({ relations: { independentExpectedParticipants: 2, coorganizers: [coorganizer] } }).total).toBe(5);
    expect(resolveActionExpectedParticipants({ legacyTotal: 10, relations: { primaryExpectedParticipants: 7, independentExpectedParticipants: 2 } }))
      .toEqual({ primary: 7, total: 9 });
    expect(resolveActionExpectedParticipants({ legacyTotal: 5, relations: { primaryExpectedParticipants: 0, independentExpectedParticipants: 6 } }))
      .toEqual({ primary: 0, total: 6 });
  });

  it("bounds and deduplicates structured checklist items without converting prose", () => {
    expect(normalizePreparationChecklist([
      { key: "materials_checked", label: " Matériel vérifié ", checked: false },
      { key: "materials_checked", label: "Doublon", checked: true },
      { key: "bad", label: "", checked: true },
      { key: "custom_1", label: "Élément libre", checked: true },
    ])).toEqual([
      { key: "materials_checked", label: "Matériel vérifié", checked: false },
      { key: "custom_1", label: "Élément libre", checked: true },
    ]);
    expect(normalizePreparationChecklist("Matériel vérifié")).toBeUndefined();
  });

  it("accepts only the bounded material suggestion vocabulary", () => {
    expect(normalizeSuggestedMaterials(["gloves", "gloves", "unknown", 1])).toEqual(["gloves"]);
  });

  it("keeps absent quantities absent while preserving zero and independent booleans", () => {
    const saved = normalizeEquipmentInventory({ glovesPairs: 0, garbageBags: undefined, firstAidKitAvailable: false, unknown: 4 });
    expect(saved).toEqual({
      glovesPairs: 0,
      firstAidKitAvailable: false,
    });
    expect(normalizeEquipmentInventory(saved)).toEqual(saved);
    expect(normalizeRefreshmentsProvided({ waterDuringAction: true, drinksAfterAction: false })).toEqual({
      waterDuringAction: true,
      drinksAfterAction: false,
    });
  });

  it("removes invalid structured values at the server normalization boundary", () => {
    expect(normalizeActionPreparationContract({
      interventionMode: { version: "unknown", mode: "itinerary" },
      accessibilityStatus: "certified_pmr",
      suggestedMaterials: ["unknown"],
      equipmentInventory: { glovesPairs: -1, unknown: 1 },
      refreshmentsProvided: { waterDuringAction: "yes" },
      preparationChecklist: [{ key: "x", label: "ok", checked: false }],
      checklistBeforeDeparture: "Matériel vérifié",
    })).toEqual({
      preparationChecklist: [{ key: "x", label: "ok", checked: false }],
      checklistBeforeDeparture: "Matériel vérifié",
    });
  });

  it("bounds inclusive day-of plans and drops invalid source dates without inventing observations", () => {
    expect(normalizeActionPreparationContract({
      accessibilityPausePlan: "  Pause près du point de rendez-vous  ",
      accessibilityEarlyDeparturePlan: "Sortie convenue avec le référent",
      accessibilityAlternativeMissions: ["Tri", "Tri", " ", "x".repeat(121)],
      accessibilityConditionsSource: "Service municipal",
      accessibilityConditionsVerifiedAt: "2026-11-21",
    })).toEqual({
      accessibilityPausePlan: "Pause près du point de rendez-vous",
      accessibilityEarlyDeparturePlan: "Sortie convenue avec le référent",
      accessibilityAlternativeMissions: ["Tri"],
      accessibilityConditionsSource: "Service municipal",
      accessibilityConditionsVerifiedAt: "2026-11-21",
    });
    expect(normalizeActionPreparationContract({ accessibilityConditionsVerifiedAt: "hier" })).toEqual({});
    expect(normalizeActionPreparationContract({ accessibilityConditionsVerifiedAt: "2026-02-31" })).toEqual({});
  });

  it("retains only bounded server observations with a non-future date and definition fingerprint", () => {
    const hash = "d".repeat(64);
    expect(normalizeActionPreparationContract({ accessibilityObservedMeasures: [
      { key: "pause-plan", definitionHash: hash, label: "Pause", evidenceKind: "organizer_observation", observedAt: new Date().toISOString().slice(0, 10) },
      { key: "future", definitionHash: hash, label: "Future", evidenceKind: "participant_feedback", observedAt: "2999-01-01" },
      { key: "legacy", label: "No version", evidenceKind: "organizer_observation", observedAt: "2026-11-22" },
    ] })).toEqual({ accessibilityObservedMeasures: [
      { key: "pause-plan", definitionHash: hash, label: "Pause", evidenceKind: "organizer_observation", observedAt: new Date().toISOString().slice(0, 10) },
    ] });
  });
});
