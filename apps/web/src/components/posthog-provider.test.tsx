import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ consent: false }));
const fetchMock = vi.hoisted(() => vi.fn());
const useUserMock = vi.hoisted(() => vi.fn());
const initPostHogClientMock = vi.hoisted(() => vi.fn(async () => ({})));
const disablePostHogClientMock = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("@clerk/nextjs", () => ({ useUser: useUserMock }));
vi.mock("@/lib/analytics-consent", () => ({
  getAnalyticsConsentDecision: () => state.consent,
  hasAnalyticsConsent: () => state.consent,
  subscribeAnalyticsConsent: () => () => undefined,
  syncAnalyticsConsentCookie: vi.fn(),
}));
vi.mock("@/lib/storage/ui-state-storage", () => ({
  cookieConsentStorage: { read: () => ({ ageBand: "adult" }) },
}));
vi.mock("@/lib/minor-consent", () => ({ isOptionalConsentTreatmentAllowed: () => true }));
vi.mock("@/lib/posthog/client", () => ({
  disablePostHogClient: disablePostHogClientMock,
  initPostHogClient: initPostHogClientMock,
}));

import { PostHogProvider } from "./posthog-provider";

afterEach(() => {
  state.consent = false;
  fetchMock.mockReset();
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
});
