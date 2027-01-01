import { describe, expect, it } from "vitest";
import type { CreateActionPayload } from "./types";
import {
  getActionMeasurementValidationIssues,
  getVolunteerActionValidationIssues,
} from "./submission-validation";

function measurementPayload(
  overrides: Partial<CreateActionPayload>,
): CreateActionPayload {
  return {
    wasteKg: 10,
    wasteBreakdown: { characterizationKg: { plastic: 1 } },
    ...overrides,
  } as CreateActionPayload;
}

describe("getActionMeasurementValidationIssues", () => {
  it("maps every invalid mass field and deduplicates repeated cigarette-count aliases", () => {
    const issues = getActionMeasurementValidationIssues(measurementPayload({
      wasteKg: -0.1,
      wasteBreakdown: {
        recyclablesKg: -0.1,
        glassKg: -0.1,
        householdWasteKg: -0.1,
        otherWasteKg: -0.1,
        characterizationKg: { plastic: -0.1 },
      },
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: -1,
        cigaretteButtsMassKg: -0.1,
        cigaretteButtsVolumeLiters: -0.1,
      },
      cigaretteButts: -1,
      cigaretteButtsCount: -1,
      cigaretteButtsKg: -0.1,
      cigaretteButtsMassKg: -0.1,
      cigaretteButtsVolumeLiters: -0.1,
      wasteMeasurementMethod: "invalid" as CreateActionPayload["wasteMeasurementMethod"],
    } as Partial<CreateActionPayload>));

    expect(issues.map(({ field }) => field).sort()).toEqual([
      "wasteKg",
      "wasteRecyclablesKg",
      "wasteGlassKg",
      "wasteHouseholdKg",
      "wasteOtherKg",
      "wasteCharacterizationKg",
      "cigaretteButtsCount",
      "wasteMegotsKg",
      "cigaretteButtsVolumeLiters",
    ].sort());
    expect(issues.filter(({ field }) => field === "cigaretteButtsCount")).toHaveLength(1);
  });

  it("maps characterization category failures and total-mass coherence to their accessible message", () => {
    const invalidCategory = getActionMeasurementValidationIssues(measurementPayload({
      wasteBreakdown: { characterizationKg: { unknown_slug: 1 } as Record<string, number> },
    }));
    const incoherentTotal = getActionMeasurementValidationIssues(measurementPayload({
      wasteKg: 1,
      wasteBreakdown: { characterizationKg: { plastic: 1.2 } },
    }));

    expect(invalidCategory).toContainEqual(expect.objectContaining({
      field: "wasteCharacterizationKg",
      message: "La catégorie de caractérisation sélectionnée n’est pas autorisée.",
    }));
    expect(incoherentTotal).toContainEqual(expect.objectContaining({
      field: "wasteCharacterizationKg",
      message: "La somme des masses caractérisées ne peut pas dépasser la masse totale collectée.",
    }));
  });

  it.each([-0.1, 0.05, 100_000.1])("maps invalid characterization mass %s to the accessible field", (value) => {
    expect(getActionMeasurementValidationIssues(measurementPayload({
      wasteBreakdown: { characterizationKg: { plastic: value } },
    }))).toContainEqual({
      field: "wasteCharacterizationKg",
      message: "Chaque masse caractérisée doit être comprise entre 0 et 100 000 kg et respecter une résolution de 0,1 kg.",
    });
  });

  it("maps an unknown characterization slug without hiding the server contract error", () => {
    expect(getActionMeasurementValidationIssues(measurementPayload({
      wasteBreakdown: { characterizationKg: { unknown_slug: 1 } as Record<string, number> },
    }))).toContainEqual({
      field: "wasteCharacterizationKg",
      message: "La catégorie de caractérisation sélectionnée n’est pas autorisée.",
    });
  });

  it("reports characterization that exceeds wasteKg using the canonical interval comparison", () => {
    expect(getActionMeasurementValidationIssues(measurementPayload({
      wasteKg: 1,
      wasteBreakdown: { characterizationKg: { plastic: 1.2 } },
    }))).toContainEqual({
      field: "wasteCharacterizationKg",
      message: "La somme des masses caractérisées ne peut pas dépasser la masse totale collectée.",
    });
  });
});

describe("getVolunteerActionValidationIssues", () => {
  it.each([undefined, null, 0, -1, 1.5, 501, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects a missing or invalid action participant total (%s)",
    (volunteersCount) => {
      expect(getVolunteerActionValidationIssues({
        recordType: "action",
        submissionMode: "quick",
        wasteKg: null,
        cigaretteButts: null,
        volunteersCount,
      })).toEqual([
        expect.objectContaining({ field: "volunteerParticipation" }),
      ]);
    },
  );

  it("rejects an explicitly declared zero participant total for a realized action", () => {
    const issues = getVolunteerActionValidationIssues({
      recordType: "action",
      submissionMode: "complete",
      wasteKg: 2,
      cigaretteButts: 0,
      volunteersCount: 0,
      volunteerParticipation: {
        childrenCount: 0,
        adultCount: 0,
        retiredCount: 0,
      },
    });

    expect(issues[0]).toMatchObject({
      field: "volunteerParticipation",
      message: "Renseignez un nombre total de participants entier compris entre 1 et 500.",
    });
  });

  it("accepts an explicitly observed zero", () => {
    const issues = getVolunteerActionValidationIssues({
      recordType: "action",
      wasteKg: 0,
      cigaretteButts: 0,
      volunteersCount: 1,
      volunteerParticipation: {
        childrenCount: 0,
        adultCount: 1,
        retiredCount: 0,
      },
    });

    expect(issues).toEqual([]);
  });

  it("accepts an unknown final composition", () => {
    const issues = getVolunteerActionValidationIssues({
      recordType: "action",
      submissionMode: "complete",
      wasteKg: 1,
      cigaretteButts: 0,
      volunteersCount: 8,
      volunteerParticipation: {
        childrenCount: null,
        adultCount: null,
        retiredCount: null,
      },
    });

    expect(issues).toEqual([]);
  });

  it("accepts one known final category without deriving adults", () => {
    const issues = getVolunteerActionValidationIssues({
      recordType: "action",
      submissionMode: "complete",
      wasteKg: 1,
      cigaretteButts: 0,
      volunteersCount: 15,
      volunteerParticipation: {
        childrenCount: 1,
        adultCount: null,
        retiredCount: null,
      },
    });
    expect(issues).toEqual([]);
  });

  it("rejects a composition whose children and retirees exceed the explicit total", () => {
    const issues = getVolunteerActionValidationIssues({
      recordType: "action",
      submissionMode: "complete",
      wasteKg: 1,
      cigaretteButts: 0,
      volunteersCount: 8,
      volunteerParticipation: {
        childrenCount: 9,
        adultCount: 0,
        retiredCount: 1,
      },
    });

    expect(issues).toEqual([
      {
        field: "volunteerParticipation",
        message: "Le nombre d’enfants et de retraités ne peut pas dépasser le total des participants.",
      },
    ]);
  });

  it("requires the adult count to match the central derivation when a forged value is provided", () => {
    const issues = getVolunteerActionValidationIssues({
      recordType: "action",
      submissionMode: "complete",
      wasteKg: 1,
      cigaretteButts: 0,
      volunteersCount: 12,
      volunteerParticipation: {
        childrenCount: 1,
        adultCount: 1,
        retiredCount: 0,
      },
    });

    expect(issues).toContainEqual({
      field: "volunteerParticipation",
      message: "Le nombre d’adultes est calculé automatiquement à partir du total, des enfants et des retraités.",
    });
  });

  it("accepts a canonical raw cigarette-butt measurement without a legacy alias", () => {
    const issues = getVolunteerActionValidationIssues({
      recordType: "action",
      submissionMode: "complete",
      wasteKg: null,
      cigaretteButts: null,
      cigaretteButtsMeasurements: {
        cigaretteButtsCount: 0,
        cigaretteButtsMassKg: null,
        cigaretteButtsVolumeLiters: null,
        cigaretteButtsCondition: "propre",
      },
      volunteersCount: 1,
      volunteerParticipation: {
        childrenCount: 0,
        adultCount: 1,
        retiredCount: 0,
      },
    });

    expect(issues).toEqual([]);
  });

  it("does not treat an explicitly empty lot collection as a measurement", () => {
    const issues = getVolunteerActionValidationIssues({
      recordType: "action",
      submissionMode: "complete",
      wasteKg: null,
      cigaretteButts: null,
      cigaretteButtsMeasurements: { cigaretteButtsLots: [] },
      volunteersCount: 1,
      volunteerParticipation: {
        childrenCount: 0,
        adultCount: 1,
        retiredCount: 0,
      },
    });

    expect(issues).toContainEqual({
      field: "wasteKg",
      message: "Renseignez au moins une mesure de déchets ou de mégots ; 0 reste une mesure valide.",
    });
  });

  it("rejects an action when both measurements are unknown", () => {
    const issues = getVolunteerActionValidationIssues({
      recordType: "action",
      wasteKg: null,
      cigaretteButts: null,
      volunteersCount: 1,
      volunteerParticipation: {
        childrenCount: 0,
        adultCount: 1,
        retiredCount: 0,
      },
    });

    expect(issues).toEqual([
      {
        field: "wasteKg",
        message: "Renseignez au moins une mesure de déchets ou de mégots ; 0 reste une mesure valide.",
      },
    ]);
  });

  it("ignores non-action submissions", () => {
    const issues = getVolunteerActionValidationIssues({
      recordType: "clean_place",
      wasteKg: 0,
      cigaretteButts: 0,
      volunteersCount: 0,
    });

    expect(issues).toEqual([]);
  });

  it("requires a participant total on quick pre-action submissions", () => {
    const issues = getVolunteerActionValidationIssues({
      recordType: "action",
      submissionMode: "quick",
      wasteKg: 0,
      cigaretteButts: 0,
      volunteersCount: 0,
    });

    expect(issues).toEqual([
      expect.objectContaining({ field: "volunteerParticipation" }),
    ]);
  });

  it("accepts a quick pre-action when its explicit participant total is valid", () => {
    expect(getVolunteerActionValidationIssues({
      recordType: "action",
      submissionMode: "quick",
      wasteKg: null,
      cigaretteButts: null,
      volunteersCount: 1,
    })).toEqual([]);
  });

  it("accepts megots coming from the waste breakdown", () => {
    const issues = getVolunteerActionValidationIssues({
      recordType: "action",
      submissionMode: "complete",
      wasteKg: 0,
      cigaretteButts: 0,
      volunteersCount: 1,
      volunteerParticipation: {
        childrenCount: 0,
        adultCount: 1,
        retiredCount: 0,
      },
      wasteBreakdown: {
        megotsKg: 1.2,
      },
    });

    expect(issues).toEqual([]);
  });
});
