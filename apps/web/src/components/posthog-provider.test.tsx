import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ consent: false, localAgeBand: "15_or_over" }));
const fetchMock = vi.hoisted(() => vi.fn());
const useUserMock = vi.hoisted(() => vi.fn());
const syncAnalyticsConsentCookieMock = vi.hoisted(() => vi.fn());
const isOptionalConsentTreatmentAllowedMock = vi.hoisted(() =>
  vi.fn(({ ageBand }: { ageBand: string }) => ageBand === "15_or_over" || ageBand === "adult"),
);
const initPostHogClientMock = vi.hoisted(() => vi.fn(async () => ({})));
const disablePostHogClientMock = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("@clerk/nextjs", () => ({ useUser: useUserMock }));
vi.mock("@/lib/analytics-consent", () => ({
  getAnalyticsConsentDecision: () => state.consent,
  hasAnalyticsConsent: () => state.consent,
  subscribeAnalyticsConsent: () => () => undefined,
  syncAnalyticsConsentCookie: syncAnalyticsConsentCookieMock,
}));
vi.mock("@/lib/storage/ui-state-storage", () => ({
  cookieConsentStorage: { read: () => ({ ageBand: state.localAgeBand }) },
}));
vi.mock("@/lib/minor-consent", () => ({
  isOptionalConsentTreatmentAllowed: isOptionalConsentTreatmentAllowedMock,
}));
vi.mock("@/lib/posthog/client", () => ({
  disablePostHogClient: disablePostHogClientMock,
  initPostHogClient: initPostHogClientMock,
}));

import { PostHogProvider } from "./posthog-provider";

afterEach(() => {
  state.consent = false;
  state.localAgeBand = "15_or_over";
  fetchMock.mockReset();
  syncAnalyticsConsentCookieMock.mockReset();
  initPostHogClientMock.mockClear();
  disablePostHogClientMock.mockClear();
  vi.unstubAllGlobals();
});

describe("PostHogProvider optional eligibility lookup", () => {
  it("does not request server age eligibility before analytics consent", async () => {
    state.consent = false;
    useUserMock.mockReturnValue({ isLoaded: true, isSignedIn: true, user: { id: "user-1" } });
    vi.stubGlobal("fetch", fetchMock);
    const renderers: ReactTestRenderer[] = [];

    await act(async () => {
      renderers.push(create(<PostHogProvider>private area</PostHogProvider>));
    });

    expect(fetchMock).not.toHaveBeenCalled();
    const renderer = renderers[0];
    if (renderer === undefined) throw new Error("PostHogProvider renderer was not created.");
    act(() => renderer.unmount());
  });

  it("requests server age eligibility after consent for a loaded signed-in user", async () => {
    state.consent = true;
    useUserMock.mockReturnValue({ isLoaded: true, isSignedIn: true, user: { id: "user-1" } });
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ageBand: "adult", parentalConsentVerified: false }) });
    vi.stubGlobal("fetch", fetchMock);
    const renderers: ReactTestRenderer[] = [];

    await act(async () => {
      renderers.push(create(<PostHogProvider>private area</PostHogProvider>));
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/account/age-band", { cache: "no-store" });
    const renderer = renderers[0];
    if (renderer === undefined) throw new Error("PostHogProvider renderer was not created.");
    act(() => renderer.unmount());
  });

  it("keeps analytics disabled when server eligibility contradicts the local adult selection", async () => {
    state.consent = true;
    state.localAgeBand = "15_or_over";
    useUserMock.mockReturnValue({ isLoaded: true, isSignedIn: true, user: { id: "user-1" } });
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ageBand: "under_15", parentalConsentVerified: false }) });
    vi.stubGlobal("fetch", fetchMock);
    const renderers: ReactTestRenderer[] = [];

    await act(async () => {
      renderers.push(create(<PostHogProvider>private area</PostHogProvider>));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(syncAnalyticsConsentCookieMock).toHaveBeenLastCalledWith(false, "under_15");
    expect(disablePostHogClientMock).toHaveBeenCalled();
    expect(initPostHogClientMock).not.toHaveBeenCalled();
    const renderer = renderers[0];
    if (renderer === undefined) throw new Error("PostHogProvider renderer was not created.");
    act(() => renderer.unmount());
  });

  it("enables analytics only after the server confirms the adult age band", async () => {
    state.consent = true;
    state.localAgeBand = "under_15";
    useUserMock.mockReturnValue({ isLoaded: true, isSignedIn: true, user: { id: "user-1" } });
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ageBand: "15_or_over", parentalConsentVerified: false }) });
    vi.stubGlobal("fetch", fetchMock);
    const renderers: ReactTestRenderer[] = [];

    await act(async () => {
      renderers.push(create(<PostHogProvider>private area</PostHogProvider>));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(syncAnalyticsConsentCookieMock).toHaveBeenLastCalledWith(true, "15_or_over");
    expect(initPostHogClientMock).toHaveBeenCalledWith(true);
    const renderer = renderers[0];
    if (renderer === undefined) throw new Error("PostHogProvider renderer was not created.");
    act(() => renderer.unmount());
  });
});
