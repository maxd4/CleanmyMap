// @vitest-environment jsdom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createReactDomHarness, deferred } from "@/__tests__/support/action-behavior-test-helpers";
import { TrashSpotterObservationForm } from "./quick-signalement-form";

const acquireMock = vi.hoisted(() => vi.fn());
const releaseMock = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/use-submission-lock", () => ({
  useSubmissionLock: () => ({ acquire: acquireMock, release: releaseMock }),
}));
vi.mock("@/lib/actions/signalement/signalement-media-client", () => ({
  createSignalementEvidenceUploadItem: (file: File) => ({ file, id: file.name }),
  uploadSignalementEvidence: vi.fn(),
}));
vi.mock("@/lib/browser/geolocation", () => ({ canRequestGeolocation: () => false }));
vi.mock("./action-drawing-map", () => ({ ActionDrawingMap: () => null }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = createReactDomHarness();

function mount(isAuthenticated = true) {
  return harness.mount(<TrashSpotterObservationForm initialLocation={{ lat: 48.8566, lng: 2.3522 }} isAuthenticated={isAuthenticated} signInHref="/sign-in" />);
}

function findButton(label: string): HTMLButtonElement {
  const candidate = [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes(label));
  expect(candidate, `button containing ${label}`).toBeTruthy();
  return candidate!;
}

afterEach(() => {
  harness.cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

function setCleanPlaceLabel(value = "Jardin partagé") {
  const input = document.querySelector<HTMLInputElement>('input[maxlength="255"]');
  expect(input).toBeTruthy();
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, value);
    input?.dispatchEvent(new Event("input", { bubbles: true }));
    input?.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function createdResponse() {
  return { ok: true, json: async () => ({ status: "created", item: { id: "spot-1" } }) } as Response;
}

describe("TrashSpotterObservationForm behavior", () => {
  it("requires a two-character clean-place label before enabling submission", () => {
    mount();
    act(() => findButton("Lieu constaté propre").click());

    setCleanPlaceLabel("J");
    expect(findButton("Signaler le lieu propre").disabled).toBe(true);

    setCleanPlaceLabel("AB");
    expect(findButton("Signaler le lieu propre").disabled).toBe(false);
  });

  it("blocks reference-area submission if the label no longer resolves to a polygon", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    mount();
    act(() => findButton("Lieu constaté propre").click());

    setCleanPlaceLabel("Bois de Vincennes");
    const referenceArea = findButton("Emprise de référence");
    expect(referenceArea.disabled).toBe(false);
    act(() => referenceArea.click());
    expect(findButton("Signaler le lieu propre").disabled).toBe(false);

    setCleanPlaceLabel("Rue du quartier");
    expect(referenceArea.disabled).toBe(true);
    expect(findButton("Signaler le lieu propre").disabled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("prevents a repeated submission while the first signalement is unresolved", async () => {
    const created = deferred<Response>();
    const fetchMock = vi.fn(() => created.promise);
    vi.stubGlobal("fetch", fetchMock);
    let locked = false;
    acquireMock.mockImplementation(() => {
      if (locked) return false;
      locked = true;
      return true;
    });
    const mounted = mount();

    act(() => findButton("Lieu constaté propre").click());
    setCleanPlaceLabel();
    const submit = findButton("Signaler le lieu propre");
    act(() => submit.click());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(submit.disabled).toBe(true);

    await act(async () => {
      submit.click();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    created.resolve(createdResponse());
    await harness.flush();
    expect(mounted.textContent).toContain("Lieu propre signalé");
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it("stores only the prepared observation choices when authentication is required", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    acquireMock.mockReturnValue(true);
    const mounted = mount(false);
    act(() => findButton("Lieu constaté propre").click());
    setCleanPlaceLabel();
    act(() => findButton("Signaler le lieu propre").click());
    await harness.flush();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(mounted.textContent).toContain("Connectez-vous pour transmettre");
    expect(mounted.querySelector('a[href="/sign-in"]')?.textContent).toContain("Se connecter");
    expect(JSON.parse(window.sessionStorage.getItem("cmm:signalement:pending-draft:v1") ?? "{}"))
      .toMatchObject({ recordType: "clean_place", selectedCategories: [] });
  });

  it("releases the submission lock and exposes a failed transmission", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network unavailable")));
    acquireMock.mockReturnValue(true);
    const mounted = mount();

    act(() => findButton("Lieu constaté propre").click());
    setCleanPlaceLabel();
    act(() => findButton("Signaler le lieu propre").click());
    await harness.flush();

    expect(mounted.textContent).toContain("Transmission échouée");
    expect(mounted.textContent).not.toContain("Lieu propre signalé");
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });
});
