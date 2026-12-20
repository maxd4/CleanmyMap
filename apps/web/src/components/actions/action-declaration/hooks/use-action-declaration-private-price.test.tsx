import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionEditorRecord } from "@/lib/actions/http";
import { collectionDraftToDeclaration, toPrivatePricePayload } from "../collection-draft";
import { buildCreateActionPayload } from "../payload";
import { useActionDeclarationFormLifecycle } from "./use-action-declaration-form-lifecycle";
import { useActionDeclarationSubmission } from "./use-action-declaration-submission";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  fetchAction: vi.fn(),
  updateAction: vi.fn(),
  createAction: vi.fn(),
  trackFunnel: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/actions/http", () => ({
  fetchActionById: mocks.fetchAction,
  updateAction: mocks.updateAction,
  createAction: mocks.createAction,
}));
vi.mock("@/lib/analytics/funnel-client", () => ({ trackFunnel: mocks.trackFunnel }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function action(id: string): ActionEditorRecord {
  return {
    id, createdAt: "2026-09-27T10:00:00.000Z", status: "approved",
    actionPhase: "post_action_complete", preparationData: null, createdByClerkId: "user-1",
    actorName: "Alex", actionDate: "2026-09-27", locationLabel: "Parc central",
    latitude: 48.85, longitude: 2.35, wasteKg: 3, cigaretteButts: 120,
    volunteersCount: 1, durationMinutes: 60, notes: "Notes publiques",
    submissionMode: "complete", associationName: "Collectif", groupJoinEnabled: false,
    participantAccounts: [], placeType: "parc",
    departureLocationLabel: "Parc central", arrivalLocationLabel: null,
    routeStyle: "souple", routeAdjustmentMessage: null,
    wasteBreakdown: {
      collectionDeclaration: {
        version: 1, mode: "simple", simpleKg: { recyclablesKg: 3, glassKg: 0, householdWasteKg: 0 },
        detailedKg: {}, remainderKg: null, specialKg: null,
        wasteRouting: { status: "unknown", destination: "unknown", destinationName: null, treatment: "unknown", verificationReference: null },
        buttsRouting: { status: "unknown", destination: "unknown", destinationName: null, treatment: "unknown", verificationReference: null },
      },
    },
  };
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

const names = ["Alex"];
let latest: ReturnType<typeof useActionDeclarationFormLifecycle>;
let submission: ReturnType<typeof useActionDeclarationSubmission>;
let root: ReactTestRenderer | undefined;
let actions: ReturnType<typeof deferred<ActionEditorRecord>>[];
let prices: ReturnType<typeof deferred<Response>>[];
const fetchMock = vi.fn();

function Harness({ id }: { id: string | null }) {
  const lifecycle = useActionDeclarationFormLifecycle({
    defaultActorName: "Alex", actorNameOptions: names, userId: "user-1",
    initialActionId: id, initialRecordType: "action", qaPreview: true,
  });
  const payload = buildCreateActionPayload({
    form: lifecycle.form, declarationMode: "complete", effectiveManualDrawingEnabled: false,
    drawingIsValid: false, manualDrawing: null, isEntrepriseMode: false,
  });
  const currentSubmission = useActionDeclarationSubmission({
    form: lifecycle.form, declarationMode: "complete", isAuthenticated: true,
    draftStorageReadError: false, initialActionId: id, loadedActionPhase: lifecycle.hydration.loadedActionPhase,
    manualDrawingEnabled: false, manualDrawing: null, manualDrawingSource: null,
    drawingIsValid: false, effectiveRoutePreviewDrawing: null, hasValidDrawing: true,
    hasServerRouteInput: false, isCleanPlaceMode: false, payload,
    photoAssets: [], visionEstimate: null, userMetadata: { userId: "user-1" },
    clearDraft: vi.fn(), creationRequestId: null,
    setLoadedActionPhase: lifecycle.hydration.setLoadedActionPhase,
    setHasAttemptedSubmit: lifecycle.setHasAttemptedSubmit,
  });
  useEffect(() => {
    latest = lifecycle;
    submission = currentSubmission;
  });
  return null;
}

function mount(id = "a") {
  act(() => { root = create(<Harness id={id} />); });
}
async function settle(resolve: () => void) {
  await act(async () => { resolve(); await Promise.resolve(); });
}
function price() { return latest.form.collectionDeclaration?.privatePrice; }
function editPrice(euros: string) {
  act(() => latest.setForm(current => {
    const collection = current.collectionDeclaration;
    return collection ? { ...current, collectionDeclaration: {
      ...collection, privatePrice: { status: "paid", euros, changed: true },
    } } : current;
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  actions = []; prices = [];
  mocks.fetchAction.mockImplementation(() => {
    const request = deferred<ActionEditorRecord>(); actions.push(request); return request.promise;
  });
  fetchMock.mockImplementation(() => {
    const request = deferred<Response>(); prices.push(request); return request.promise;
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  if (root) act(() => root?.unmount());
  root = undefined;
  vi.unstubAllGlobals();
});

describe("private collection price hydration", () => {
  it.each(["price-first", "action-first"] as const)("preserves the price with %s", async order => {
    mount();
    const resolvePrice = () => prices[0]!.resolve(response({ status: "paid", amountCents: 1250 }));
    const resolveAction = () => actions[0]!.resolve(action("a"));
    await settle(order === "price-first" ? resolvePrice : resolveAction);
    if (order === "action-first") expect(price()?.loadState).toBe("loading");
    await settle(order === "price-first" ? resolveAction : resolvePrice);
    expect(price()).toEqual({ status: "paid", euros: "12.5", loadState: "loaded" });
    expect(fetchMock).toHaveBeenCalledWith("/api/actions/a/collection-price", expect.objectContaining({ cache: "no-store" }));
  });

  it("keeps local edits through both late responses", async () => {
    mount();
    editPrice("19.75");
    await settle(() => prices[0]!.resolve(response({ status: "paid", amountCents: 1250 })));
    await settle(() => actions[0]!.resolve(action("a")));
    expect(price()).toEqual({ status: "paid", euros: "19.75", changed: true, loadState: "loaded" });
  });

  it("ignores obsolete responses on action change and unmount", async () => {
    mount();
    const signal = fetchMock.mock.calls[0]![1].signal as AbortSignal;
    act(() => root?.update(<Harness id="b" />));
    expect(signal.aborted).toBe(true);
    await settle(() => {
      actions[0]!.resolve(action("a"));
      prices[0]!.resolve(response({ status: "paid", amountCents: 9999 }));
      actions[1]!.resolve(action("b"));
      prices[1]!.resolve(response({ status: "free", amountCents: null }));
    });
    expect(price()).toEqual({ status: "free", euros: "", loadState: "loaded" });
    act(() => root?.update(<Harness id="c" />));
    act(() => root?.unmount()); root = undefined;
    expect((fetchMock.mock.calls[2]![1].signal as AbortSignal).aborted).toBe(true);
    await settle(() => {
      actions[2]!.resolve(action("c"));
      prices[2]!.resolve(response({ status: "unknown", amountCents: null }));
    });
  });

  it.each([
    ["forbidden", () => response({}, 403)],
    ["forbidden", () => response({}, 401)],
    ["error", () => response({}, 503)],
    ["error", () => response({ status: "paid", amountCents: null })],
    ["loaded", () => response({ status: "unknown", amountCents: null })],
  ] as const)("distinguishes %s from an explicitly unknown price", async (state, makeResponse) => {
    mount();
    await settle(() => actions[0]!.resolve(action("a")));
    await settle(() => prices[0]!.resolve(makeResponse()));
    expect(price()).toEqual({ status: "unknown", euros: "", loadState: state });
    expect(latest.hydration.hydrationError).toBeNull();
    expect(latest.form.notes).toBe("Notes publiques");
  });

  it("keeps the form editable after a network failure", async () => {
    mount();
    await settle(() => prices[0]!.reject(new Error("network")));
    await settle(() => actions[0]!.resolve(action("a")));
    act(() => latest.setForm(current => ({ ...current, notes: "Modifiées" })));
    expect(price()?.loadState).toBe("error");
    expect(latest.form.notes).toBe("Modifiées");
    expect(price()?.changed).toBeUndefined();
  });

  it("clears the previous action and its error when leaving or changing the editor", async () => {
    mount();
    await settle(() => actions[0]!.reject(new Error("Action indisponible")));
    expect(latest.hydration.hydrationError).toBe("Action indisponible");
    act(() => root?.update(<Harness id="b" />));
    expect(latest.hydration.hydrationError).toBeNull();
    expect(latest.hydration.isHydratingAction).toBe(true);
    act(() => root?.update(<Harness id={null} />));
    await settle(() => {
      actions[1]!.reject(new Error("Réponse obsolète"));
      prices[0]!.resolve(response({ status: "paid", amountCents: 500 }));
      prices[1]!.resolve(response({ status: "paid", amountCents: 600 }));
    });
    expect(latest.hydration.hydrationError).toBeNull();
    expect(latest.hydration.isHydratingAction).toBe(false);
    expect(price()?.status).toBe("unknown");
  });

  it("reports a non-Error action failure without exposing private data", async () => {
    mount();
    await settle(() => actions[0]!.reject(null));
    expect(latest.hydration.hydrationError).toContain("Impossible de charger");
  });

  it("saves an edited price only through the private endpoint", async () => {
    mount();
    await settle(() => actions[0]!.resolve(action("a")));
    editPrice("19.75");
    await settle(() => prices[0]!.resolve(response({ status: "paid", amountCents: 1250 })));
    act(() => latest.setForm(current => ({
      ...current, organizerType: "spontaneous", organizerAccounts: "user-1",
      associationName: "Action spontanée", locationLabel: "Quai de test",
      departureLocationLabel: "Quai de test", volunteersCount: "1",
      childrenCount: "0", adultCount: "1", retiredCount: "0",
      wasteKg: "3", wasteRecyclablesKg: "3", wasteGlassKg: "0", wasteHouseholdKg: "0",
      durationMinutes: "60", wasteMegotsCondition: "propre",
    })));
    const collection = latest.form.collectionDeclaration!;
    expect(JSON.stringify(collectionDraftToDeclaration(collection, latest.form))).not.toContain("19.75");
    expect(toPrivatePricePayload(collection.privatePrice!)).toEqual({ status: "paid", amountCents: 1975 });
    mocks.updateAction.mockResolvedValue({ actionId: "a" });
    mocks.fetchAction.mockResolvedValue(action("a"));
    fetchMock.mockResolvedValue(response({ status: "paid", amountCents: 1975 }));
    act(() => { submission.validateBeforeConfirmation(); });
    expect(submission.validationIssues).toEqual([]);
    await act(async () => { await submission.handleConfirmSubmit(); });
    expect(mocks.updateAction).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mocks.updateAction.mock.calls[0])).not.toContain("privatePrice");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/actions/a/collection-price", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "paid", amountCents: 1975 }),
    });
  });
});
