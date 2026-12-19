// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COOKIE_CONSENT_CHANGE_EVENT, COOKIE_CONSENT_MANAGE_EVENT } from "@/lib/storage/ui-state-storage";
import {
  CookieConsentBanner,
  COOKIE_CONSENT_ACTION_CLASS_NAME,
} from "./cookie-consent-banner";

function installMockBrowser() {
  const storage = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
    location: { protocol: "https:" },
  } as unknown as Window);
  vi.stubGlobal("document", { cookie: "" } as unknown as Document);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function mountBanner() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root: Root = createRoot(container);
  act(() => root.render(<CookieConsentBanner />));
  return {
    container,
    unmount: () => act(() => root.unmount()),
  };
}

function saveConsent(choice: "accepted" | "rejected", ageBand: "under_15" | "15_or_over" | "unknown") {
  window.localStorage.setItem("cleanmymap_cookie_consent", JSON.stringify({
    choice,
    timestamp: Date.now(),
    analytics: choice === "accepted",
    ageBand,
  }));
}

describe("CookieConsentBanner", () => {
  it("shows equivalent, explicit accept and refuse actions", () => {
    installMockBrowser();

    const html = renderToStaticMarkup(<CookieConsentBanner />);
    const buttons = html.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? [];

    expect(buttons).toHaveLength(2);
    expect(html).toContain("Tout accepter");
    expect(html).toContain("Tout refuser");
    expect(html).toContain("data-cmm-cookie-consent-banner");
    expect(html).not.toContain("Essentiels seulement");
    expect(html).not.toContain("aria-label=\"Fermer\"");
    expect(buttons.every((button) => button.includes('type="button"'))).toBe(true);

    const classNames = buttons.map(
      (button) => button.match(/\bclass="([^"]+)"/)?.[1] ?? null,
    );
    expect(classNames).toEqual([
      COOKIE_CONSENT_ACTION_CLASS_NAME,
      COOKIE_CONSENT_ACTION_CLASS_NAME,
    ]);
    expect(buttons[0]).not.toBe(buttons[1]);
  });

  it("does not render during server rendering", () => {
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("document", undefined);
    expect(renderToStaticMarkup(<CookieConsentBanner />)).toBe("");
  });

  it("hides for saved rejection and accepted consent with an age band", () => {
    saveConsent("rejected", "unknown");
    const rejected = mountBanner();
    expect(rejected.container.querySelector("[data-cmm-cookie-consent-banner]")).toBeNull();
    rejected.unmount();

    saveConsent("accepted", "15_or_over");
    const accepted = mountBanner();
    expect(accepted.container.querySelector("[data-cmm-cookie-consent-banner]")).toBeNull();
    accepted.unmount();
  });

  it("reopens settings, persists the age choice, and allows optional analytics only for adults", () => {
    saveConsent("accepted", "15_or_over");
    const mounted = mountBanner();
    expect(mounted.container.firstElementChild).toBeNull();

    act(() => { window.dispatchEvent(new Event(COOKIE_CONSENT_MANAGE_EVENT)); });
    expect(mounted.container.querySelector("[data-cmm-cookie-consent-banner]")).not.toBeNull();
    const under15 = mounted.container.querySelector<HTMLInputElement>('input[value="under_15"]')!;
    act(() => under15.click());
    act(() => mounted.container.querySelector<HTMLButtonElement>('button:first-of-type')?.click());

    expect(JSON.parse(window.localStorage.getItem("cleanmymap_cookie_consent") ?? "{}")).toMatchObject({
      choice: "accepted",
      analytics: false,
      ageBand: "under_15",
    });
    expect(mounted.container.querySelector("[data-cmm-cookie-consent-banner]")).toBeNull();
    mounted.unmount();
  });

  it("keeps an accepted unknown-age choice visible and records refusal without optional cookies", () => {
    saveConsent("accepted", "unknown");
    const mounted = mountBanner();
    expect(mounted.container.querySelector("[data-cmm-cookie-consent-banner]")).not.toBeNull();

    act(() => mounted.container.querySelectorAll<HTMLButtonElement>("button")[1]?.click());
    expect(JSON.parse(window.localStorage.getItem("cleanmymap_cookie_consent") ?? "{}")).toMatchObject({
      choice: "rejected",
      analytics: false,
      ageBand: "unknown",
    });
    expect(document.cookie).toContain("cleanmymap_analytics_consent=0");
    mounted.unmount();
  });

  it("refreshes after consent changes and removes global listeners on unmount", () => {
    const mounted = mountBanner();
    saveConsent("rejected", "unknown");
    act(() => { window.dispatchEvent(new Event(COOKIE_CONSENT_CHANGE_EVENT)); });
    expect(mounted.container.querySelector("[data-cmm-cookie-consent-banner]")).toBeNull();
    const removeListener = vi.spyOn(window, "removeEventListener");
    mounted.unmount();
    expect(removeListener).toHaveBeenCalledWith(COOKIE_CONSENT_MANAGE_EVENT, expect.any(Function));
    expect(removeListener).toHaveBeenCalledWith(COOKIE_CONSENT_CHANGE_EVENT, expect.any(Function));
  });
});
