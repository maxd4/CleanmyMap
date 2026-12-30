import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { buildCreateActionPayload, createInitialFormState } from "../payload";
import type { ActionDeclarationFormProps } from "../action-declaration-form.types";
import type { CountryCode } from "@/lib/user-location-preference";
import { useActionDeclarationForm } from "./use-action-declaration-form";
import { useActionDeclarationFormViewModel } from "./use-action-declaration-form-view-model";
import { useActionDeclarationFormUpdates } from "./use-action-declaration-form-updates";
import { useActionDeclarationSubmission } from "./use-action-declaration-submission";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function HookProbe() {
  const value = useActionDeclarationForm({
    actorNameOptions: ["Alex"],
    defaultActorName: "Alex",
    isAuthenticated: true,
    userMetadata: { userId: "user-42" },
  });

  return React.createElement(
    "output",
    {
      "data-form-record-type": value.form.recordType,
      "data-submission-state": value.submissionState,
      "data-draft-banner": String(value.showDraftBanner),
      "data-handler-contract": String(
        typeof value.handleConfirmSubmit === "function" &&
          typeof value.handleGpxImport === "function" &&
          typeof value.handleResumeDraft === "function" &&
          typeof value.resetForm === "function",
      ),
    },
    value.form.associationName,
  );
}

function callCountryHandler(button: ReactTestInstance, countryCode: CountryCode) {
  const props: unknown = Reflect.get(button, "props");
  if (typeof props !== "object" || props === null) throw new Error("Country selection handler is not available.");
  const handler: unknown = Reflect.get(props, "onClick");
  if (typeof handler !== "function") throw new Error("Country selection handler is not available.");
  Reflect.apply(handler, undefined, [countryCode]);
}

function callSubmitHandler(button: ReactTestInstance) {
  const props: unknown = Reflect.get(button, "props");
  if (typeof props !== "object" || props === null) throw new Error("Submit handler is not available.");
  const handler: unknown = Reflect.get(props, "onClick");
  if (typeof handler !== "function") throw new Error("Submit handler is not available.");
  Reflect.apply(handler, undefined, []);
}

describe("useActionDeclarationForm public facade", () => {
  it("keeps the public form, state and handler contract usable on the server boundary", () => {
    const markup = renderToStaticMarkup(React.createElement(HookProbe));

    expect(markup).toContain('data-form-record-type="action"');
    expect(markup).toContain('data-submission-state="idle"');
    expect(markup).toContain('data-draft-banner="false"');
    expect(markup).toContain('data-handler-contract="true"');
    expect(markup).toContain("Action spontanée");
  });

  it("keeps QA preview read-only across storage and submission effects", async () => {
    const storage = {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    vi.stubGlobal("window", { localStorage: storage, sessionStorage: storage, setTimeout, clearTimeout });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    let latest: ReturnType<typeof useActionDeclarationForm> | null = null;
    function QaProbe() {
      const value = useActionDeclarationForm({
        actorNameOptions: ["Fixture QA"],
        defaultActorName: "Fixture QA",
        isAuthenticated: false,
        userMetadata: { userId: "synthetic-qa" },
        qaPreview: true,
      });
      React.useEffect(() => { latest = value; }, [value]);
      return null;
    }

    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(React.createElement(QaProbe)); });
    expect(latest).not.toBeNull();
    await act(async () => { await latest!.handleConfirmSubmit(); await latest!.retryActionMediaUploads(); });

    expect(storage.getItem).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    renderer.unmount();
    fetchSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it("keeps the selected action country in the form view-model", () => {
    const props = {
      actorNameOptions: ["Fixture QA"],
      defaultActorName: "Fixture QA",
      isAuthenticated: false,
      userMetadata: { userId: "synthetic-qa" },
      countryCode: "FR",
      qaPreview: true,
    } satisfies ActionDeclarationFormProps;
    function CountryProbe() {
      const state = useActionDeclarationForm(props);
      const viewModel = useActionDeclarationFormViewModel(props, state);
      return React.createElement("button", { onClick: viewModel.surface.onCountryCodeChange }, viewModel.surface.countryCode);
    }
    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(React.createElement(CountryProbe)); });
    expect(renderer.root.findByType("button").children).toEqual(["FR"]);
    act(() => { callCountryHandler(renderer.root.findByType("button"), "BE"); });
    expect(renderer.root.findByType("button").children).toEqual(["BE"]);
    renderer.unmount();
  });

  it("opens the restriction dialog when an unauthenticated visitor submits", () => {
    const props = {
      actorNameOptions: ["Fixture QA"],
      defaultActorName: "Fixture QA",
      isAuthenticated: false,
      userMetadata: { userId: "synthetic-qa" },
      countryCode: "FR",
      qaPreview: true,
    } satisfies ActionDeclarationFormProps;
    function RestrictionProbe() {
      const state = useActionDeclarationForm(props);
      const viewModel = useActionDeclarationFormViewModel(props, state);
      return React.createElement(
        "button",
        { onClick: viewModel.surface.onSubmit },
        String(viewModel.overlays.showRestrictionDialog),
      );
    }
    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(React.createElement(RestrictionProbe)); });
    expect(renderer.root.findByType("button").children).toEqual(["false"]);
    act(() => { callSubmitHandler(renderer.root.findByType("button")); });
    expect(renderer.root.findByType("button").children).toEqual(["true"]);
    renderer.unmount();
  });

  it("invalidates a successful local validation when a business field changes", () => {
    const form = createInitialFormState("Alex");
    Object.assign(form, {
      organizerType: "spontaneous",
      organizerAccounts: "user-42",
      associationName: "Action spontanée",
      actionDate: "2026-10-01",
      locationLabel: "Quai de test",
      departureLocationLabel: "Quai de test",
      routeTopology: "loop",
      volunteersCount: "1",
      childrenCount: "0",
      adultCount: "1",
      retiredCount: "0",
      wasteKg: "1",
      wasteRecyclablesKg: "1",
      wasteGlassKg: "0",
      wasteHouseholdKg: "0",
      durationMinutes: "60",
    });
    let latest!: {
      submission: ReturnType<typeof useActionDeclarationSubmission>;
      updateField: ReturnType<typeof useActionDeclarationFormUpdates>["updateField"];
    };
    let renderer!: ReactTestRenderer;
    function Harness({ onSnapshot }: { onSnapshot: (value: typeof latest) => void }) {
      const [currentForm, setForm] = React.useState(form);
      const [, setHasAttemptedSubmit] = React.useState(false);
      const payload = buildCreateActionPayload({
        form: currentForm,
        declarationMode: "complete",
        effectiveManualDrawingEnabled: false,
        drawingIsValid: false,
        manualDrawing: null,
        isEntrepriseMode: false,
        linkedEventId: undefined,
        userMetadata: { userId: "user-42" },
      });
      const submission = useActionDeclarationSubmission({
        form: currentForm,
        declarationMode: "complete",
        isAuthenticated: true,
        draftStorageReadError: false,
        initialActionId: null,
        loadedActionPhase: null,
        manualDrawingEnabled: false,
        manualDrawing: null,
        manualDrawingSource: null,
        drawingIsValid: false,
        effectiveRoutePreviewDrawing: null,
        routePreviewSource: null,
        hasValidDrawing: true,
        hasServerRouteInput: false,
        isCleanPlaceMode: false,
        payload,
        photoAssets: [],
        photoPreparationPending: false,
        visionEstimate: null,
        userMetadata: { userId: "user-42" },
        clearDraft: () => undefined,
        creationRequestId: "action-test",
        setLoadedActionPhase: () => undefined,
        setHasAttemptedSubmit,
      });
      const updates = useActionDeclarationFormUpdates({
        form: currentForm,
        setForm,
        manualDrawing: null,
        manualDrawingSource: null,
        persistedDrawing: null,
        setPersistedDrawing: () => undefined,
        setPersistedDrawingSource: () => undefined,
        setManualDrawingState: () => undefined,
        setManualDrawingSource: () => undefined,
        setGpxError: () => undefined,
        setHasAttemptedSubmit,
        invalidateValidation: submission.invalidateValidation,
        saveDraftIfAllowed: () => undefined,
        shouldSaveDraft: false,
        trackFormStart: () => undefined,
      });
      onSnapshot({ submission, updateField: updates.updateField });
      return null;
    }

    act(() => { renderer = create(React.createElement(Harness, { onSnapshot: (value) => { latest = value; } })); });
    let accepted = false;
    act(() => { accepted = latest.submission.validateBeforeConfirmation(); });

    expect(accepted).toBe(true);
    expect(latest.submission.validationStatus).toBe("validated");

    act(() => { latest.updateField("wasteKg", "2"); });

    expect(latest.submission.validationStatus).toBe("not_attempted");
    renderer.unmount();
  });

  it("resets submission feedback and geometry for a new declaration", () => {
    let latest!: ReturnType<typeof useActionDeclarationSubmission>;
    let renderer!: ReactTestRenderer;
    function Harness({ onSnapshot }: { onSnapshot: (value: ReturnType<typeof useActionDeclarationSubmission>) => void }) {
      const submission = useActionDeclarationSubmission({
        form: createInitialFormState("Alex"),
        declarationMode: "complete",
        isAuthenticated: true,
        draftStorageReadError: false,
        initialActionId: null,
        loadedActionPhase: null,
        manualDrawingEnabled: false,
        manualDrawing: null,
        manualDrawingSource: null,
        drawingIsValid: false,
        effectiveRoutePreviewDrawing: null,
        routePreviewSource: null,
        hasValidDrawing: true,
        hasServerRouteInput: false,
        isCleanPlaceMode: false,
        payload: {} as never,
        photoAssets: [],
        photoPreparationPending: false,
        visionEstimate: null,
        userMetadata: { userId: "user-42" },
        clearDraft: () => undefined,
        creationRequestId: "action-reset",
        setLoadedActionPhase: () => undefined,
        setHasAttemptedSubmit: () => undefined,
      });
      onSnapshot(submission);
      return null;
    }

    act(() => { renderer = create(React.createElement(Harness, { onSnapshot: (value) => { latest = value; } })); });
    act(() => { latest.resetSubmission(); });

    expect(latest.validationStatus).toBe("not_attempted");
    expect(latest.submissionState).toBe("idle");
    expect(latest.createdId).toBeNull();
    renderer.unmount();
  });
});
