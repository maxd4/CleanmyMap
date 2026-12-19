// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getNavigationSpacesForProfile } from "@/lib/navigation";
import { MethodologyNavigationDocumentation } from "./methodologie-page-navigation";

const spaces = getNavigationSpacesForProfile("benevole", "exhaustif", "fr");
const contentByRouteId = {
  map: <div><h3 id="methodologie-carte-actions">Carte des actions</h3></div>,
  "learn-comprendre": <div id="learn-foundation">Repères scientifiques</div>,
};
let root: Root | null = null;
let container: HTMLDivElement | null = null;
const scrollIntoView = vi.fn();

function renderNavigation(visibleSpaces = spaces, locale: "fr" | "en" = "fr") {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(
    <MethodologyNavigationDocumentation spaces={visibleSpaces} locale={locale} contentByRouteId={contentByRouteId} />,
  ));
  return container;
}

async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    queueMicrotask(() => callback(performance.now()));
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
  window.history.replaceState(null, "", "/methodologie");
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  container?.remove();
  container = null;
  document.querySelector("[data-cmm-cookie-consent-banner]")?.remove();
  window.history.replaceState(null, "", "/methodologie");
  scrollIntoView.mockClear();
  vi.unstubAllGlobals();
});

describe("MethodologyNavigationDocumentation", () => {
  it("keeps family panels independent and supports keyboard and active-family commands", () => {
    const view = renderNavigation();
    const tabs = [...view.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const home = tabs.find((tab) => tab.id === "methodology-tab-home")!;
    expect(view.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe("methodology-tab-visualize");
    act(() => home.click());

    const controls = view.querySelector('[role="group"][aria-label="Commandes de l’onglet actif"]')!;
    const button = (label: string) => [...controls.querySelectorAll("button")].find((item) => item.textContent?.includes(label))!;
    act(() => button("Tout ouvrir").click());
    const homeDetails = view.querySelectorAll('#methodology-panel-home [data-methodology-route-id] > details');
    expect([...homeDetails].every((details) => (details as HTMLDetailsElement).open)).toBe(true);
    act(() => button("Tout fermer").click());
    expect(view.querySelectorAll('#methodology-panel-home details[open]')).toHaveLength(0);
    act(() => button("Aller en haut").click());
    act(() => button("Aller en bas").click());
    expect(scrollIntoView).toHaveBeenCalledTimes(2);

    act(() => {
      home.focus();
      home.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(view.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe("methodology-tab-act");
    expect(document.activeElement?.id).toBe("methodology-tab-act");
    const actTab = view.querySelector<HTMLButtonElement>("#methodology-tab-act")!;
    act(() => { actTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })); });
    expect(document.activeElement?.id).toBe("methodology-tab-home");
    const lastTab = tabs.at(-1)!;
    act(() => { lastTab.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })); });
    expect(document.activeElement?.id).toBe(tabs[0].id);
    act(() => { tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })); });
    expect(document.activeElement?.id).toBe("methodology-tab-learn");
    act(() => { tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true })); });
    expect(document.activeElement?.id).toBe("methodology-tab-learn");
  });

  it("activates historical hashes, opens the target and tracks the consent banner", async () => {
    window.history.replaceState(null, "", "/methodologie#methodologie-carte-actions");
    const view = renderNavigation();
    await flushEffects();
    expect(view.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe("methodology-tab-visualize");
    const target = view.querySelector<HTMLHeadingElement>("#methodologie-carte-actions")!;
    expect(target.closest("details")?.open).toBe(true);
    expect(scrollIntoView).toHaveBeenCalled();

    const banner = document.createElement("div");
    banner.dataset.cmmCookieConsentBanner = "";
    await act(async () => {
      document.body.append(banner);
      await flushEffects();
    });
    expect(view.firstElementChild?.getAttribute("data-cookie-consent-visible")).toBe("true");
    await act(async () => {
      banner.remove();
      await flushEffects();
    });
    expect(view.firstElementChild?.getAttribute("data-cookie-consent-visible")).toBe("false");

    window.history.replaceState(null, "", "/methodologie#%E0%A4%A");
    act(() => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    window.history.replaceState(null, "", "/methodologie#missing-target");
    act(() => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    const home = view.querySelector<HTMLButtonElement>("#methodology-tab-home")!;
    act(() => home.click());
    expect(window.location.hash).toBe("");
  });

  it("localizes controls, falls back to the first available family and tolerates an empty registry", () => {
    const homeOnly = [spaces.find((space) => space.id === "home")!];
    const view = renderNavigation(homeOnly, "en");
    expect(view.querySelector('[role="tablist"]')?.getAttribute("aria-label")).toBe("Methodology families");
    expect(view.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe("methodology-tab-home");
    expect(view.querySelector('[role="group"]')?.getAttribute("aria-label")).toBe("Active tab controls");
    act(() => root?.unmount());
    root = null;
    expect(renderNavigation([]).firstElementChild).toBeNull();
  });
});
