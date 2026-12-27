import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialFormState } from "./payload";
import type { FormState } from "./model";
import { sanitizePreActionFormForEditing } from "./before/model";
import { validateBeforeActionForm } from "./before/form-logic";
import {
  ACTION_DECLARATION_DRAFT_DATE_KEY,
  ACTION_DECLARATION_DRAFT_KEY,
  clearDraft,
  createActionCreationRequestId,
  loadDraftSnapshot,
  loadDraftSnapshotResult,
  retryDraftLoad,
  saveDraft,
  subscribeToDraftChanges,
} from "./draft-storage";

function installLocalStorage({
  getItem,
  setItem,
}: {
  getItem?: (key: string) => string | null;
  setItem?: (key: string, value: string) => void;
} = {}) {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: getItem ?? ((key: string) => store.get(key) ?? null),
    setItem: setItem ?? ((key: string, value: string) => {
      store.set(key, value);
    }),
    removeItem: (key: string) => {
      store.delete(key);
    },
  };

  const listeners = new Map<string, EventListener>();
  const browserWindow = {
    localStorage,
    addEventListener: (type: string, listener: EventListener) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
    dispatchEvent: (event: Event) => {
      listeners.get(event.type)?.(event);
      return true;
    },
  };

  vi.stubGlobal("window", browserWindow);
  retryDraftLoad();

  return { store, localStorage, browserWindow };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it("isolates an AI handoff from the existing new-action draft", () => {
  const { store, browserWindow } = installLocalStorage();
  const draft = createInitialFormState("Alice");
  saveDraft(draft);
  const original = store.get(ACTION_DECLARATION_DRAFT_KEY);
  Object.assign(browserWindow, { location: { search: "?aiBilan=00000000-0000-4000-8000-000000000001" } });
  saveDraft({ ...draft, actionTitle: "AI handoff" });
  expect(store.get(ACTION_DECLARATION_DRAFT_KEY)).toBe(original);
  expect(store.has(ACTION_DECLARATION_DRAFT_KEY + ":ai:00000000-0000-4000-8000-000000000001")).toBe(true);
  clearDraft();
  expect(store.get(ACTION_DECLARATION_DRAFT_KEY)).toBe(original);
});

describe("action declaration draft storage", () => {
  it("restores incomplete coorganizers and invalid draft headcounts for validation", () => {
    installLocalStorage();
    const fallback = createInitialFormState("Alice");
    const draft: FormState = {
      ...fallback,
      actionTitle: "Nettoyage test",
      actionDate: "2026-12-10",
      associationName: "Association locale",
      organizerType: "association",
      departureLocationLabel: "Place centrale",
      volunteersCount: "10001",
      organizationalRelations: {
        primaryExpectedParticipants: 10001,
        coorganizers: [{
          structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e",
          organizerType: "association",
          organizerId: null,
          name: "",
          expectedParticipants: 10001,
        }],
      },
    };

    expect(saveDraft(draft)).not.toBeNull();
    const restored = loadDraftSnapshot(fallback)?.form;
    const editing = restored && sanitizePreActionFormForEditing(restored);

    expect(editing?.organizationalRelations).toEqual(draft.organizationalRelations);
    const issues = validateBeforeActionForm(editing!).map((issue) => issue.message);
    expect(issues).toContain("Renseignez le nom de chaque structure coorganisatrice ou supprimez sa ligne avant l'enregistrement.");
    expect(issues).toContain("Chaque effectif doit être un entier compris entre 0 et 10 000.");
    expect(issues).toContain("Le nombre de bénévoles attendus doit être un entier positif ou nul.");
  });

  it("uses the browser crypto API when randomUUID is unavailable", () => {
    const values = new Uint8Array(16).fill(0xab);
    vi.stubGlobal("crypto", {
      getRandomValues: (target: Uint8Array) => {
        target.set(values);
        return target;
      },
    });

    expect(createActionCreationRequestId()).toBe("action-create-abababab-abab-4bab-abab-abababababab");
  });

  it("fails explicitly when no secure browser random source is available", () => {
    vi.stubGlobal("crypto", undefined);

    expect(() => createActionCreationRequestId()).toThrow(/API crypto indisponible/);
  });

  it("saves a dated draft and reloads the stored form fields", () => {
    installLocalStorage();
    const savedAt = "2026-05-13T10:45:00.000Z";
    const fallback = createInitialFormState("Alice");
    const draft: FormState = {
      ...fallback,
      actionTitle: "Nettoyage test",
      shortDescription: "Préparation avant action",
      locationLabel: "Place de la Republique",
      meetingTime: "09:15",
      organizerType: "spontaneous" as const,
      organizerId: null,
      organizerName: "Alice",
      organizerTypeDrafts: {
        association: { organizerId: "association-1", organizerName: "Association locale", associationName: "Association locale" },
        company: { organizerId: null, organizerName: "Entreprise locale", associationName: "Entreprise locale" },
      },
      organizationalRelations: {
        partners: [{ organizerType: "local_authority", name: "Ville Exemple", role: "material" }],
      },
      wasteKg: "12",
      volunteersCount: "15",
      collectorsCount: "0",
      collectorsCountProvenance: "user_confirmed",
      durationMinutes: "60",
      declaredTotalDistanceMeters: "520",
      declaredStepCount: "908",
      declaredActivitySummarySource: "coros_declared",
    };

    expect(saveDraft(draft, savedAt)).toBe(savedAt);

    const snapshot = loadDraftSnapshot(createInitialFormState("Fallback"));

    expect(snapshot?.savedAt).toBe(savedAt);
    expect(snapshot?.form.actorName).toBe("Alice");
    expect(snapshot?.form.actionTitle).toBe("Nettoyage test");
    expect(snapshot?.form.shortDescription).toBe("Préparation avant action");
    expect(snapshot?.form.locationLabel).toBe("Place de la Republique");
    expect(snapshot?.form.meetingTime).toBe("09:15");
    expect(snapshot?.form.organizerType).toBe("spontaneous");
    expect(snapshot?.form.organizerId).toBeNull();
    expect(snapshot?.form.organizerName).toBe("Alice");
    expect(snapshot?.form.organizerTypeDrafts).toEqual(draft.organizerTypeDrafts);
    expect(snapshot?.form.organizationalRelations.partners).toEqual([
      { organizerType: "local_authority", name: "Ville Exemple", role: "material" },
    ]);
    expect(snapshot?.form).not.toHaveProperty("preparationState");
    expect(snapshot?.form.wasteKg).toBe("12");
    expect(snapshot?.form.volunteersCount).toBe("15");
    expect(snapshot?.form.collectorsCount).toBe("0");
    expect(snapshot?.form.collectorsCountProvenance).toBe("user_confirmed");
    expect(snapshot?.form.durationMinutes).toBe("60");
    expect(snapshot?.form.declaredTotalDistanceMeters).toBe("520");
    expect(snapshot?.form.declaredStepCount).toBe("908");
    expect(snapshot?.form.declaredActivitySummarySource).toBe("coros_declared");
  });

  it("restores structure-based participant forecasts and their single derived total", () => {
    installLocalStorage();
    const draft = createInitialFormState("Alice");
    draft.volunteersCount = "61";
    draft.childrenCount = "2";
    draft.adultCount = "4";
    draft.retiredCount = "1";
    draft.organizationalRelations = {
      primaryExpectedParticipants: 60,
      independentExpectedParticipants: 1,
      coorganizers: [],
      partners: [],
    };

    saveDraft(draft, "2026-05-13T10:45:00.000Z");

    const restored = loadDraftSnapshot(createInitialFormState("Fallback"))?.form;
    expect(restored?.organizationalRelations.primaryExpectedParticipants).toBe(60);
    expect(restored?.organizationalRelations.independentExpectedParticipants).toBe(1);
    expect(restored?.volunteersCount).toBe("61");
    expect(restored?.childrenCount).toBe("2");
    expect(restored?.adultCount).toBe("4");
    expect(restored?.retiredCount).toBe("1");
  });

  it("keeps the creation request id when a draft is resumed", () => {
    installLocalStorage();
    const draft = createInitialFormState("Alice");

    saveDraft(draft, "2026-05-13T10:45:00.000Z", null, null, "action-create-request-42");

    expect(loadDraftSnapshot(createInitialFormState("Fallback"))?.creationRequestId).toBe("action-create-request-42");
  });

  it("keeps persisted-action drafts isolated by action id", () => {
    installLocalStorage();
    const actionDraft = createInitialFormState("Alice");
    actionDraft.materialsProvided = "Pinces pour l’action A";
    const otherActionDraft = createInitialFormState("Alice");
    otherActionDraft.materialsProvided = "Pinces pour l’action B";

    saveDraft(actionDraft, "2026-05-13T10:45:00.000Z", null, "action-a");
    saveDraft(otherActionDraft, "2026-05-13T10:46:00.000Z", null, "action-b");

    expect(loadDraftSnapshot(createInitialFormState("Fallback"), "action", "action-a")?.form.materialsProvided).toBe("Pinces pour l’action A");
    expect(loadDraftSnapshot(createInitialFormState("Fallback"), "action", "action-b")?.form.materialsProvided).toBe("Pinces pour l’action B");
    expect(loadDraftSnapshot(createInitialFormState("Fallback"), "action")?.form.materialsProvided).toBeUndefined();
  });

  it("restores the selected private route reference from its persisted-action draft", () => {
    installLocalStorage();
    const draft = createInitialFormState("Alice");
    draft.routeReferenceImageMediaId = "media-route-reference-42";

    saveDraft(draft, "2026-05-13T10:45:00.000Z", null, "action-a");

    expect(loadDraftSnapshot(createInitialFormState("Fallback"), "action", "action-a")?.form.routeReferenceImageMediaId)
      .toBe("media-route-reference-42");
  });

  it("restores guided planner settings from the same action draft", () => {
    installLocalStorage();
    const draft = createInitialFormState("Alice");
    draft.routePlannerOptions = { travelBudgetMinutes: 45, volunteers: 8 };
    draft.routePlanningMode = {
      type: "territorial-guided",
      version: "route-territorial-guided-v1",
      groups: [{ label: "Groupe 1", sector: { center: { latitude: 48.85, longitude: 2.35 }, radiusKm: 1 }, waypoints: [{ id: "wp-1", label: "Repère", latitude: 48.85, longitude: 2.35 }] }],
    };
    saveDraft(draft, "2026-05-13T10:45:00.000Z", null, "action-guided");

    const restored = loadDraftSnapshot(createInitialFormState("Fallback"), "action", "action-guided")?.form;
    expect(restored?.routePlannerOptions).toMatchObject({ travelBudgetMinutes: 45, volunteers: 8 });
    expect(restored?.routePlanningMode).toEqual(draft.routePlanningMode);
  });

  it("persists accessibility, material distinctions, suggestions and checklist state", () => {
    installLocalStorage();
    const draft = createInitialFormState("Alice");
    draft.accessibilityStatus = "obstacles_identified";
    draft.accessibility = "Accès par la rampe nord.";
    draft.materialsProvided = "Pinces disponibles.";
    draft.wasteCharacterizationKg = { plastic: "", glass: "0" };
    draft.suggestedMaterials = ["gloves", "bags"];
    draft.equipmentInventory = { glovesPairs: 0, garbageBags: 4, firstAidKitAvailable: true };
    draft.refreshmentsProvided = { waterDuringAction: true, drinksAfterAction: false };
    draft.preparationChecklist[0].checked = true;

    saveDraft(draft, "2026-05-13T10:45:00.000Z");

    const restored = loadDraftSnapshot(createInitialFormState("Fallback"))?.form;
    expect(restored?.accessibilityStatus).toBe("obstacles_identified");
    expect(restored?.materialsProvided).toBe("Pinces disponibles.");
    expect(restored?.wasteCharacterizationKg).toEqual({ plastic: "", glass: "0" });
    expect(restored?.suggestedMaterials).toEqual(["gloves", "bags"]);
    expect(restored?.equipmentInventory).toEqual({ glovesPairs: 0, garbageBags: 4, firstAidKitAvailable: true });
    expect(restored?.refreshmentsProvided).toEqual({ waterDuringAction: true, drinksAfterAction: false });
    expect(restored?.preparationChecklist[0]).toMatchObject({ key: "materials_checked", checked: true });
  });

  it("persists the manually observed cigarette-butt source across draft recovery", () => {
    installLocalStorage();
    const draft = createInitialFormState("Alice");
    draft.wasteMegotsKg = "1";
    draft.cigaretteButtsCount = "1750";
    draft.cigaretteButtsInputSource = "mass_kg";
    draft.cigaretteButtsCountProvenance = "weight_converted";
    draft.cigaretteButtsMassProvenance = "measured";
    draft.cigaretteButtsVolumeProvenance = "unknown";
    draft.cigaretteButtsConversionFormulaVersion = "impact-terrain-2026-butts-mass-v1";
    draft.cigaretteButtsVolumeConversionFormulaVersion = "cleanmymap-butts-volume-v1";
    draft.wasteMegotsCondition = "humide";
    draft.cigaretteButtsCondition = "humide";

    saveDraft(draft, "2026-05-13T10:45:00.000Z");

    const restored = loadDraftSnapshot(createInitialFormState("Fallback"))?.form;
    expect(restored?.cigaretteButtsInputSource).toBe("mass_kg");
    expect(restored?.wasteMegotsKg).toBe("1");
    expect(restored?.cigaretteButtsCount).toBe("1750");
    expect(restored?.cigaretteButtsCountProvenance).toBe("weight_converted");
    expect(restored?.cigaretteButtsMassProvenance).toBe("measured");
    expect(restored?.cigaretteButtsVolumeProvenance).toBe("unknown");
    expect(restored?.cigaretteButtsConversionFormulaVersion).toBe(
      "impact-terrain-2026-butts-mass-v1",
    );
    expect(restored?.cigaretteButtsVolumeConversionFormulaVersion).toBe(
      "cleanmymap-butts-volume-v1",
    );
  });

  it("persists ordered multi-lot cigarette-butt drafts including explicit zero", () => {
    installLocalStorage();
    const draft = createInitialFormState("Alice");
    draft.cigaretteButtsLots = [
      { id: "lot-a", source: "mass_kg", value: "0.25", condition: "humide", historical: true },
      { id: "lot-b", source: "volume_l", value: "0", condition: "mouille" },
    ];

    saveDraft(draft, "2026-05-13T10:45:00.000Z");

    expect(loadDraftSnapshot(createInitialFormState("Fallback"))?.form.cigaretteButtsLots).toEqual(
      draft.cigaretteButtsLots,
    );
  });

  it("keeps legacy checklist prose without marking a structured item", () => {
    const { store } = installLocalStorage();
    store.set(ACTION_DECLARATION_DRAFT_KEY, JSON.stringify({
      ...createInitialFormState("Alice"),
      checklistBeforeDeparture: "Matériel vérifié par téléphone",
      preparationChecklist: undefined,
    }));

    const restored = loadDraftSnapshot(createInitialFormState("Fallback"))?.form;
    expect(restored?.checklistBeforeDeparture).toBe("Matériel vérifié par téléphone");
    expect(restored?.preparationChecklist.every((item) => !item.checked)).toBe(true);
  });

  it("does not persist or hydrate the removed manual vision fields", () => {
    const { store } = installLocalStorage();
    const draft = createInitialFormState("Alice");

    saveDraft(draft, "2026-05-13T10:45:00.000Z");

    const stored = JSON.parse(store.get(ACTION_DECLARATION_DRAFT_KEY) ?? "{}") as Record<string, unknown>;
    expect(stored).not.toHaveProperty("visionBagsCount");
    expect(stored).not.toHaveProperty("visionFillLevel");
    expect(stored).not.toHaveProperty("visionDensity");

    const snapshot = loadDraftSnapshot(createInitialFormState("Fallback"));
    expect(snapshot?.form).not.toHaveProperty("visionBagsCount");
    expect(snapshot?.form).not.toHaveProperty("visionFillLevel");
    expect(snapshot?.form).not.toHaveProperty("visionDensity");
  });

  it("never persists or restores a private collection price from local drafts", () => {
    const { store } = installLocalStorage();
    const draft = createInitialFormState("Alice");
    if (!draft.collectionDeclaration) throw new Error("Missing collection draft");
    draft.collectionDeclaration = {
      ...draft.collectionDeclaration,
      privatePrice: { status: "paid", euros: "19.75", changed: true },
    };
    saveDraft(draft, "2026-05-13T10:45:00.000Z");
    const stored = JSON.parse(store.get(ACTION_DECLARATION_DRAFT_KEY) ?? "{}");
    expect(stored.collectionDeclaration).not.toHaveProperty("privatePrice");
    store.set(ACTION_DECLARATION_DRAFT_KEY, JSON.stringify(draft));
    retryDraftLoad();
    expect(loadDraftSnapshot(createInitialFormState("Fallback"))?.form.collectionDeclaration?.privatePrice)
      .toEqual({ status: "unknown", euros: "" });
  });

  it("returns a stable snapshot reference while the stored draft stays unchanged", () => {
    installLocalStorage();
    const savedAt = "2026-05-13T10:45:00.000Z";
    const draft = createInitialFormState("Alice");

    expect(saveDraft(draft, savedAt)).toBe(savedAt);

    const first = loadDraftSnapshot(createInitialFormState("Fallback"), "clean_place");
    const second = loadDraftSnapshot(createInitialFormState("Fallback"), "clean_place");

    expect(first).toBe(second);
    expect(first?.form.recordType).toBe("clean_place");
  });

  it("invalidates the cached snapshot after a new save", () => {
    installLocalStorage();
    const draft = createInitialFormState("Alice");
    saveDraft(draft, "2026-05-13T10:45:00.000Z");
    expect(loadDraftSnapshot(createInitialFormState("Fallback"))?.form.actionTitle).toBe("");

    saveDraft(
      { ...draft, actionTitle: "Nouvelle action" },
      "2026-05-13T10:46:00.000Z",
    );

    expect(loadDraftSnapshot(createInitialFormState("Fallback"))?.form.actionTitle).toBe("Nouvelle action");
  });

  it("keeps a clean-place complement when applying the record-type override", () => {
    installLocalStorage();
    const draft = createInitialFormState("Alice");
    draft.recordType = "action";
    draft.routeTopology = "point_to_point";
    draft.arrivalLocationLabel = "Complément du lieu";
    saveDraft(draft, "2026-05-13T10:45:00.000Z");

    const snapshot = loadDraftSnapshot(createInitialFormState("Fallback"), "clean_place");

    expect(snapshot?.form.recordType).toBe("clean_place");
    expect(snapshot?.form.routeTopology).toBe("loop");
    expect(snapshot?.form.arrivalLocationLabel).toBe("Complément du lieu");
  });

  it("saves and reloads a GPX drawing with its provenance and endpoint coordinates", () => {
    installLocalStorage();
    const draft = createInitialFormState("Alice");
    const gpxDrawing = {
      kind: "polyline" as const,
      coordinates: [[48.85, 2.35], [48.86, 2.36]] as [number, number][],
    };
    draft.gpxImport = {
      source: "gpx_import",
      observedDistanceKm: 1.2,
      pointCount: 2,
      inferredTopology: "point_to_point",
      fileName: "terrain.gpx",
    };
    draft.midRouteCoordinates = { latitude: 48.855, longitude: 2.355 };
    draft.arrivalCoordinates = { latitude: 48.86, longitude: 2.36 };

    saveDraft(draft, "2026-05-13T10:45:00.000Z", {
      drawing: gpxDrawing,
      source: "gpx_import",
    });

    const snapshot = loadDraftSnapshot(createInitialFormState("Fallback"));

    expect(snapshot?.form.gpxImport).toEqual(draft.gpxImport);
    expect(snapshot?.manualDrawing).toEqual(gpxDrawing);
    expect(snapshot?.manualDrawingSource).toBe("gpx_import");
    expect(snapshot?.form.midRouteCoordinates).toEqual(draft.midRouteCoordinates);
    expect(snapshot?.form.arrivalCoordinates).toEqual(draft.arrivalCoordinates);
  });

  it("preserves file and segment identities across GPX draft hydration", () => {
    installLocalStorage();
    const draft = createInitialFormState("Alice");
    const drawing = {
      kind: "polyline" as const,
      coordinates: [[48.85, 2.35], [48.86, 2.36]] as [number, number][],
    };
    draft.gpxImport = {
      source: "gpx_import",
      observedDistanceKm: 1.2,
      pointCount: 2,
      inferredTopology: "point_to_point",
      files: [{
        fileId: "gpx-file-occurrence-1",
        fileName: "terrain.gpx",
        provenance: "unknown",
        segments: [{
          fileId: "gpx-file-occurrence-1",
          fileName: "terrain.gpx",
          traceIndex: 0,
          segmentIndex: 0,
          coordinates: drawing.coordinates,
          distanceKm: 1.2,
          pointCount: 2,
          topology: "point_to_point",
          sourceFingerprint: "gpx-source-stable",
        }],
      }],
    };

    saveDraft(draft, "2026-05-13T10:45:00.000Z", { drawing, source: "gpx_import" });

    expect(loadDraftSnapshot(createInitialFormState("Fallback"))?.form.gpxImport).toEqual(draft.gpxImport);
  });

  it("drops orphaned GPX provenance and geometry on reload", () => {
    const { store } = installLocalStorage();
    store.set(ACTION_DECLARATION_DRAFT_KEY, JSON.stringify({
      ...createInitialFormState("Alice"),
      gpxImport: {
        source: "gpx_import",
        observedDistanceKm: 1,
        pointCount: 2,
        inferredTopology: "loop",
      },
      manualDrawing: {
        kind: "polyline",
        coordinates: [[48.85, 2.35], [999, 2.36]],
      },
      manualDrawingSource: "gpx_import",
    }));

    const snapshot = loadDraftSnapshot(createInitialFormState("Fallback"));

    expect(snapshot?.form.gpxImport).toBeNull();
    expect(snapshot?.manualDrawing).toBeUndefined();
  });

  it("clears both the draft payload and its timestamp", () => {
    const { store } = installLocalStorage();
    store.set(ACTION_DECLARATION_DRAFT_KEY, JSON.stringify(createInitialFormState("Alice")));
    store.set(ACTION_DECLARATION_DRAFT_DATE_KEY, "2026-05-13T10:45:00.000Z");

    expect(clearDraft()).toBe(true);

    expect(store.has(ACTION_DECLARATION_DRAFT_KEY)).toBe(false);
    expect(store.has(ACTION_DECLARATION_DRAFT_DATE_KEY)).toBe(false);
  });

  it("does not throw when local storage refuses to clear a draft", () => {
    vi.stubGlobal("window", {
      localStorage: {
        removeItem: () => {
          throw new Error("storage unavailable");
        },
      },
    });

    expect(clearDraft()).toBe(false);
  });

  it("does not overwrite a draft after a read failure until an explicit retry succeeds", () => {
    const store = new Map([[ACTION_DECLARATION_DRAFT_KEY, JSON.stringify({ actionTitle: "Brouillon existant" })]]);
    let readsAvailable = false;
    const setItem = vi.fn((key: string, value: string) => store.set(key, value));
    installLocalStorage({
      getItem: (key) => {
        if (!readsAvailable) throw new Error("storage temporarily unavailable");
        return store.get(key) ?? null;
      },
      setItem,
    });

    expect(loadDraftSnapshotResult(createInitialFormState("Alice")).readError).toBe(true);
    expect(saveDraft({ ...createInitialFormState("Alice"), actionTitle: "Remplacement" })).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
    expect(store.get(ACTION_DECLARATION_DRAFT_KEY)).toContain("Brouillon existant");

    readsAvailable = true;
    retryDraftLoad();
    expect(loadDraftSnapshotResult(createInitialFormState("Alice")).readError).toBe(false);
    expect(saveDraft({ ...createInitialFormState("Alice"), actionTitle: "Remplacement" })).not.toBeNull();
  });

  it("swallows local write failures without rejecting the form update", () => {
    const setItem = vi.fn(() => {
      throw new Error("quota exceeded");
    });
    installLocalStorage({ setItem });

    expect(() => saveDraft(createInitialFormState("Alice"))).not.toThrow();
    expect(setItem).toHaveBeenCalledTimes(1);
  });

  it("ignores malformed stored drafts instead of restoring fallback silently", () => {
    const { store } = installLocalStorage();
    store.set(ACTION_DECLARATION_DRAFT_KEY, "{not-json");

    expect(loadDraftSnapshot(createInitialFormState("Alice"))).toBeNull();
    expect(loadDraftSnapshotResult(createInitialFormState("Alice")).readError).toBe(false);
  });

  it("notifies subscribers for local changes and relevant external storage changes", () => {
    const { browserWindow } = installLocalStorage();
    const callback = vi.fn();
    const unsubscribe = subscribeToDraftChanges(callback);

    browserWindow.dispatchEvent(new Event("cmm-action-declaration-draft-change"));
    expect(callback).toHaveBeenCalledTimes(1);

    const storageEvent = new Event("storage");
    Object.defineProperty(storageEvent, "key", { value: ACTION_DECLARATION_DRAFT_KEY });
    browserWindow.dispatchEvent(storageEvent);
    expect(callback).toHaveBeenCalledTimes(2);

    saveDraft(createInitialFormState("Alice"));
    clearDraft();
    expect(callback).toHaveBeenCalledTimes(4);

    unsubscribe();
    browserWindow.dispatchEvent(new Event("cmm-action-declaration-draft-change"));
    expect(callback).toHaveBeenCalledTimes(4);
  });

  it("clears only the requested action draft", () => {
    const { store } = installLocalStorage();
    saveDraft(createInitialFormState("Alice"), "2026-05-13T10:45:00.000Z", null, "action-a");
    saveDraft(createInitialFormState("Alice"), "2026-05-13T10:46:00.000Z", null, "action-b");

    clearDraft("action-a");

    expect([...store.keys()].some((key) => key.endsWith("action-b"))).toBe(true);
    expect([...store.keys()].some((key) => key.endsWith("action-a"))).toBe(false);
  });
});
