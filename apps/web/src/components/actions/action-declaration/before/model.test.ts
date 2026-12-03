import { describe, expect, it } from "vitest";
import { createInitialFormState } from "../payload";
import { buildBeforeActionInitialForm } from "./before-action-form-conversions";
import {
  actionWorkflowStateLabel,
  buildPublicationSummary,
  isResumablePreAction,
  sanitizePreActionForm,
  sanitizePreActionFormForEditing,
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

  it("defaults a personal action draft to spontaneous with no primary organization id", () => {
    const form = buildBeforeActionInitialForm(["Maxence"], "Maxence", "action");
    expect(form.organizerType).toBe("spontaneous");
    expect(form.organizerName).toBe("Maxence");
    expect(form.organizerId).toBeNull();
  });

  it("derives the total from primary and independent participant counts", () => {
    const form = createInitialFormState("Maxence", "action");
    const sanitized = sanitizePreActionForm({
      ...form,
      volunteersCount: "60",
      organizationalRelations: { primaryExpectedParticipants: 60, independentExpectedParticipants: 1 },
    });
    expect(sanitized.volunteersCount).toBe("61");
    expect(sanitized.childrenCount).toBe("");
    expect(sanitized.adultCount).toBe("");
    expect(sanitized.retiredCount).toBe("");
  });

  it("keeps partial historical totals stable without inferring an unknown primary share", () => {
    const form = {
      ...createInitialFormState("Maxence", "action"),
      volunteersCount: "10",
      organizationalRelations: { independentExpectedParticipants: 2 },
    };
    const once = sanitizePreActionForm(form);
    const twice = sanitizePreActionForm(once);
    expect(once.volunteersCount).toBe("10");
    expect(twice.volunteersCount).toBe("10");
    expect(once.organizationalRelations?.primaryExpectedParticipants).toBeUndefined();
    expect(once.organizationalRelations?.independentExpectedParticipants).toBe(2);
  });

  it("preserves an incomplete or out-of-range structure while the form remains editable", () => {
    const form = {
      ...createInitialFormState("Maxence", "action"),
      volunteersCount: "10",
      organizationalRelations: {
        primaryExpectedParticipants: 10001,
        coorganizers: [{
          structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e",
          organizerType: "association" as const,
          organizerId: null,
          name: "",
          expectedParticipants: 10001,
        }],
      },
    };
    const editing = sanitizePreActionFormForEditing(form);
    expect(editing.organizationalRelations?.coorganizers).toEqual(form.organizationalRelations.coorganizers);
    expect(editing.organizationalRelations?.primaryExpectedParticipants).toBe(10001);
    expect(editing.volunteersCount).toBe("10");
  });

  it("preserves invalid historical numeric input for validation instead of rewriting it to zero", () => {
    const form = createInitialFormState("Maxence", "action");
    form.volunteersCount = "10001";
    const editing = sanitizePreActionFormForEditing(form);
    expect(editing.volunteersCount).toBe("10001");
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
      organizerId: "stale-association-id",
    });
    expect(sanitized.accessMode).toBe("invite_link");
    expect(sanitized.associationName).toBe("Action spontanée");
    expect(sanitized.organizerName).toBe("Collectif local");
    expect(sanitized.organizerId).toBeNull();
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
  it("renders only the compact fields needed to review publication", () => {
    const form = createInitialFormState("Maxence", "action");
    form.actionTitle = "Cleanwalk du samedi";
    form.actionDate = "2026-09-20";
    form.meetingTime = "09:00";
    form.departureTime = "09:15";
    form.departureLocationLabel = "Place de la mairie";
    form.organizerName = "Association locale";
    const summary = buildPublicationSummary({
      ...form,
      plannedObjective: "nettoyage" as const,
      placeType: "parc",
      estimatedDifficulty: "facile" as const,
    });
    expect(summary).toEqual([
      { label: "Titre", value: "Cleanwalk du samedi" },
      { label: "Date / heure", value: "2026-09-20 · rendez-vous 09:00 · départ 09:15" },
      { label: "Lieu", value: "Place de la mairie" },
      { label: "Organisateur", value: "Association locale" },
    ]);
  });

  it("maps the same compact summary from persisted action data", () => {
    const form = {
      ...createInitialFormState("Maxence", "action"),
      actionTitle: "Nettoyage test",
      actionDate: "2026-09-20",
      meetingTime: "10:00",
      departureTime: "10:15",
      organizerName: "Association test",
      departureLocationLabel: "Place de la mairie",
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
      organizerName: "Association test",
      preparationData: {
        actionTitle: "Nettoyage test",
        organizerName: "Association test",
        actionDate: "2026-09-20",
        meetingTime: "10:00",
        departureTime: "10:15",
        pointDeRendezVous: "Place de la mairie",
      },
    } as never);

    expect(formSummary).toHaveLength(4);
    expect(persistedSummary).toEqual(formSummary);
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

  it("does not add route, weather, or logistics details to the quick recap", () => {
    const summary = buildPublicationSummary({
      id: "action-42",
      actionDate: "2026-09-20",
      eventStartTime: "09:00",
      eventEndTime: "11:00",
      locationLabel: "Paris 15e",
      departureLocationLabel: "Place de la mairie",
      arrivalLocationLabel: "Quai de Seine",
      volunteersCount: 8,
      organizerName: "Association locale",
      preparationData: {
        actionTitle: "Cleanwalk publiée",
        meetingTime: "09:00",
        departureTime: "09:15",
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

    expect(summary).toEqual([
      { label: "Titre", value: "Cleanwalk publiée" },
      { label: "Date / heure", value: "2026-09-20 · rendez-vous 09:00 · départ 09:15" },
      { label: "Lieu", value: "Place de la mairie" },
      { label: "Organisateur", value: "Association locale" },
    ]);
  });

  it("uses safe placeholders for missing quick-review values", () => {
    const form = createInitialFormState("Maxence", "action");
    const summary = buildPublicationSummary({
      ...form,
      actionTitle: "Nettoyage test",
      departureLocationLabel: "Paris 5e",
      actionDate: "2026-09-20",
    });

    expect(summary.find((item) => item.label === "Titre")?.value).toBe("Nettoyage test");
    expect(summary.find((item) => item.label === "Organisateur")?.value).toBe("Organisateur à renseigner");
  });
});
