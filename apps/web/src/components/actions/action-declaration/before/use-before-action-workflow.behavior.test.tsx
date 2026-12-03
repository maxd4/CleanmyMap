import { useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionEditorRecord } from "@/lib/actions/http";
import type { FormState } from "../model";
import { buildBeforeActionPayload, validateBeforeActionForm, type BeforeValidationField } from "./form-logic";
import { buildBeforeActionFallbackForm, buildBeforeActionInitialForm } from "./before-action-form-conversions";
import {
  persistBeforeAction,
  useBeforeActionFieldUpdates,
  useBeforeActionPublication,
  useBeforeActionSubmission,
} from "./use-before-action-workflow";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const createActionMock = vi.hoisted(() => vi.fn());
const updateActionMock = vi.hoisted(() => vi.fn());
const fetchActionByIdMock = vi.hoisted(() => vi.fn());
const publishActionMock = vi.hoisted(() => vi.fn());
const trackFunnelMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const saveDraftMock = vi.hoisted(() => vi.fn());
const clearDraftMock = vi.hoisted(() => vi.fn());
const loadDraftMock = vi.hoisted(() => vi.fn());
const resolveTimeZoneAtCoordinatesMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/actions/http", () => ({
  createAction: createActionMock,
  updateAction: updateActionMock,
  fetchActionById: fetchActionByIdMock,
  publishAction: publishActionMock,
}));
vi.mock("@/lib/analytics/funnel-client", () => ({ trackFunnel: trackFunnelMock }));
vi.mock("../draft-storage", () => ({
  saveDraft: saveDraftMock,
  clearDraft: clearDraftMock,
  loadDraftSnapshot: loadDraftMock,
}));
vi.mock("@/lib/route/route-action-handoff", () => ({ consumePlannerActionHandoff: vi.fn(() => null) }));
vi.mock("@/lib/weather/open-meteo-client", () => ({ resolveTimeZoneAtCoordinates: resolveTimeZoneAtCoordinatesMock }));
vi.mock("../action-address-autocomplete", () => ({
  ActionAddressAutocomplete: ({ onChange }: { onChange: (label: string, coordinates: { latitude: number; longitude: number }) => void }) => (
    <>
      <button type="button" onClick={() => onChange("Tour Eiffel, Paris", { latitude: 48.8584, longitude: 2.2945 })}>Choisir la Tour Eiffel</button>
      <button type="button" onClick={() => onChange("Gare de Lyon, Paris", { latitude: 48.8443, longitude: 2.373 })}>Choisir la Gare de Lyon</button>
    </>
  ),
}));

import { PlannedActionLocationSection } from "./planned-action-location-section";

function validForm(): FormState {
  return {
    ...buildBeforeActionFallbackForm(["Test"], "Test", "action"),
    actionTitle: "Collecte locale",
    actionDate: "2999-10-17",
    associationName: "Action spontanée",
    organizerType: "spontaneous",
    departureLocationLabel: "Parc central",
    locationLabel: "Parc central",
    meetingTime: "09:00",
    departureTime: "09:00",
    eventStartTime: "09:00",
    eventEndTime: "10:00",
    durationMinutes: "60",
    volunteersCount: "1",
  };
}

function stateSetter<T>(initial: T) {
  let value = initial;
  const setter = (next: T | ((current: T) => T)) => {
    value = typeof next === "function" ? (next as (current: T) => T)(value) : next;
  };
  return { get: () => value, setter };
}

describe("before-action workflow behavior", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    saveDraftMock.mockReturnValue("2026-10-01T10:00:00.000Z");
    loadDraftMock.mockReturnValue(null);
    createActionMock.mockResolvedValue({ id: "action-created" });
    updateActionMock.mockResolvedValue({ actionId: "action-existing" });
    fetchActionByIdMock.mockResolvedValue({
      id: "action-existing",
      actionPhase: "pre_action",
      status: "approved",
      publishedAt: "2999-10-01T10:00:00.000Z",
      preparationData: {},
    });
    publishActionMock.mockResolvedValue({ id: "action-existing", publishedAt: "2999-10-02T10:00:00.000Z" });
    resolveTimeZoneAtCoordinatesMock.mockReset().mockResolvedValue("Europe/Paris");
  });

  it("keeps selected coordinates and later edits through the real asynchronous timezone update and draft resume", async () => {
    let latest!: ReturnType<typeof useBeforeActionFieldUpdates>;
    let observedForm!: FormState;
    const timezoneResolvers = new Map<number, (value: string) => void>();
    resolveTimeZoneAtCoordinatesMock.mockImplementation((latitude: number) => new Promise((resolve) => { timezoneResolvers.set(latitude, resolve); }));
    function Harness() {
      const [form, setForm] = useState(validForm());
      observedForm = form;
      latest = useBeforeActionFieldUpdates({
        form,
        creationRequestId: "creation-geocoded-location",
        submissionState: "idle",
        persistenceStatus: "clean",
        isAuthenticated: false,
        setForm,
        setPersistenceStatus: () => undefined,
        setSubmissionState: () => undefined,
        setErrorMessage: () => undefined,
        setValidationIssues: () => undefined,
        setValidationIssueFields: () => undefined,
      });
      return <PlannedActionLocationSection form={form} updateField={latest.updateField} updateFields={latest.updateFields} hasAttemptedSubmit={false} validationIssueFields={[]} />;
    }

    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(<Harness />); });
    const selectPlace = (name: string) => renderer.root.findAllByType("button").find((button) => button.children.includes(name));
    expect(selectPlace("Choisir la Tour Eiffel")).toBeDefined();
    await act(async () => { selectPlace("Choisir la Tour Eiffel")!.props.onClick(); });
    expect(observedForm).toMatchObject({
      departureLocationLabel: "Tour Eiffel, Paris",
      locationLabel: "Tour Eiffel, Paris",
      latitude: "48.8584",
      longitude: "2.2945",
      actionTimezone: "",
    });
    expect(resolveTimeZoneAtCoordinatesMock).toHaveBeenNthCalledWith(1, 48.8584, 2.2945);

    await act(async () => { selectPlace("Choisir la Gare de Lyon")!.props.onClick(); });
    expect(observedForm).toMatchObject({ departureLocationLabel: "Gare de Lyon, Paris", latitude: "48.8443", longitude: "2.373", actionTimezone: "" });

    // This callback is captured by the rendered location section before the
    // state updates; after a user edit it must still merge against latest form.
    await act(async () => { latest.updateFields({ actionTitle: "Titre modifié pendant la recherche" }); });
    await act(async () => { timezoneResolvers.get(48.8584)?.("Europe/Madrid"); await Promise.resolve(); });
    expect(observedForm.actionTimezone).toBe("");
    await act(async () => { timezoneResolvers.get(48.8443)?.("Europe/Paris"); await Promise.resolve(); });

    expect(observedForm).toMatchObject({
      departureLocationLabel: "Gare de Lyon, Paris",
      latitude: "48.8443",
      longitude: "2.373",
      actionTitle: "Titre modifié pendant la recherche",
      actionTimezone: "Europe/Paris",
    });
    expect(saveDraftMock.mock.lastCall?.[0]).toMatchObject({ latitude: "48.8443", longitude: "2.373", actionTimezone: "Europe/Paris" });
    loadDraftMock.mockReturnValueOnce({ form: observedForm });
    expect(buildBeforeActionInitialForm(["Test"], "Test", "action")).toMatchObject({
      latitude: "48.8443",
      longitude: "2.373",
      departureLocationLabel: "Gare de Lyon, Paris",
      actionTimezone: "Europe/Paris",
    });
    renderer.unmount();
  });

  it("uses the plain create path when no idempotency key is available and accepts both response id shapes", async () => {
    const create = vi.fn().mockResolvedValue({ actionId: "created-from-action-id" });
    const update = vi.fn();
    await expect(persistBeforeAction(null, { actionTitle: "new" } as never, { create, update }))
      .resolves.toEqual({ actionId: "created-from-action-id", created: true });
    expect(create).toHaveBeenCalledWith({ actionTitle: "new" });
    expect(update).not.toHaveBeenCalled();
  });

  it("normalizes route updates, clears a previous validation error and preserves a read-error status", async () => {
    let latest!: ReturnType<typeof useBeforeActionFieldUpdates>;
    let observedForm!: FormState;
    let observedSubmissionState = "error";
    let observedPersistenceStatus = "read-error";
    let observedError: string | null = "validation";
    let observedIssues: string[] = ["invalid"];
    function Harness() {
      const [form, setForm] = useState(validForm());
      const [submissionState, setSubmissionState] = useState<"idle" | "pending" | "success" | "error">("error");
      const [persistenceStatus, setPersistenceStatus] = useState<"clean" | "local" | "account" | "unsaved" | "read-error" | "error">("read-error");
      const [errorMessage, setErrorMessage] = useState<string | null>("validation");
      const [validationIssues, setValidationIssues] = useState(["invalid"]);
      const [, setValidationIssueFields] = useState<BeforeValidationField[]>(["actionTitle"]);
      observedForm = form;
      observedSubmissionState = submissionState;
      observedPersistenceStatus = persistenceStatus;
      observedError = errorMessage;
      observedIssues = validationIssues;
      latest = useBeforeActionFieldUpdates({
        form,
        draftActionId: "action-existing",
        creationRequestId: "creation-1",
        linkedEventId: "event-1",
        submissionState,
        persistenceStatus,
        isAuthenticated: true,
        setForm,
        setPersistenceStatus,
        setSubmissionState,
        setErrorMessage,
        setValidationIssues,
        setValidationIssueFields,
      });
      return null;
    }

    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(<Harness />); });
    await act(async () => {
      latest.updateFields({ routeStyle: "direct", routeTopology: "loop", arrivalLocationLabel: "Should clear" });
    });

    expect(saveDraftMock).toHaveBeenCalled();
    expect(observedForm.routeStyle).toBe("souple");
    expect(observedForm.arrivalLocationLabel).toBe("");
    expect(observedSubmissionState).toBe("idle");
    expect(observedPersistenceStatus).toBe("read-error");
    expect(observedError).toBeNull();
    expect(observedIssues).toEqual([]);
    renderer.unmount();
  });

  it("preserves every typed character and trailing space in text fields and local drafts", async () => {
    let latest!: ReturnType<typeof useBeforeActionFieldUpdates>;
    let observedForm!: FormState;
    function Harness() {
      const [form, setForm] = useState(validForm());
      observedForm = form;
      latest = useBeforeActionFieldUpdates({
        form,
        creationRequestId: "creation-typing",
        submissionState: "idle",
        persistenceStatus: "clean",
        isAuthenticated: false,
        setForm,
        setPersistenceStatus: () => undefined,
        setSubmissionState: () => undefined,
        setErrorMessage: () => undefined,
        setValidationIssues: () => undefined,
        setValidationIssueFields: () => undefined,
      });
      return null;
    }

    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(<Harness />); });
    const cases = [
      ["actionTitle", "Mon titre "],
      ["shortDescription", "Description courte "],
      ["departureLocationLabel", "12 rue des Fleurs "],
      ["organizerName", "Association locale "],
    ] as const;
    for (const [field, text] of cases) {
      let typed = "";
      for (const character of text) {
        typed += character;
        await act(async () => { latest.updateField(field, typed); });
        expect(observedForm[field]).toBe(typed);
        expect(saveDraftMock.mock.lastCall?.[0][field]).toBe(typed);
      }
    }
    renderer.unmount();
  });

  it("keeps incomplete co-organizers through real workflow updates, draft resume and submit validation", async () => {
    let latest!: ReturnType<typeof useBeforeActionFieldUpdates>;
    let observedForm!: FormState;
    function Harness() {
      const [form, setForm] = useState<FormState>({
        ...validForm(),
        volunteersCount: "10",
        organizationalRelations: { independentExpectedParticipants: 2 },
      });
      observedForm = form;
      latest = useBeforeActionFieldUpdates({
        form,
        creationRequestId: "creation-structures",
        submissionState: "idle",
        persistenceStatus: "clean",
        isAuthenticated: false,
        setForm,
        setPersistenceStatus: () => undefined,
        setSubmissionState: () => undefined,
        setErrorMessage: () => undefined,
        setValidationIssues: () => undefined,
        setValidationIssueFields: () => undefined,
      });
      return null;
    }

    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(<Harness />); });
    const newStructure = {
      structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e",
      organizerType: "association" as const,
      organizerId: null,
      name: "",
      expectedParticipants: 0,
    };
    await act(async () => latest.updateFields({
      organizationalRelations: { ...observedForm.organizationalRelations, coorganizers: [newStructure] },
    }));
    expect(observedForm.organizationalRelations?.coorganizers).toEqual([newStructure]);
    expect(saveDraftMock.mock.lastCall?.[0].organizationalRelations.coorganizers).toEqual([newStructure]);
    expect(validateBeforeActionForm(observedForm).map((issue) => issue.message)).toContain(
      "Renseignez le nom de chaque structure coorganisatrice ou supprimez sa ligne avant l'enregistrement.",
    );

    const completed = { ...newStructure, name: "Association coorganisatrice" };
    await act(async () => latest.updateFields({
      organizationalRelations: { ...observedForm.organizationalRelations, coorganizers: [completed] },
    }));
    expect(validateBeforeActionForm(observedForm)).toEqual([]);
    expect(observedForm.volunteersCount).toBe("10");
    const payload = buildBeforeActionPayload({ form: observedForm, userMetadata: { userId: "user-1" } });
    expect(payload.volunteersCount).toBe(10);
    expect(payload.preparationData?.volunteersExpected).toBe(10);

    await act(async () => latest.updateFields({
      organizationalRelations: { ...observedForm.organizationalRelations, coorganizers: [] },
    }));
    expect(observedForm.organizationalRelations?.coorganizers ?? []).toEqual([]);
    renderer.unmount();

    const resumedDraft = {
      ...validForm(),
      organizationalRelations: { coorganizers: [newStructure] },
    };
    loadDraftMock.mockReturnValueOnce({ form: resumedDraft } as never);
    const resumed = buildBeforeActionInitialForm(["Test"], "Test", "action");
    expect(resumed.organizationalRelations?.coorganizers).toEqual([newStructure]);
  });

  it("preserves referenced organizer changes across type switches and keeps typed spaces", async () => {
    let latest!: ReturnType<typeof useBeforeActionFieldUpdates>;
    let observedForm!: FormState;
    function Harness() {
      const [form, setForm] = useState(validForm());
      observedForm = form;
      latest = useBeforeActionFieldUpdates({
        form,
        creationRequestId: "creation-organizer",
        submissionState: "idle",
        persistenceStatus: "clean",
        isAuthenticated: false,
        setForm,
        setPersistenceStatus: () => undefined,
        setSubmissionState: () => undefined,
        setErrorMessage: () => undefined,
        setValidationIssues: () => undefined,
        setValidationIssueFields: () => undefined,
      });
      return null;
    }
    let renderer!: ReactTestRenderer;
    act(() => { renderer = create(<Harness />); });
    await act(async () => latest.updateFields({ organizerType: "association" }));
    await act(async () => latest.updateFields({
      organizerId: "org-referenced",
      organizerName: "Organisation vérifiée",
      organizerReferenceStatus: "referenced",
    }));
    expect(observedForm.associationName).toBe("Organisation vérifiée");
    await act(async () => latest.updateFields({ organizerType: "spontaneous" }));
    expect(observedForm.organizerId).toBeNull();
    await act(async () => latest.updateFields({ organizerType: "association" }));
    expect(observedForm.organizerId).toBe("org-referenced");
    expect(observedForm.organizerName).toBe("Organisation vérifiée");
    expect(observedForm.organizerReferenceStatus).toBe("referenced");
    await act(async () => latest.updateField("organizerName", "Organisation saisie "));
    expect(observedForm.organizerName).toBe("Organisation saisie ");
    renderer.unmount();
  });

  it("keeps the pending submission lock, reports validation and recovers from a persistence error", async () => {
    const setters = {
      submission: stateSetter<"idle" | "pending" | "success" | "error">("idle"),
      persistence: stateSetter<"clean" | "local" | "account" | "unsaved" | "read-error" | "error">("clean"),
      error: stateSetter<string | null>(null),
      issues: stateSetter<string[]>([]),
      fields: stateSetter<BeforeValidationField[]>([]),
      id: stateSetter<string | null>(null),
      published: stateSetter<ActionEditorRecord | null>(null),
      publishedAt: stateSetter<string | null>(null),
    };
    const submit = useBeforeActionSubmission({
      form: { ...validForm(), actionTitle: "" },
      submissionState: "idle",
      actionId: null,
      creationRequestId: "creation-1",
      userMetadata: { userId: "user-1" },
      isAuthenticated: false,
      persistenceStatus: "clean",
      setSubmissionState: setters.submission.setter,
      setPersistenceStatus: setters.persistence.setter,
      setErrorMessage: setters.error.setter,
      setValidationIssues: setters.issues.setter,
      setValidationIssueFields: setters.fields.setter,
      setCreatedId: setters.id.setter,
      setPublishedAction: setters.published.setter,
      setPublishedAt: setters.publishedAt.setter,
    });
    await submit();
    expect(createActionMock).not.toHaveBeenCalled();
    expect(setters.submission.get()).toBe("error");
    expect(setters.issues.get().length).toBeGreaterThan(0);

    const locked = useBeforeActionSubmission({
      form: validForm(),
      submissionState: "pending",
      actionId: null,
      creationRequestId: "creation-1",
      userMetadata: { userId: "user-1" },
      isAuthenticated: true,
      persistenceStatus: "clean",
      ...{
        setSubmissionState: vi.fn(), setPersistenceStatus: vi.fn(), setErrorMessage: vi.fn(),
        setValidationIssues: vi.fn(), setValidationIssueFields: vi.fn(), setCreatedId: vi.fn(),
        setPublishedAction: vi.fn(), setPublishedAt: vi.fn(),
      },
    });
    await locked();
    expect(createActionMock).not.toHaveBeenCalled();

    createActionMock.mockRejectedValueOnce(new Error("write failed"));
    const failing = useBeforeActionSubmission({
      form: validForm(), submissionState: "idle", actionId: null, creationRequestId: null,
      userMetadata: { userId: "user-1" }, isAuthenticated: true, persistenceStatus: "clean",
      setSubmissionState: setters.submission.setter, setPersistenceStatus: setters.persistence.setter,
      setErrorMessage: setters.error.setter, setValidationIssues: setters.issues.setter,
      setValidationIssueFields: setters.fields.setter, setCreatedId: setters.id.setter,
      setPublishedAction: setters.published.setter, setPublishedAt: setters.publishedAt.setter,
    });
    await failing();
    expect(setters.submission.get()).toBe("error");
    expect(setters.persistence.get()).toBe("error");
    expect(setters.error.get()).toBe("write failed");
  });

  it("persists a new action, clears its draft and reports the canonical success", async () => {
    const setters = {
      submission: stateSetter<"idle" | "pending" | "success" | "error">("idle"),
      persistence: stateSetter<"clean" | "local" | "account" | "unsaved" | "read-error" | "error">("clean"),
      error: stateSetter<string | null>("old error"), issues: stateSetter<string[]>(["old"]), fields: stateSetter<BeforeValidationField[]>(["actionTitle"]),
      id: stateSetter<string | null>(null), published: stateSetter<ActionEditorRecord | null>(null), publishedAt: stateSetter<string | null>(null),
    };
    const onPersisted = vi.fn();
    const submit = useBeforeActionSubmission({
      form: { ...validForm(), actionTitle: "Collecte locale ", shortDescription: "Description courte ", departureLocationLabel: "Parc central " }, submissionState: "idle", actionId: null, creationRequestId: "creation-1",
      linkedEventId: "event-1", userMetadata: { userId: "user-1" }, isAuthenticated: true, persistenceStatus: "local",
      setSubmissionState: setters.submission.setter, setPersistenceStatus: setters.persistence.setter, setErrorMessage: setters.error.setter,
      setValidationIssues: setters.issues.setter, setValidationIssueFields: setters.fields.setter, setCreatedId: setters.id.setter,
      setPublishedAction: setters.published.setter, setPublishedAt: setters.publishedAt.setter, onActionPersisted: onPersisted,
    });
    await submit();
    expect(createActionMock).toHaveBeenCalledWith(expect.anything(), { idempotencyKey: "creation-1" });
    expect(createActionMock.mock.calls[0]?.[0]).toEqual(expect.objectContaining({
      preparationData: expect.objectContaining({
        actionTitle: "Collecte locale",
        shortDescription: "Description courte",
        pointDeRendezVous: "Parc central",
      }),
    }));
    expect(onPersisted).toHaveBeenCalledWith("action-created");
    expect(setters.id.get()).toBe("action-created");
    expect(setters.submission.get()).toBe("success");
    expect(setters.persistence.get()).toBe("account");
    expect(clearDraftMock).toHaveBeenCalledWith(null);
    expect(trackFunnelMock).toHaveBeenCalledWith("submit_success", "quick", expect.objectContaining({ createdId: "action-created" }));
  });

  it("keeps the organization and site context in the canonical action creation payload", async () => {
    const setters = {
      submission: stateSetter<"idle" | "pending" | "success" | "error">("idle"),
      persistence: stateSetter<"clean" | "local" | "account" | "unsaved" | "read-error" | "error">("clean"),
      error: stateSetter<string | null>(null), issues: stateSetter<string[]>([]), fields: stateSetter<BeforeValidationField[]>([]),
      id: stateSetter<string | null>(null), published: stateSetter<ActionEditorRecord | null>(null), publishedAt: stateSetter<string | null>(null),
    };
    const organizationLink = { organizationId: "org-42", siteId: "site-7" };
    const submit = useBeforeActionSubmission({
      form: validForm(), submissionState: "idle", actionId: null, creationRequestId: "enterprise-create-1",
      organizationLink, userMetadata: { userId: "user-1" }, isAuthenticated: true, persistenceStatus: "clean",
      setSubmissionState: setters.submission.setter, setPersistenceStatus: setters.persistence.setter, setErrorMessage: setters.error.setter,
      setValidationIssues: setters.issues.setter, setValidationIssueFields: setters.fields.setter, setCreatedId: setters.id.setter,
      setPublishedAction: setters.published.setter, setPublishedAt: setters.publishedAt.setter,
    });
    await submit();
    expect(createActionMock).toHaveBeenCalledWith(expect.objectContaining({ organizationLink }), { idempotencyKey: "enterprise-create-1" });
    expect(setters.submission.get()).toBe("success");
  });

  it("cancels the publication dialog without publishing", () => {
    const formState = stateSetter(validForm());
    const publishedState = stateSetter<ActionEditorRecord | null>(null);
    const createdState = stateSetter<string | null>("action-existing");
    const publishedAtState = stateSetter<string | null>(null);
    const publicationState = stateSetter<"idle" | "pending" | "success" | "error">("idle");
    const publicationError = stateSetter<string | null>(null);
    const confirmation = stateSetter(false);
    const workflow = useBeforeActionPublication({
      createdId: createdState.get(), publishedAt: publishedAtState.get(), publicationState: publicationState.get(),
      setForm: formState.setter, setPublishedAction: publishedState.setter, setCreatedId: createdState.setter,
      setPublishedAt: publishedAtState.setter, setPublicationState: publicationState.setter, setPublicationError: publicationError.setter,
      setPublicationConfirmationOpen: confirmation.setter,
    });
    workflow.requestPublish();
    expect(confirmation.get()).toBe(true);
    workflow.cancelPublication();
    expect(confirmation.get()).toBe(false);
    expect(publishActionMock).not.toHaveBeenCalled();
    expect(publicationState.get()).toBe("idle");
    expect(publishedAtState.get()).toBeNull();
  });

  it("requires a newly opened confirmation before publishing and handles mismatch and provider failures", async () => {
    const formState = stateSetter(validForm());
    const publishedState = stateSetter<ActionEditorRecord | null>(null);
    const createdState = stateSetter<string | null>("action-existing");
    const publishedAtState = stateSetter<string | null>(null);
    const publicationState = stateSetter<"idle" | "pending" | "success" | "error">("idle");
    const publicationError = stateSetter<string | null>(null);
    const confirmation = stateSetter(false);
    const workflow = useBeforeActionPublication({
      createdId: createdState.get(), publishedAt: publishedAtState.get(), publicationState: publicationState.get(),
      setForm: formState.setter, setPublishedAction: publishedState.setter, setCreatedId: createdState.setter,
      setPublishedAt: publishedAtState.setter, setPublicationState: publicationState.setter, setPublicationError: publicationError.setter,
      setPublicationConfirmationOpen: confirmation.setter,
    });
    workflow.requestPublish();
    expect(confirmation.get()).toBe(true);
    await workflow.confirmPublish();
    expect(confirmation.get()).toBe(false);
    expect(publishActionMock).toHaveBeenCalledWith("action-existing");
    expect(fetchActionByIdMock).toHaveBeenCalledWith("action-existing");
    expect(publicationState.get()).toBe("success");
    expect(publishedAtState.get()).toBe("2999-10-01T10:00:00.000Z");

    publishActionMock.mockResolvedValueOnce({ id: "different-action", publishedAt: null });
    const mismatch = useBeforeActionPublication({
      createdId: "action-existing", publishedAt: null, publicationState: "idle", setForm: vi.fn(), setPublishedAction: vi.fn(),
      setCreatedId: vi.fn(), setPublishedAt: vi.fn(), setPublicationState: publicationState.setter,
      setPublicationError: publicationError.setter, setPublicationConfirmationOpen: confirmation.setter,
    });
    await mismatch.confirmPublish();
    expect(publicationState.get()).toBe("error");
    expect(publicationError.get()).toContain("différente");

    publishActionMock.mockRejectedValueOnce(new Error("publication failed"));
    const failure = useBeforeActionPublication({
      createdId: "action-existing", publishedAt: null, publicationState: "idle", setForm: vi.fn(), setPublishedAction: vi.fn(),
      setCreatedId: vi.fn(), setPublishedAt: vi.fn(), setPublicationState: publicationState.setter,
      setPublicationError: publicationError.setter, setPublicationConfirmationOpen: confirmation.setter,
    });
    await failure.confirmPublish();
    expect(publicationError.get()).toBe("publication failed");
  });
});
