import { describe, expect, it } from "vitest";
import { OTHER_VOLUNTEER_ASSOCIATION_VALUE, createInitialFormState } from "../payload";
import {
  getActionDeclarationSubmissionIssues,
  getStepOneValidationIssues,
  normalizeActionDeclarationFormBeforeSubmit,
} from "./action-declaration-submission.model";
import { buildCreateActionPayload } from "../payload";
import { ACTION_MEASUREMENT_MAX_KG } from "@/lib/waste/measurement";
import { MAX_CIGARETTE_BUTTS_COUNT } from "@/lib/waste/cigarette-butts";

function buildValidCompleteDeclaration() {
  return {
    ...createInitialFormState("Alex", "action"),
    collectionDeclaration: null, // Historical scalar measurement contract.
    organizerType: "association" as const,
    associationName: "Association locale",
    actionDate: "2026-10-09",
    locationLabel: "Quai nord",
    departureLocationLabel: "Quai nord",
    volunteersCount: "1",
    childrenCount: "0",
    adultCount: "1",
    retiredCount: "0",
    wasteKg: "1",
    durationMinutes: "60",
  };
}

function getCompleteDeclarationIssues(form: ReturnType<typeof buildValidCompleteDeclaration>) {
  return getActionDeclarationSubmissionIssues({
    form,
    payload: buildCreateActionPayload({
      form,
      declarationMode: "complete",
      effectiveManualDrawingEnabled: false,
      drawingIsValid: false,
      manualDrawing: null,
      isEntrepriseMode: false,
      linkedEventId: undefined,
    }),
    isAuthenticated: true,
    declarationMode: "complete",
    hasValidDrawing: true,
    hasServerRouteInput: false,
    isCleanPlaceMode: false,
    manualDrawingSource: null,
  });
}

describe("action declaration submission model", () => {
  it("keeps the canonical normalized route and spontaneous-action rules", () => {
    const form = {
      ...createInitialFormState("Alex", "action"),
      associationName: OTHER_VOLUNTEER_ASSOCIATION_VALUE,
      organizerAccounts: "@collectif",
      locationLabel: "",
      departureLocationLabel: "Quai nord",
      arrivalLocationLabel: "Arrivée ignorée pour une boucle",
      routeTopology: "loop" as const,
    };

    const result = normalizeActionDeclarationFormBeforeSubmit(form);

    expect(result.associationName).toBe("Action spontanée");
    expect(result.organizerAccounts).toBe("@collectif");
    expect(result.locationLabel).toBe("Quai nord");
    expect(result.arrivalLocationLabel).toBe("");
    expect(result.routeStyle).toBe("souple");
  });

  it("requires a chosen state for scalar conversions and ignores an untouched blank lot", () => {
    const scalar = buildValidCompleteDeclaration();
    scalar.cigaretteButtsCount = "600";
    const scalarIssues = getCompleteDeclarationIssues(scalar);
    expect(scalarIssues).toContainEqual(expect.objectContaining({
      field: "wasteMegotsCondition",
      message: "Choisissez l’état des mégots pour calculer leurs équivalents.",
    }));

    const lot = buildValidCompleteDeclaration();
    lot.cigaretteButtsLots = [{ id: "draft", source: "count", value: "", condition: "" }];
    expect(getCompleteDeclarationIssues(lot).some((issue) => issue.field === "cigaretteButtsLots")).toBe(false);
    lot.cigaretteButtsLots[0]!.value = "600";
    expect(getCompleteDeclarationIssues(lot).some((issue) => issue.field === "cigaretteButtsLots")).toBe(true);
  });

  it("accepts explicit zero but still requires a state for positive cigarette-butt conversions", () => {
    const zeroScalars = buildValidCompleteDeclaration();
    zeroScalars.cigaretteButtsCount = "0";
    zeroScalars.wasteMegotsKg = "0";
    zeroScalars.cigaretteButtsVolumeLiters = "0";
    expect(getCompleteDeclarationIssues(zeroScalars)).toEqual([]);

    const zeroLot = buildValidCompleteDeclaration();
    zeroLot.cigaretteButtsLots = [{ id: "zero", source: "count", value: "0", condition: "" }];
    expect(getCompleteDeclarationIssues(zeroLot)).toEqual([]);

    const positiveLot = buildValidCompleteDeclaration();
    positiveLot.cigaretteButtsLots = [{ id: "positive", source: "count", value: "600", condition: "" }];
    expect(getCompleteDeclarationIssues(positiveLot)).toContainEqual(
      expect.objectContaining({ field: "cigaretteButtsLots" }),
    );
    positiveLot.cigaretteButtsLots[0]!.condition = "propre";
    expect(getCompleteDeclarationIssues(positiveLot)).toEqual([]);
  });

  it("reports each missing step-one guard without changing the form", () => {
    const form = {
      ...createInitialFormState("Alex", "action"),
      organizerType: "" as const,
      associationName: "",
      actionDate: "",
      routeTopology: "point_to_point" as const,
      arrivalLocationLabel: "",
      eventStartTime: "10:00",
      eventEndTime: "09:00",
    };

    const issues = getStepOneValidationIssues(form);

    expect(issues.map((issue) => issue.field)).toEqual([
      "organizerType",
      "associationName",
      "actionDate",
      "arrivalLocationLabel",
      "eventStartTime",
    ]);
  });

  it("aggregates errors from identity, participants, measures, and geometry", () => {
    const form = createInitialFormState("Alex", "action");
    form.organizerType = "";
    form.associationName = "";
    form.actionDate = "";
    form.routeTopology = "point_to_point";
    form.arrivalLocationLabel = "";
    form.volunteersCount = "";
    form.wasteKg = "";

    const issues = getActionDeclarationSubmissionIssues({
      form,
      payload: buildCreateActionPayload({
        form,
        declarationMode: "complete",
        effectiveManualDrawingEnabled: false,
        drawingIsValid: false,
        manualDrawing: null,
        isEntrepriseMode: false,
        linkedEventId: undefined,
      }),
      isAuthenticated: true,
      declarationMode: "complete",
      hasValidDrawing: false,
      hasServerRouteInput: false,
      isCleanPlaceMode: false,
      manualDrawingSource: null,
    });

    expect(issues.map((issue) => issue.field)).toEqual(expect.arrayContaining([
      "organizerType",
      "associationName",
      "actionDate",
      "arrivalLocationLabel",
      "volunteerParticipation",
      "wasteKg",
      "manualDrawing",
    ]));
    expect(new Set(issues.map((issue) => `${issue.field}:${issue.message}`)).size).toBe(issues.length);
  });

  it("keeps authentication outside field validation", () => {
    const form = createInitialFormState("Alex", "action");
    expect(getActionDeclarationSubmissionIssues({
      form,
      payload: {} as never,
      isAuthenticated: false,
      declarationMode: "complete",
      hasValidDrawing: false,
      hasServerRouteInput: false,
      isCleanPlaceMode: false,
      manualDrawingSource: null,
    })).toEqual([]);
  });

  it("does not require a line for explicit location_only", () => {
    const form = buildValidCompleteDeclaration();
    form.geometryMethod = "location_only";
    form.latitude = "";
    form.longitude = "";
    const issues = getActionDeclarationSubmissionIssues({
      form,
      payload: buildCreateActionPayload({
        form,
        declarationMode: "complete",
        effectiveManualDrawingEnabled: false,
        drawingIsValid: false,
        manualDrawing: null,
        isEntrepriseMode: false,
        linkedEventId: undefined,
      }),
      isAuthenticated: true,
      declarationMode: "complete",
      hasValidDrawing: false,
      hasServerRouteInput: false,
      isCleanPlaceMode: false,
      manualDrawingSource: null,
    });

    expect(issues.some((issue) => issue.field === "manualDrawing")).toBe(false);
  });

  it.each([
    ["manual", "manualDrawing"],
    ["gpx_import", "gpxImport"],
    ["generator", "geometryMethod"],
  ] as const)("reports an unavailable explicit %s source", (geometryMethod, field) => {
    const form = buildValidCompleteDeclaration();
    form.geometryMethod = geometryMethod;
    const payload = buildCreateActionPayload({
      form,
      declarationMode: "complete",
      effectiveManualDrawingEnabled: false,
      drawingIsValid: false,
      manualDrawing: null,
      isEntrepriseMode: false,
      linkedEventId: undefined,
    });

    const issues = getActionDeclarationSubmissionIssues({
      form,
      payload,
      isAuthenticated: true,
      declarationMode: "complete",
      hasValidDrawing: false,
      hasServerRouteInput: true,
      isCleanPlaceMode: false,
      gpxImport: null,
      manualDrawingSource: null,
    });

    expect(issues).toEqual(expect.arrayContaining([expect.objectContaining({ field })]));
  });

  it("requires the participant total and permits an unknown age composition", () => {
    const form = createInitialFormState("Alex", "action");
    form.organizerType = "spontaneous";
    form.organizerAccounts = "user-organizer";
    form.associationName = "Action spontanée";
    form.actionDate = "2026-10-09";
    form.locationLabel = "Quai nord";
    form.wasteKg = "0";
    form.wasteRecyclablesKg = "0";
    form.wasteGlassKg = "0";
    form.wasteHouseholdKg = "0";

    const payload = buildCreateActionPayload({
      form,
      declarationMode: "complete",
      effectiveManualDrawingEnabled: false,
      drawingIsValid: false,
      manualDrawing: null,
      isEntrepriseMode: false,
      linkedEventId: undefined,
    });

    const issues = getActionDeclarationSubmissionIssues({
      form,
      payload,
      isAuthenticated: true,
      declarationMode: "complete",
      hasValidDrawing: true,
      hasServerRouteInput: false,
      isCleanPlaceMode: false,
      manualDrawingSource: null,
    });

    expect(issues).toEqual([
      {
        field: "volunteerParticipation",
        message: "Renseignez un nombre total de participants entier compris entre 1 et 500.",
      },
    ]);

    form.volunteersCount = "12";
    form.adultCount = "";
    form.childrenCount = "";
    form.retiredCount = "";
    expect(getActionDeclarationSubmissionIssues({
      form,
      payload: buildCreateActionPayload({
        form,
        declarationMode: "complete",
        effectiveManualDrawingEnabled: false,
        drawingIsValid: false,
        manualDrawing: null,
        isEntrepriseMode: false,
        linkedEventId: undefined,
      }),
      isAuthenticated: true,
      declarationMode: "complete",
      hasValidDrawing: true,
      hasServerRouteInput: false,
      isCleanPlaceMode: false,
      manualDrawingSource: null,
    })).toEqual([]);

    form.childrenCount = "";
    expect(getActionDeclarationSubmissionIssues({
      form,
      payload: buildCreateActionPayload({
        form,
        declarationMode: "complete",
        effectiveManualDrawingEnabled: false,
        drawingIsValid: false,
        manualDrawing: null,
        isEntrepriseMode: false,
        linkedEventId: undefined,
      }),
      isAuthenticated: true,
      declarationMode: "complete",
      hasValidDrawing: true,
      hasServerRouteInput: false,
      isCleanPlaceMode: false,
      manualDrawingSource: null,
    })).toEqual([]);
  });

  it.each([
    ["below zero", "-1"],
    ["above the maximum", String(ACTION_MEASUREMENT_MAX_KG + 1)],
  ])("rejects waste mass %s before confirmation", (_label, value) => {
    const form = buildValidCompleteDeclaration();
    form.wasteKg = value;

    expect(getCompleteDeclarationIssues(form)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "wasteKg" }),
    ]));
  });

  it("accepts zero as an explicitly measured waste mass", () => {
    const form = buildValidCompleteDeclaration();
    form.wasteKg = "0";

    expect(getCompleteDeclarationIssues(form)).toEqual([]);
  });

  it.each([
    ["negative", "-1"],
    ["fractional", "1.5"],
    ["above the maximum", String(MAX_CIGARETTE_BUTTS_COUNT + 1)],
  ])("rejects %s cigarette-butt count", (_label, value) => {
    const form = buildValidCompleteDeclaration();
    form.wasteKg = "";
    form.cigaretteButtsCount = value;

    expect(getCompleteDeclarationIssues(form)).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: "cigaretteButtsCount" }),
    ]));
  });

  it("rejects out-of-range cigarette-butt mass, volume and detailed breakdown", () => {
    const form = buildValidCompleteDeclaration();
    form.wasteKg = "";
    form.wasteMegotsKg = "-1";
    form.cigaretteButtsVolumeLiters = String(ACTION_MEASUREMENT_MAX_KG + 1);
    form.wasteRecyclablesKg = "-1";
    form.wasteGlassKg = String(ACTION_MEASUREMENT_MAX_KG + 1);

    const fields = getCompleteDeclarationIssues(form).map((issue) => issue.field);
    expect(fields).toEqual(expect.arrayContaining([
      "wasteMegotsKg",
      "cigaretteButtsVolumeLiters",
      "wasteRecyclablesKg",
      "wasteGlassKg",
    ]));
  });

  it("rejects individually valid lots whose derived total exceeds the canonical limit", () => {
    const form = buildValidCompleteDeclaration();
    form.cigaretteButtsLots = [
      { id: "first", source: "count", value: "5000000", condition: "propre" },
      { id: "second", source: "count", value: "5000000", condition: "propre" },
    ];

    expect(getCompleteDeclarationIssues(form)).toContainEqual({
      field: "cigaretteButtsLots",
      message: "Le total calculé des mégots doit rester inférieur ou égal à 5 000 000.",
    });
  });

  it("keeps optional measurements absent and accepts valid detailed measurements", () => {
    const absent = buildValidCompleteDeclaration();
    absent.wasteKg = "0";
    expect(getCompleteDeclarationIssues(absent)).toEqual([]);

    const measured = buildValidCompleteDeclaration();
    measured.wasteKg = "12.5";
    measured.wasteMegotsKg = "0.25";
    measured.cigaretteButtsCount = "2500";
    measured.cigaretteButtsVolumeLiters = "1.5";
    measured.wasteMegotsCondition = "humide";
    measured.wasteRecyclablesKg = "4.0";
    measured.wasteGlassKg = "2.0";
    measured.wasteHouseholdKg = "3.0";
    measured.wasteOtherKg = "3.5";

    expect(getCompleteDeclarationIssues(measured)).toEqual([]);
  });

  it("does not silently treat a non-numeric measurement as absent", () => {
    const form = buildValidCompleteDeclaration();
    form.wasteKg = "not-a-number";

    expect(getCompleteDeclarationIssues(form)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        field: "wasteKg",
        message: "Saisissez une mesure numérique valide ou laissez ce champ vide.",
      }),
    ]));
  });

  it.each([
    "-0.1",
    "0.05",
    "100000.1",
  ])("rejects an invalid characterization mass before submission: %s kg", (value) => {
    const form = buildValidCompleteDeclaration();
    form.wasteCharacterizationKg = { plastic: value };

    expect(getCompleteDeclarationIssues(form)).toContainEqual({
      field: "wasteCharacterizationKg",
      message: "Chaque masse caractérisée doit être comprise entre 0 et 100 000 kg et respecter une résolution de 0,1 kg.",
    });
  });

  it("rejects characterization that exceeds the declared waste total", () => {
    const form = buildValidCompleteDeclaration();
    form.wasteKg = "1";
    form.wasteCharacterizationKg = { plastic: "1.2" };

    expect(getCompleteDeclarationIssues(form)).toContainEqual({
      field: "wasteCharacterizationKg",
      message: "La somme des masses caractérisées ne peut pas dépasser la masse totale collectée.",
    });
  });
});
