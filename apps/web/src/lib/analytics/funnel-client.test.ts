import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COOKIE_CONSENT_CHANGE_EVENT } from "@/lib/storage/ui-state-storage";

const hasAnalyticsConsentMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/analytics-consent", () => ({
  hasAnalyticsConsent: hasAnalyticsConsentMock,
}));

let trackFunnel: typeof import("./funnel-client").trackFunnel;

function createSessionStorageMock() {
  const store = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
  };
}

function installBrowserMocks() {
  const sessionStorage = createSessionStorageMock();
  const listeners = new Map<string, Set<() => void>>();
  vi.stubGlobal("window", {
    sessionStorage,
    addEventListener: vi.fn((type: string, listener: () => void) => {
      const eventListeners = listeners.get(type) ?? new Set<() => void>();
      eventListeners.add(listener);
      listeners.set(type, eventListeners);
    }),
  });
  vi.stubGlobal("document", {
    addEventListener: vi.fn(),
    visibilityState: "visible",
  });
  vi.stubGlobal("crypto", {
    randomUUID: () => "550e8400-e29b-41d4-a716-446655440099",
  });
  return {
    sessionStorage,
    dispatchWindowEvent(type: string) {
      for (const listener of listeners.get(type) ?? []) listener();
    },
  };
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  hasAnalyticsConsentMock.mockReset();
  ({ trackFunnel } = await import("./funnel-client"));
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("trackFunnel", () => {
  it("does not send anything without analytics consent", async () => {
    const fetchMock = vi.fn();
    hasAnalyticsConsentMock.mockReturnValue(false);
    vi.stubGlobal("fetch", fetchMock);

    await trackFunnel("page_view", "complete", {
      pagePath: "/reports?email=personne@example.com",
      linkedEventId: "private-event-id",
      routeKind: "reports",
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("batches pageviews before sending them", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const { sessionStorage } = installBrowserMocks();
    hasAnalyticsConsentMock.mockReturnValue(true);
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("navigator", {
      sendBeacon: vi.fn(),
    });

    await trackFunnel("page_view", "complete", { routeKind: "reports" });
    await trackFunnel("page_view", "complete", { routeKind: "actions" });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(sessionStorage.setItem).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(10_000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/analytics/funnel");
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        method: "POST",
        keepalive: true,
      }),
    );

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? "{}")) as {
      sessionId?: string;
      events?: Array<{ step: string; meta?: Record<string, unknown> }>;
    };

    expect(body.sessionId).toBe("550e8400-e29b-41d4-a716-446655440099");
    expect(body.events).toHaveLength(2);
    expect(body.events?.[0]?.step).toBe("page_view");
    expect(body.events?.[0]?.meta).toMatchObject({ routeKind: "reports" });
    expect(body.events?.[1]?.meta).toMatchObject({ routeKind: "actions" });
    expect(body.events?.[0]?.meta).not.toHaveProperty("linkedEventId");
  });

  it("sends conversion events immediately", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    installBrowserMocks();
    hasAnalyticsConsentMock.mockReturnValue(true);
    vi.stubGlobal("fetch", fetchMock);

    await trackFunnel("start_form", "complete", {
      source: "action_declaration_form",
      pagePath: "/actions/invite/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde?token=private",
      routeKind: "actions",
      routeSection: "invite",
      linkedEventId: "private-action-id",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? "{}")) as {
      step?: string;
      sessionId?: string;
      meta?: Record<string, unknown>;
    };

    expect(body.step).toBe("start_form");
    expect(body.sessionId).toBe("550e8400-e29b-41d4-a716-446655440099");
    expect(body.meta).toMatchObject({
      source: "action_declaration_form",
      pagePath: "/actions/invite",
      routeKind: "actions",
      routeSection: "invite",
    });
    expect(body.meta).not.toHaveProperty("linkedEventId");
  });

  it("replaces a private stored session value before sending", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const { sessionStorage } = installBrowserMocks();
    sessionStorage.setItem("cleanmymap.funnel.session_id", "personne@example.com");
    hasAnalyticsConsentMock.mockReturnValue(true);
    vi.stubGlobal("fetch", fetchMock);

    await trackFunnel("start_form", "complete", { routeKind: "actions" });

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? "{}")) as {
      sessionId?: string;
    };
    expect(body.sessionId).toBe("550e8400-e29b-41d4-a716-446655440099");
    expect(JSON.stringify(body)).not.toContain("personne@example.com");
  });

  it("clears queued pageviews on consent withdrawal and prevents timer or pagehide sends", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const { sessionStorage, dispatchWindowEvent } = installBrowserMocks();
    const sendBeaconMock = vi.fn(() => true);
    hasAnalyticsConsentMock.mockReturnValue(true);
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("navigator", { sendBeacon: sendBeaconMock });

    await trackFunnel("page_view", "complete", { routeKind: "reports" });
    expect(sessionStorage.getItem("cleanmymap.funnel.pageview_queue")).not.toBeNull();

    hasAnalyticsConsentMock.mockReturnValue(false);
    dispatchWindowEvent(COOKIE_CONSENT_CHANGE_EVENT);

    expect(sessionStorage.getItem("cleanmymap.funnel.pageview_queue")).toBeNull();
    await vi.advanceTimersByTimeAsync(10_000);
    dispatchWindowEvent("pagehide");
    await Promise.resolve();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(sendBeaconMock).not.toHaveBeenCalled();
  });
});
