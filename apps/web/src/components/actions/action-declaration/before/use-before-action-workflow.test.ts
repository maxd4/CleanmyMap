import { describe, expect, it, vi } from "vitest";
import type { ActionEditorRecord } from "@/lib/actions/http";
import { buildBeforeActionFormFromAction, buildBeforeActionInitialForm } from "./before-action-form-conversions";
import { applyPreparationContextToForm, mergeBeforeActionHydrationWithLocalChanges, persistBeforeAction, preservePersistedPrimaryOrganizerHydration, resolveBeforeActionMutationId } from "./use-before-action-workflow";
import type { ActionPreparationContext } from "@/lib/actions/action-preparation-context";

describe("before-action resume hydration", () => {
  it("keeps creation idempotency on create and the canonical action id on update", async () => {
    const create = vi.fn().mockResolvedValue({ id: "action-created" });
    const update = vi.fn().mockResolvedValue({ actionId: "action-existing" });
    const payload = { actionTitle: "Action test" } as never;

    await expect(persistBeforeAction(null, payload, { create, update }, "creation-request-1")).resolves.toEqual({
      actionId: "action-created",
      created: true,
    });
    expect(create).toHaveBeenCalledWith(payload, { idempotencyKey: "creation-request-1" });

    await expect(persistBeforeAction("action-existing", payload, { create, update }, "ignored-request")).resolves.toEqual({
      actionId: "action-existing",
      created: false,
    });
    expect(update).toHaveBeenCalledWith("action-existing", payload);
  });

  it("keeps the first server id as the mutation owner for later saves", () => {
    expect(resolveBeforeActionMutationId(null, null)).toBeNull();
    expect(resolveBeforeActionMutationId(null, "action-new")).toBe("action-new");
    expect(resolveBeforeActionMutationId("action-existing", "action-new")).toBe("action-existing");
  });

  it("applies only the confirmed weather fields and never invents event timing", () => {
    const form = {
      ...buildBeforeActionInitialForm(["Maxence"], "Maxence", "action"),
      meetingTime: "10:00",
      eventStartTime: "10:00",
      eventEndTime: "11:00",
      durationMinutes: "60",
    };
    const context: ActionPreparationContext = {
      actionId: null,
      locationLabel: "Paris",
      actionDate: "2026-10-09",
      departureTime: "08:30",
      latitude: "48.85",
      longitude: "2.35",
      plannerHandoff: null,
      confirmedSelection: {
        actionDate: "2026-10-10",
        departureTime: "09:00",
        source: "weather-slot",
      },
      preparationChecklist: null,
      suggestedMaterials: null,
      materialsProvided: null,
      recommendedMaterials: null,
    };

    const prepared = applyPreparationContextToForm(form, context);

    expect(prepared.actionDate).toBe("2026-10-10");
    expect(prepared.departureTime).toBe("09:00");
    expect(prepared.meetingTime).toBe("10:00");
    expect(prepared.eventStartTime).toBe("10:00");
    expect(prepared.eventEndTime).toBe("11:00");
    expect(prepared.durationMinutes).toBe("60");
  });

  it("starts with no forecast or demographic defaults", () => {
    const form = buildBeforeActionInitialForm(["Maxence"], "Maxence", "action");

    expect(form.volunteersCount).toBe("");
    expect(form.childrenCount).toBe("");
    expect(form.adultCount).toBe("");
    expect(form.retiredCount).toBe("");
  });

  it("prefills a map-origin point without overwriting existing place fields", () => {
    const form = buildBeforeActionInitialForm(["Maxence"], "Maxence", "action");
    const prepared = applyPreparationContextToForm(form, {
      actionId: null,
      locationLabel: "Point choisi sur la carte",
      actionDate: "",
      departureTime: "",
      latitude: "48.8566",
      longitude: "2.3522",
      initialMapHint: true,
      plannerHandoff: null,
      confirmedSelection: null,
      preparationChecklist: null,
      suggestedMaterials: null,
      materialsProvided: null,
      recommendedMaterials: null,
    });
    expect(prepared.locationLabel).toBe("Point choisi sur la carte");
    expect(prepared.departureLocationLabel).toBe("Point choisi sur la carte");
    expect(prepared.latitude).toBe("48.8566");
    expect(prepared.longitude).toBe("2.3522");

    const edited = { ...form, locationLabel: "Parc choisi", departureLocationLabel: "Entrée nord", latitude: "48.86" };
    const preserved = applyPreparationContextToForm(edited, {
      actionId: null, locationLabel: "Point choisi sur la carte", actionDate: "", departureTime: "",
      latitude: "48.8566", longitude: "2.3522", initialMapHint: true,
      plannerHandoff: null, confirmedSelection: null, preparationChecklist: null,
      suggestedMaterials: null, materialsProvided: null, recommendedMaterials: null,
    });
    expect(preserved.locationLabel).toBe("Parc choisi");
    expect(preserved.departureLocationLabel).toBe("Entrée nord");
    expect(preserved.latitude).toBe("48.86");
    expect(preserved.longitude).toBe("");
  });

  it("keeps user-edited timing and refuses half of a map coordinate pair", () => {
    const form = {
      ...buildBeforeActionInitialForm(["Maxence"], "Maxence", "action"),
      actionDate: "2026-10-12",
      departureTime: "09:15",
      latitude: "48.86",
      longitude: "",
    };
    const prepared = applyPreparationContextToForm(form, {
      actionId: null,
      locationLabel: "Paris",
      actionDate: "2026-10-13",
      departureTime: "08:30",
      latitude: "48.85",
      longitude: "2.35",
      initialMapHint: true,
      plannerHandoff: null,
      confirmedSelection: { actionDate: "2026-10-14", departureTime: "08:00", source: "weather-slot" },
      preparationChecklist: null,
      suggestedMaterials: null,
      materialsProvided: null,
      recommendedMaterials: null,
    });
    expect(prepared.actionDate).toBe("2026-10-12");
    expect(prepared.departureTime).toBe("09:15");
    expect(prepared.latitude).toBe("48.86");
    expect(prepared.longitude).toBe("");
  });

  it("rehydrates structured preparation choices without inventing timing", () => {
    const form = buildBeforeActionInitialForm(["Maxence"], "Maxence", "action");
    const prepared = applyPreparationContextToForm(form, {
      actionId: null,
      locationLabel: "Paris",
      actionDate: "",
      departureTime: "",
      latitude: "",
      longitude: "",
      plannerHandoff: null,
      confirmedSelection: null,
      preparationChecklist: [{ key: "materials_checked", label: "Matériel", checked: true }],
      suggestedMaterials: ["bags"],
      materialsProvided: "Sacs au départ",
      recommendedMaterials: "Eau",
    });

    expect(prepared.preparationChecklist).toEqual([
      { key: "materials_checked", label: "Matériel", checked: true },
    ]);
    expect(prepared.suggestedMaterials).toEqual(["bags"]);
    expect(prepared.materialsProvided).toBe("Sacs au départ");
    expect(prepared.recommendedMaterials).toBe("Eau");
    expect(prepared.meetingTime).toBe("");
    expect(prepared.durationMinutes).toBe("");
  });

  it("preserves local edits when a late server hydration resolves", () => {
    const initialForm = buildBeforeActionInitialForm(["Maxence"], "Maxence", "action");
    const currentForm = { ...initialForm, actionTitle: "Collecte locale", materialsProvided: "Gants à apporter" };
    const serverForm = { ...initialForm, actionTitle: "Titre enregistré", actionDate: "2026-10-11", materialsProvided: "Gants fournis" };

    const merged = mergeBeforeActionHydrationWithLocalChanges(initialForm, currentForm, serverForm);

    expect(merged.actionTitle).toBe("Collecte locale");
    expect(merged.materialsProvided).toBe("Gants à apporter");
    expect(merged.actionDate).toBe("2026-10-11");
  });

  it("preserves the entered date and complete location during late draft hydration", () => {
    const initial = buildBeforeActionInitialForm(["Maxence"], "Maxence", "action");
    const local = { ...initial, actionDate: "2030-06-12", departureLocationLabel: "Site autorisé", latitude: "48.85", longitude: "2.35" };
    const restored = { ...initial, actionDate: "2028-01-01", departureLocationLabel: "Ancien site", latitude: "48.8", longitude: "2.3", actionTitle: "Titre du brouillon" };
    const merged = mergeBeforeActionHydrationWithLocalChanges(initial, local, restored);
    expect(merged).toMatchObject({ actionDate: "2030-06-12", departureLocationLabel: "Site autorisé", latitude: "48.85", longitude: "2.35", actionTitle: "Titre du brouillon" });
  });

  it("keeps the persisted primary when a local draft rehydrates an existing action", () => {
    const initialForm = buildBeforeActionInitialForm(["Maxence"], "Maxence", "action");
    const localDraft = {
      ...initialForm,
      organizerType: "spontaneous" as const,
      organizerName: "Ancien choix local",
      organizerAccounts: "user-helper, user-new",
    };
    const hydratedForm = {
      ...initialForm,
      organizerType: "spontaneous" as const,
      organizerName: "Principal persisté",
      organizerAccounts: "user-primary, user-helper",
    };

    const merged = preservePersistedPrimaryOrganizerHydration(
      mergeBeforeActionHydrationWithLocalChanges(initialForm, localDraft, hydratedForm),
      hydratedForm,
    );

    expect(merged.organizerAccounts).toBe("user-primary, user-helper, user-new");
    expect(merged.organizerName).toBe("Principal persisté");
  });

  it("preserves a structured draft identity while restoring the persisted primary order", () => {
    const initialForm = buildBeforeActionInitialForm(["Maxence"], "Maxence", "action");
    const preservedForm = {
      ...initialForm,
      organizerType: "association" as const,
      organizerId: "local-association",
      organizerName: "Association sélectionnée localement",
      organizerAccounts: "user-secondary, user-primary",
    };
    const hydratedForm = {
      ...initialForm,
      organizerType: "association" as const,
      organizerId: "persisted-association",
      organizerName: "Association persistée",
      organizerAccounts: "user-primary, user-secondary",
    };

    const merged = preservePersistedPrimaryOrganizerHydration(preservedForm, hydratedForm);

    expect(merged.organizerType).toBe("association");
    expect(merged.organizerId).toBe("local-association");
    expect(merged.organizerName).toBe("Association sélectionnée localement");
    expect(merged.organizerAccounts).toBe("user-primary, user-secondary");
  });

  it("rehydrates organizers and participants from the authorized action payload", () => {
    const action = {
      actionPhase: "pre_action",
      preparationData: { routeTopology: "loop" },
      actorName: "Maxence",
      associationName: "Association locale",
      organizerType: "association",
      organizerId: "directory-association",
      organizerName: "Association locale",
      organizerAccounts: ["user-organizer", "user-organizer"],
      actionDate: "2026-10-09",
      actionTimezone: "America/Montreal",
      locationLabel: "Paris",
      departureLocationLabel: null,
      arrivalLocationLabel: "Ancienne arrivée",
      latitude: 48.85,
      longitude: 2.35,
      eventStartTime: "09:00",
      eventEndTime: "11:00",
      volunteersCount: 2,
      durationMinutes: 60,
      groupJoinEnabled: false,
      participantAccounts: ["user-participant"],
    } as unknown as ActionEditorRecord;

    const form = buildBeforeActionFormFromAction({
      action,
      resolvedDefaultActorName: "fallback",
      initialRecordType: "action",
    });

    expect(form.organizerAccounts).toBe("user-organizer");
    expect(form.participantAccounts).toEqual(["user-participant"]);
    expect(form.volunteersCount).toBe("");
    expect(form.arrivalLocationLabel).toBe("");
    expect(form.latitude).toBe("48.85");
    expect(form.longitude).toBe("2.35");
    expect(form.actionDate).toBe("2026-10-09");
    expect(form.actionTimezone).toBe("America/Montreal");
    expect(form.eventStartTime).toBe("09:00");
    expect(form.eventEndTime).toBe("11:00");
    expect(form.durationMinutes).toBe("60");
  });

  it("keeps an explicitly declared zero duration distinct from the SQL default", () => {
    const action = {
      actionPhase: "pre_action",
      preparationData: { durationMinutesDeclared: true },
      actionDate: "2026-10-09",
      locationLabel: "Paris",
      departureLocationLabel: "Quai nord",
      arrivalLocationLabel: null,
      eventStartTime: null,
      eventEndTime: null,
      volunteersCount: 1,
      durationMinutes: 0,
      groupJoinEnabled: false,
      participantAccounts: [],
    } as unknown as ActionEditorRecord;

    const form = buildBeforeActionFormFromAction({
      action,
      resolvedDefaultActorName: "fallback",
      initialRecordType: "action",
    });

    expect(form.durationMinutes).toBe("0");
  });

  it("keeps the SQL default absent when zero was not explicitly declared", () => {
    const action = {
      actionPhase: "pre_action",
      preparationData: {},
      actionDate: "2026-10-09",
      locationLabel: "Paris",
      departureLocationLabel: "Quai nord",
      arrivalLocationLabel: null,
      eventStartTime: null,
      eventEndTime: null,
      volunteersCount: 1,
      durationMinutes: 0,
      groupJoinEnabled: false,
      participantAccounts: [],
    } as unknown as ActionEditorRecord;

    const form = buildBeforeActionFormFromAction({
      action,
      resolvedDefaultActorName: "fallback",
      initialRecordType: "action",
    });

    expect(form.durationMinutes).toBe("");
  });

  it("rehydrates an explicitly persisted forecast and its non-overlapping split", () => {
    const action = {
      actionPhase: "pre_action",
      preparationData: {
        volunteersExpected: 8,
        volunteerParticipation: {
          childrenCount: 2,
          adultCount: 4,
          retiredCount: 2,
        },
      },
      actorName: "Maxence",
      associationName: "Association locale",
      organizerType: "association",
      actionDate: "2026-10-09",
      locationLabel: "Paris",
      departureLocationLabel: null,
      arrivalLocationLabel: null,
      eventStartTime: null,
      eventEndTime: null,
      volunteersCount: 8,
      durationMinutes: 60,
      groupJoinEnabled: false,
      participantAccounts: [],
    } as unknown as ActionEditorRecord;

    const form = buildBeforeActionFormFromAction({
      action,
      resolvedDefaultActorName: "fallback",
      initialRecordType: "action",
    });

    expect(form.volunteersCount).toBe("8");
    expect(form.childrenCount).toBe("2");
    expect(form.adultCount).toBe("4");
    expect(form.retiredCount).toBe("2");
  });
});
