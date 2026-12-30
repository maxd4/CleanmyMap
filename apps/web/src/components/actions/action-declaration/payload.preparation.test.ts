import { describe, expect, it } from "vitest";
import { applyPreparationDataToForm, buildCreateActionPayload, buildPreparationDataFromForm, createInitialFormState } from "./payload";
import { buildBaseForm } from "./payload.test-fixtures";
import { resolveActionExpectedParticipants } from "@/lib/actions/preparation-contract";

describe("action declaration payload données de préparation", () => {
  it("persists only an explicitly selected action country and restores it when editing", () => {
    const form = createInitialFormState("Alice", "action");
    expect(buildPreparationDataFromForm(form)).not.toHaveProperty("actionCountryCode");

    form.actionCountryCode = "BE";
    const saved = buildPreparationDataFromForm(form);
    expect(saved.actionCountryCode).toBe("BE");
    expect(applyPreparationDataToForm(createInitialFormState("Alice", "action"), saved).actionCountryCode).toBe("BE");
  });

  it("persists an explicit plogging selection and keeps old actions unselected", () => {
    const form = { ...createInitialFormState("Alice", "action"), plogging: true };
    const saved = buildPreparationDataFromForm(form);
    expect(saved.plogging).toBe(true);
    expect(applyPreparationDataToForm(createInitialFormState("Alice", "action"), saved).plogging).toBe(true);
    expect(buildPreparationDataFromForm(createInitialFormState("Alice", "action")).plogging).toBe(false);
    expect(applyPreparationDataToForm(createInitialFormState("Alice", "action"), {}).plogging).toBe(false);
  });
  it("keeps per-path identity drafts in the resumable form only, not in server payloads", () => {
    const form = createInitialFormState("Alice", "action");
    form.organizerTypeDrafts = {
      association: { organizerId: "association-1", organizerName: "Association locale", associationName: "Association locale" },
    };
    const payload = buildCreateActionPayload({
      form,
      declarationMode: "quick",
      effectiveManualDrawingEnabled: false,
      drawingIsValid: false,
      manualDrawing: null,
      isEntrepriseMode: false,
      linkedEventId: undefined,
    });

    expect(payload).not.toHaveProperty("organizerTypeDrafts");
    expect(payload.preparationData).not.toHaveProperty("organizerTypeDrafts");
  });

  it("omits unselected descriptive choices while preserving explicit choices", () => {
    const blankForm = createInitialFormState("Alice");
    const blankPreparation = buildPreparationDataFromForm(blankForm);
    const blankPayload = buildCreateActionPayload({
      form: blankForm,
      declarationMode: "complete",
      effectiveManualDrawingEnabled: false,
      drawingIsValid: false,
      manualDrawing: null,
      isEntrepriseMode: false,
      linkedEventId: undefined,
    });

    expect(blankPreparation).not.toHaveProperty("plannedObjective");
    expect(blankPreparation).not.toHaveProperty("estimatedDifficulty");
    expect(blankPreparation).not.toHaveProperty("creatorRole");
    expect(blankPreparation).not.toHaveProperty("placeType");
    expect(blankPreparation).not.toHaveProperty("equipmentInventory");
    expect(blankPreparation).not.toHaveProperty("refreshmentsProvided");
    expect(blankPreparation.durationMinutesDeclared).toBe(false);
    expect(blankPayload).not.toHaveProperty("placeType");
    expect(blankPayload.preparationData).not.toHaveProperty("plannedObjective");
    expect(blankPayload.preparationData).not.toHaveProperty("estimatedDifficulty");
    expect(blankPayload.preparationData).not.toHaveProperty("creatorRole");
    expect(blankPayload.preparationData).not.toHaveProperty("placeType");

    const explicitForm = {
      ...blankForm,
      plannedObjective: "nettoyage" as const,
      estimatedDifficulty: "soutenue" as const,
      placeType: "parc",
    };
    const explicitPreparation = buildPreparationDataFromForm(explicitForm);

    expect(explicitPreparation).toMatchObject({
      plannedObjective: "nettoyage",
      estimatedDifficulty: "soutenue",
      placeType: "parc",
      durationMinutesDeclared: false,
    });

    explicitForm.durationMinutes = "45";
    expect(buildPreparationDataFromForm(explicitForm).durationMinutesDeclared).toBe(true);
  });

  it("keeps an absent duration distinct from an explicitly declared zero", () => {
    const form = createInitialFormState("Alice", "action");
    const absentPayload = buildCreateActionPayload({
      form,
      declarationMode: "complete",
      effectiveManualDrawingEnabled: false,
      drawingIsValid: false,
      manualDrawing: null,
      isEntrepriseMode: false,
      linkedEventId: undefined,
    });

    expect(absentPayload.durationMinutes).toBe(0);
    expect(absentPayload.preparationData?.durationMinutesDeclared).toBe(false);
    expect(absentPayload.preparationData?.routeTargetDistanceKm).toBe(1);

    form.durationMinutes = "0";
    const explicitZeroPayload = buildCreateActionPayload({
      form,
      declarationMode: "complete",
      effectiveManualDrawingEnabled: false,
      drawingIsValid: false,
      manualDrawing: null,
      isEntrepriseMode: false,
      linkedEventId: undefined,
    });

    expect(explicitZeroPayload.durationMinutes).toBe(0);
    expect(explicitZeroPayload.preparationData?.durationMinutesDeclared).toBe(true);
    expect(explicitZeroPayload.preparationData?.routeTargetDistanceKm).toBe(0);
  });

  it("stores canonical waste expectations without persisting derived guidance", () => {
    const form = buildBaseForm();
    form.wasteCategories = ["broken_glass", "sharps"];
    form.safetyInstructions = "Consigne organisateur";
    form.recommendedMaterials = "Sacs renforcés";

    const payload = buildCreateActionPayload({
      form,
      declarationMode: "complete",
      effectiveManualDrawingEnabled: false,
      drawingIsValid: false,
      manualDrawing: null,
      isEntrepriseMode: false,
      linkedEventId: undefined,
    });

    expect(payload.preparationData?.expectedWasteCategories).toEqual(["broken_glass", "sharps"]);
    expect(payload.preparationData?.safetyInstructions).toBe("Consigne organisateur");
    expect(payload.preparationData?.recommendedMaterials).toBe("Sacs renforcés");
    expect(payload.preparationData?.safetyInstructions).not.toContain("dérivées du référentiel");
    expect(payload.preparationData?.recommendedMaterials).not.toContain("dérivé du référentiel");
  });

  it("persists structured preparation without mixing organizer text and derived guidance", () => {
    const form = buildBaseForm();
    form.accessibilityStatus = "conditions_reported";
    form.accessibility = "Accès par la rampe nord.";
    form.materialsProvided = "Sacs disponibles au départ.";
    form.suggestedMaterials = ["gloves", "grabbers"];
    form.preparationChecklist[0].checked = true;
    form.recommendedMaterials = "Eau et chaussures adaptées.";
    form.equipmentInventory = { glovesPairs: 0, garbageBags: 8, firstAidKitAvailable: true };
    form.refreshmentsProvided = { waterDuringAction: true, drinksAfterAction: false, snackAfterAction: true };

    const preparation = buildPreparationDataFromForm(form);

    expect(preparation.accessibilityStatus).toBe("conditions_reported");
    expect(preparation.materialsProvided).toBe("Sacs disponibles au départ.");
    expect(preparation.suggestedMaterials).toEqual(["gloves", "grabbers"]);
    expect(preparation.equipmentInventory).toEqual({ glovesPairs: 0, garbageBags: 8, firstAidKitAvailable: true });
    expect(preparation.refreshmentsProvided).toEqual({ waterDuringAction: true, drinksAfterAction: false, snackAfterAction: true });
    expect(preparation.preparationChecklist?.[0]).toMatchObject({
      key: "materials_checked",
      checked: true,
    });
    expect(preparation.safetyInstructions).toBeUndefined();
  });

  it("round-trips declared initiator, partners and participant origins", () => {
    const form = buildBaseForm();
    form.organizationalRelations = {
      initiator: { kind: "external_structure", organizerType: "school", name: "Université Exemple" },
      partners: [{ organizerType: "local_authority", name: "Ville Exemple", role: "logistics" }],
      participantOrigins: [{ category: "Étudiants volontaires" }],
      primaryExpectedParticipants: 7,
      independentExpectedParticipants: 2,
      expectedTeamCount: 3,
      coorganizers: [{ structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e", organizerType: "association", organizerId: "association-verified", name: "Collectif local", expectedParticipants: 4 }],
    };
    const preparation = buildPreparationDataFromForm(form);
    const hydrated = applyPreparationDataToForm(createInitialFormState("Alice", "action"), preparation);
    expect(hydrated.organizationalRelations).toEqual(form.organizationalRelations);
    expect(resolveActionExpectedParticipants({ legacyTotal: Number(hydrated.volunteersCount), relations: hydrated.organizationalRelations })).toEqual({ primary: 7, total: 13 });
  });

  it("round-trips explicit organizer reference provenance without inferring it for older drafts", () => {
    const form = buildBaseForm();
    form.organizerReferenceStatus = "declared_unreferenced";
    const preparation = buildPreparationDataFromForm(form);
    expect(preparation.organizerReferenceStatus).toBe("declared_unreferenced");
    expect(applyPreparationDataToForm(createInitialFormState("Alice", "action"), preparation).organizerReferenceStatus).toBe("declared_unreferenced");
    expect(applyPreparationDataToForm(createInitialFormState("Alice", "action"), {}).organizerReferenceStatus).toBeNull();
  });

  it("round-trips pending field-role intentions only for selected organizer accounts", () => {
    const form = buildBaseForm();
    form.organizerAccounts = "user-organizer, user-second";
    form.fieldRoleSelections = {
      "user-organizer": ["coorganizer", "group_lead"],
      "user-removed": ["glass_bag_lead"],
    };

    const preparation = buildPreparationDataFromForm(form);
    expect(preparation.fieldRoleIntentions).toEqual([
      { userId: "user-organizer", roleCodes: ["coorganizer", "group_lead"], status: "pending" },
    ]);

    const hydrated = applyPreparationDataToForm(createInitialFormState("Alice", "action"), preparation);
    expect(hydrated.fieldRoleSelections).toEqual({
      "user-organizer": ["coorganizer", "group_lead"],
    });
  });

  it("keeps the planned GPX, observed GPX and route text distinct", () => {
    const form = buildBaseForm();
    form.plannedRouteDescription = "Boucle prévue dans le parc";
    form.observedRouteDescription = "Détour réellement effectué";
    form.routeReferenceImageMediaId = "2a8c02c4-87a5-4e5c-92aa-00f2d3bb44aa";
    form.plannedRouteGpx = {
      source: "gpx_import", observedDistanceKm: 3, pointCount: 4, inferredTopology: "loop",
      intent: "planned", provenance: "planned", files: [],
    };
    form.gpxImport = {
      source: "gpx_import", observedDistanceKm: 4, pointCount: 5, inferredTopology: "loop",
      intent: "observed", provenance: "unknown", files: [],
    };

    const preparation = buildPreparationDataFromForm(form, {
      drawing: { kind: "polyline", coordinates: [[48.85, 2.35], [48.86, 2.36]] },
      source: "gpx_import",
      operationalRoute: null,
    });
    expect(preparation).toMatchObject({
      plannedRouteDescription: "Boucle prévue dans le parc",
      observedRouteDescription: "Détour réellement effectué",
      plannedRouteGpx: { observedDistanceKm: 3, intent: "planned" },
      gpxImport: { observedDistanceKm: 4, intent: "observed" },
      routeObservedDistanceKm: 4,
      routeReferenceImageMediaId: "2a8c02c4-87a5-4e5c-92aa-00f2d3bb44aa",
    });
    const restored = applyPreparationDataToForm(createInitialFormState("Alice", "action"), preparation);
    expect(restored.plannedRouteGpx?.observedDistanceKm).toBe(3);
    expect(restored.gpxImport?.observedDistanceKm).toBe(4);
    expect(restored.plannedRouteDescription).toBe("Boucle prévue dans le parc");
  });
});
