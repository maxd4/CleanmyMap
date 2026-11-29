import { describe, expect, it } from "vitest";
import { createInitialFormState } from "../payload";
import type { ActionMaterialSuggestion } from "@/lib/actions/preparation-contract";
import {
  actionWorkflowStateLabel,
  buildPublicationSummary,
  isResumablePreAction,
  sanitizePreActionForm,
} from "./model";

describe("pre-action resume contract", () => {
  it.each([
    ["pending", true],
    ["approved", true],
    ["rejected", false],
    ["cancelled", false],
  ] as const)("%s pre-action is %s resumable", (status, expected) => {
    expect(
      isResumablePreAction({ actionPhase: "pre_action", status }),
    ).toBe(expected);
  });

  it("requires the pre-action phase even for pending and approved actions", () => {
    expect(
      isResumablePreAction({ actionPhase: "post_action_draft", status: "pending" }),
    ).toBe(false);
    expect(
      isResumablePreAction({ actionPhase: "post_action_complete", status: "approved" }),
    ).toBe(false);
  });
});

describe("sanitizePreActionForm", () => {
  it("starts descriptive choices empty instead of selecting a métier by default", () => {
    const form = createInitialFormState("Maxence", "action");

    expect(form.plannedObjective).toBe("");
    expect(form.estimatedDifficulty).toBe("");
    expect(form.placeType).toBe("");
  });

  it("removes final harvest fields while keeping expected waste categories", () => {
    const form = createInitialFormState("Maxence", "action");

    const sanitized = sanitizePreActionForm({
      ...form,
      wasteKg: "12",
      cigaretteButts: "42",
      cigaretteButtsCount: "42",
      cigaretteButtsCondition: "humide",
      wasteMegotsKg: "3",
      wasteMegotsCondition: "mouille",
      wastePlastiqueKg: "4",
      wasteVerreKg: "5",
      wasteMetalKg: "6",
      wasteMixteKg: "7",
      triQuality: "elevee",
      notes: "bilan final",
      wasteCategories: ["plastic"],
    });

    expect(sanitized.wasteKg).toBe("");
    expect(sanitized.cigaretteButts).toBe("");
    expect(sanitized.cigaretteButtsCount).toBe("");
    expect(sanitized.cigaretteButtsCondition).toBe("");
    expect(sanitized.wasteMegotsKg).toBe("");
    expect(sanitized.wasteMegotsCondition).toBe("propre");
    expect(sanitized.wastePlastiqueKg).toBe("");
    expect(sanitized.wasteVerreKg).toBe("");
    expect(sanitized.wasteMetalKg).toBe("");
    expect(sanitized.wasteMixteKg).toBe("");
    expect(sanitized.triQuality).toBe("moyenne");
    expect(sanitized.notes).toBe("");
    expect(sanitized.wasteCategories).toEqual(["plastic"]);
  });

  it("normalizes enterprise association values and participant accounts", () => {
    const form = createInitialFormState("Maxence", "action");

    const sanitized = sanitizePreActionForm({
      ...form,
      associationName: "Entreprise - Veolia",
      participantAccounts: [" @alice ", "alice", "@bob"],
      organizerAccounts: " user-organizer, @user-organizer, user-other ",
      volunteersCount: "",
    });

    expect(sanitized.associationName).toBe("Entreprise");
    expect(sanitized.organizerName).toBe("Entreprise - Veolia");
    expect(sanitized.participantAccounts).toEqual(["alice", "bob"]);
    expect(sanitized.organizerAccounts).toBe("user-organizer, user-other");
    expect(sanitized.volunteersCount).toBe("");
  });

  it("preserves the invitation-only access choice and a spontaneous organizer label", () => {
    const form = createInitialFormState("Maxence", "action");
    const sanitized = sanitizePreActionForm({
      ...form,
      accessMode: "invite_link",
      associationName: "Action spontanée",
      organizerType: "spontaneous",
      organizerName: "Collectif local",
    });
    expect(sanitized.accessMode).toBe("invite_link");
    expect(sanitized.associationName).toBe("Action spontanée");
    expect(sanitized.organizerName).toBe("Collectif local");
  });

  it("preserves the declared action time and event window in the pre-form", () => {
    const form = createInitialFormState("Maxence", "action");
    const sanitized = sanitizePreActionForm({
      ...form,
      durationMinutes: "75",
      eventStartTime: " 09:00 ",
      eventEndTime: "10:45",
    });

    expect(sanitized.durationMinutes).toBe("75");
    expect(sanitized.eventStartTime).toBe("09:00");
    expect(sanitized.eventEndTime).toBe("10:45");
  });
});

describe("buildPublicationSummary", () => {
  it("preserves optional planning context in the canonical pre-action payload summary", () => {
    const form = createInitialFormState("Maxence", "action");
    const summary = buildPublicationSummary({
      ...form,
      plannedObjective: "nettoyage" as const,
      placeType: "parc",
      estimatedDifficulty: "facile" as const,
    });
    expect(summary.find((item) => item.label === "Itinéraire")?.value).toContain("Boucle");
  });

  it("keeps the structured checklist and renders canonical material labels", () => {
    const form = {
      ...createInitialFormState("Maxence", "action"),
      actionTitle: "Nettoyage test",
      actionDate: "2026-09-20",
      departureLocationLabel: "Place de la mairie",
      suggestedMaterials: ["gloves", "grabbers"] as ActionMaterialSuggestion[],
      preparationChecklist: [
        { key: "materials_checked", label: "Matériel vérifié", checked: true },
        { key: "briefing", label: "Briefing", checked: false },
      ],
    };
    const formSummary = buildPublicationSummary(form);
    const persistedSummary = buildPublicationSummary({
      id: "action-42",
      actionDate: "2026-09-20",
      eventStartTime: null,
      eventEndTime: null,
      locationLabel: "Place de la mairie",
      departureLocationLabel: "Place de la mairie",
      arrivalLocationLabel: "Place de la mairie",
      volunteersCount: 0,
      preparationData: {
        actionTitle: "Nettoyage test",
        actionDate: "2026-09-20",
        pointDeRendezVous: "Place de la mairie",
        suggestedMaterials: ["gloves", "grabbers"],
        preparationChecklist: [
          { key: "materials_checked", label: "Matériel vérifié", checked: true },
          { key: "briefing", label: "Briefing", checked: false },
        ],
      },
    } as never);

    expect(formSummary.find((item) => item.label === "Préparation")?.value)
      .toContain("Suggestions rapides : Gants, Pinces");
    expect(formSummary.find((item) => item.label === "Préparation")?.value)
      .toContain("Checklist : 1/2 vérifiée(s)");
    expect(persistedSummary.find((item) => item.label === "Préparation"))
      .toEqual(formSummary.find((item) => item.label === "Préparation"));
  });

  it("derives the read-only action state from canonical persisted fields", () => {
    expect(actionWorkflowStateLabel({
      status: "approved",
      actionPhase: "post_action_complete",
      publishedAt: "2026-09-15T10:00:00.000Z",
    } as never)).toBe("Action finalisée et validée");
    expect(actionWorkflowStateLabel({
      status: "pending",
      actionPhase: "pre_action",
      publishedAt: null,
    } as never)).toBe("Brouillon de pré-action");
  });

  it.each([
    [{ status: "cancelled", actionPhase: "pre_action" }, "Action annulée"],
    [{ status: "rejected", actionPhase: "pre_action" }, "Pré-action rejetée"],
    [{ status: "pending", actionPhase: "post_action_complete" }, "Action finalisée, validation en attente"],
    [{ status: "approved", actionPhase: "post_action_draft" }, "Formulaire complet en brouillon"],
    [{ status: "pending", actionPhase: "pre_action", publishedAt: "2026-11-01T09:00:00.000Z" }, "Pré-action publiée"],
    [{ status: "pending", actionPhase: "pre_action", publishedAt: null }, "Brouillon de pré-action"],
  ] as const)("renders the persisted workflow state %j", (source, expected) => {
    expect(actionWorkflowStateLabel(source as never)).toBe(expected);
  });

  it("maps the canonical published action to the final recap", () => {
    const summary = buildPublicationSummary({
      id: "action-42",
      actionDate: "2026-09-20",
      eventStartTime: "09:00",
      eventEndTime: "11:00",
      locationLabel: "Paris 15e",
      departureLocationLabel: "Place de la mairie",
      arrivalLocationLabel: "Quai de Seine",
      volunteersCount: 8,
      preparationData: {
        volunteersExpected: 8,
        safetyInstructions: "Rester en groupe.",
        logisticsNotes: "Vérifier l'autorisation du lieu.",
        operationalRoute: {
          routes: [{}, {}],
        },
        routeCalibrationContext: {
          plannerSnapshot: {
            weatherContext: {
              status: "available",
              summary: { temperatureC: 18 },
            },
          },
        },
      },
    } as never);

    expect(summary).toEqual(expect.arrayContaining([
      { label: "Itinéraire", value: "Place de la mairie → Quai de Seine · 2 groupe(s)" },
      { label: "Date / heure", value: "2026-09-20 · 09:00 · à 11:00" },
      { label: "Météo", value: "Non disponible dans les données canoniques de cette action" },
      { label: "Informations logistiques", value: "Vérifier l'autorisation du lieu." },
      { label: "Bénévoles recherchés", value: "8" },
      { label: "Consignes principales", value: "Rester en groupe." },
    ]));
  });

  it("states when weather and Paris formalities are not part of the canonical data", () => {
    const form = createInitialFormState("Maxence", "action");
    const summary = buildPublicationSummary({
      ...form,
      actionTitle: "Nettoyage test",
      departureLocationLabel: "Paris 5e",
      actionDate: "2026-09-20",
    });

    expect(summary.find((item) => item.label === "Météo")?.value).toContain("Non disponible");
    expect(summary.find((item) => item.label === "Informations logistiques")?.value).toContain("à vérifier");
  });
});
