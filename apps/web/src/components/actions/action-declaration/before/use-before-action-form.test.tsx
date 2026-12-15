import { StrictMode, useEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionDuplicatePrefill } from "@/lib/actions/action-duplication";
import type { FormState } from "../model";
import { useBeforeActionForm } from "./use-before-action-form";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const fetchActionDuplicatePrefillMock = vi.hoisted(() => vi.fn());
const createActionMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/actions/http", () => ({ createAction: createActionMock, updateAction: vi.fn() }));

vi.mock("@/lib/actions/http-action-editor", () => ({
  fetchActionDuplicatePrefill: fetchActionDuplicatePrefillMock,
}));

const duplicatePrefill = {
  title: "Action distante",
  shortDescription: "Description distante",
  locationLabel: "Parc distant",
  communeZoneLabel: "Paris",
  meetingPoint: "Entrée nord",
  departureLocationLabel: "Entrée nord",
  midRouteLocationLabel: "",
  arrivalLocationLabel: "",
  latitude: 48.8,
  longitude: 2.3,
  arrivalCoordinates: null,
  midRouteCoordinates: null,
  interventionMode: { mode: "fixed_area", version: "intervention-mode-v1" },
  routeTopology: undefined,
  routeTargetDistanceKm: null,
  routeTargetDistanceSource: undefined,
  plannedObjective: "nettoyage",
  placeType: "parc",
  estimatedDifficulty: "facile",
  accessibility: "Accès plat",
  accessibilityStatus: "conditions_reported",
  safetyInstructions: "Rester en binôme",
  recommendedMaterials: "Gants",
  materialsProvided: "Sacs",
  suggestedMaterials: ["gloves"],
  participantMessage: "Rendez-vous visible",
  logisticsNotes: "Note logistique",
  expectedWasteCategories: ["plastic"],
  operationalRoute: null,
  routeCalibrationContext: null,
  organizerType: "association",
  organizerId: "org-1",
  organizerName: "Association",
  associationName: "Association",
} as unknown as ActionDuplicatePrefill;

type HookResult = ReturnType<typeof useBeforeActionForm>;

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

function createHookCapture() {
  const latest: { current: HookResult | null } = { current: null };
  return {
    latest,
    onReady: (result: HookResult) => { latest.current = result; },
  };
}

function HookHarness({
  duplicateFromActionId,
  organizationLink,
  isAuthenticated = false,
  onPassToComplete = vi.fn(),
  onFormChange,
  onReady,
}: {
  duplicateFromActionId?: string | null;
  organizationLink?: { organizationId: string; siteId: string | null; organizationName?: string } | null;
  isAuthenticated?: boolean;
  onPassToComplete?: (actionId: string) => void | Promise<void>;
  onFormChange: (form: FormState) => void;
  onReady: (result: HookResult) => void;
}) {
  const result = useBeforeActionForm({
    actorNameOptions: ["Test"],
    defaultActorName: "Test",
    isAuthenticated,
    userMetadata: { userId: "user-1" },
    duplicateFromActionId,
    organizationLink,
    onFormChange,
    onPassToComplete,
  });
  useEffect(() => onReady(result), [onReady, result]);
  return null;
}

function renderHarness(
  duplicateFromActionId: string | null,
  onFormChange: (form: FormState) => void,
  onReady: (result: HookResult) => void,
  options: { organizationLink?: { organizationId: string; siteId: string | null; organizationName?: string } | null; isAuthenticated?: boolean; onPassToComplete?: (actionId: string) => void | Promise<void> } = {},
): ReactTestRenderer {
  return create(
    <StrictMode>
      <HookHarness duplicateFromActionId={duplicateFromActionId} {...options} onFormChange={onFormChange} onReady={onReady} />
    </StrictMode>,
  );
}

async function updateHarness(
  renderer: ReactTestRenderer,
  duplicateFromActionId: string,
  onFormChange: (form: FormState) => void,
  onReady: (result: HookResult) => void,
): Promise<void> {
  await act(async () => {
    renderer.update(
      <StrictMode>
        <HookHarness duplicateFromActionId={duplicateFromActionId} onFormChange={onFormChange} onReady={onReady} />
      </StrictMode>,
    );
  });
}

async function mountHarness(
  duplicateFromActionId: string | null,
  onFormChange: (form: FormState) => void,
  onReady: (result: HookResult) => void,
  options: { organizationLink?: { organizationId: string; siteId: string | null; organizationName?: string } | null; isAuthenticated?: boolean; onPassToComplete?: (actionId: string) => void | Promise<void> } = {},
): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = renderHarness(duplicateFromActionId, onFormChange, onReady, options);
  });
  return renderer;
}

describe("useBeforeActionForm duplicate hydration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createActionMock.mockResolvedValue({ id: "enterprise-created" });
  });

  it("submits the embedded organization/site context with the canonical action", async () => {
    const capture = createHookCapture();
    const onFormChange = vi.fn();
    const onPassToComplete = vi.fn();
    const organizationLink = { organizationId: "org-42", siteId: "site-7" };
    const renderer = await mountHarness(null, onFormChange, capture.onReady, { organizationLink, isAuthenticated: true, onPassToComplete });
    await act(async () => {
      capture.latest.current?.updateFields({
        actionTitle: "Collecte intégrée", actionDate: "2999-10-17", associationName: "Action spontanée",
        organizerType: "spontaneous", departureLocationLabel: "Parc central", locationLabel: "Parc central",
        meetingTime: "09:00", departureTime: "09:00", eventStartTime: "09:00", eventEndTime: "10:00",
        durationMinutes: "60", volunteersCount: "1",
      });
    });
    await act(async () => { await capture.latest.current?.handleSubmit(); });
    expect(createActionMock).toHaveBeenCalledWith(expect.objectContaining({ organizationLink }), { idempotencyKey: expect.any(String) });
    await act(async () => { capture.latest.current?.onContinueComplete(); });
    expect(onPassToComplete).toHaveBeenCalledWith("enterprise-created");
    await act(async () => renderer.unmount());
  });

  it("prefills the verified organization identity for an embedded collection", async () => {
    const capture = createHookCapture();
    const renderer = await mountHarness(null, vi.fn(), capture.onReady, {
      organizationLink: { organizationId: "org-42", siteId: "site-7", organizationName: "Entreprise Alpha" },
    });
    expect(capture.latest.current?.form).toMatchObject({
      organizerType: "company",
      organizerName: "Entreprise Alpha",
      associationName: "Entreprise Alpha",
    });
    await act(async () => renderer.unmount());
  });

  it("loads one source once under Strict Mode and preserves a concurrent local edit", async () => {
    const prefillRequest = createDeferred<ActionDuplicatePrefill>();
    fetchActionDuplicatePrefillMock.mockReturnValue(prefillRequest.promise);
    const onFormChange = vi.fn();
    const changedOnFormChange = vi.fn();
    const capture = createHookCapture();
    const renderer = await mountHarness("source-a", onFormChange, capture.onReady);
    expect(fetchActionDuplicatePrefillMock).toHaveBeenCalledTimes(1);

    await updateHarness(renderer, "source-a", changedOnFormChange, capture.onReady);
    await act(async () => {
      capture.latest.current?.updateField("actionTitle", "Saisie locale");
    });
    expect(fetchActionDuplicatePrefillMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      prefillRequest.resolve(duplicatePrefill);
    });

    expect(capture.latest.current?.form.actionTitle).toBe("Saisie locale");
    expect(capture.latest.current?.form.communeZoneLabel).toBe("Paris");
    expect(capture.latest.current?.form.departureLocationLabel).toBe("Entrée nord");
    expect(changedOnFormChange).toHaveBeenLastCalledWith(expect.objectContaining({ actionTitle: "Saisie locale" }));
  });

  it("keeps edited dates and locations when a delayed duplicate response arrives", async () => {
    const request = createDeferred<ActionDuplicatePrefill>();
    fetchActionDuplicatePrefillMock.mockReturnValue(request.promise);
    const capture = createHookCapture();
    const renderer = await mountHarness("source-a", vi.fn(), capture.onReady);
    try {
      await act(async () => {
        capture.latest.current?.updateFields({ actionDate: "2030-06-12", departureLocationLabel: "Site local", locationLabel: "Site local", latitude: "48.85", longitude: "2.35" });
      });
      await act(async () => { request.resolve(duplicatePrefill); });
      expect(capture.latest.current?.form).toMatchObject({
        actionDate: "2030-06-12", departureLocationLabel: "Site local", locationLabel: "Site local", latitude: "48.85", longitude: "2.35",
      });
    } finally { await act(async () => renderer.unmount()); }
  });

  it("ignores a late response from the previous duplicate source", async () => {
    const requestA = createDeferred<ActionDuplicatePrefill>();
    const requestB = createDeferred<ActionDuplicatePrefill>();
    fetchActionDuplicatePrefillMock
      .mockReturnValueOnce(requestA.promise)
      .mockReturnValueOnce(requestB.promise);
    const onFormChange = vi.fn();
    const capture = createHookCapture();
    const renderer = await mountHarness("source-a", onFormChange, capture.onReady);
    await updateHarness(renderer, "source-b", onFormChange, capture.onReady);
    await act(async () => {
      requestA.resolve(duplicatePrefill);
    });
    expect(fetchActionDuplicatePrefillMock).toHaveBeenCalledTimes(2);
    expect(capture.latest.current?.form.actionTitle).not.toBe("Action distante");

    await act(async () => {
      requestB.resolve({ ...duplicatePrefill, title: "Action B" });
    });
    expect(capture.latest.current?.form.actionTitle).toBe("Action B");
  });
});
