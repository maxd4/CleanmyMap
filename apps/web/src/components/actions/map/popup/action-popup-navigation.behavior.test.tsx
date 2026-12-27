// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { NextRouter } from "next/router";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionPopupContentBody } from "./action-popup-content-body";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

afterEach(() => document.body.replaceChildren());

describe("map popup Next Link navigation diagnostics", () => {
  it.each([
    { presentation: "desktop", compact: false, activation: "mouse" },
    { presentation: "mobile", compact: true, activation: "keyboard" },
  ])("records the $presentation $activation Next Link route and parent click propagation", async ({ compact, activation }) => {
    const navigation: string[] = [];
    const router = {
      route: "/actions/map", pathname: "/actions/map", query: {}, asPath: "/actions/map?actionId=selected-1",
      basePath: "", isReady: true, isLocaleDomain: false, isPreview: false, isFallback: false,
      back: vi.fn(), forward: vi.fn(), reload: vi.fn(), beforePopState: vi.fn(), replace: vi.fn(),
      prefetch: vi.fn().mockResolvedValue(undefined), events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
      push: vi.fn((href: string) => { navigation.push(href); return Promise.resolve(true); }),
    } as unknown as NextRouter;
    const clickTrace: Array<{ phase: string; defaultPrevented: boolean }> = [];
    const host = document.createElement("div");
    document.body.append(host);
    const root: Root = createRoot(host);
    act(() => root.render(
      <RouterContext.Provider value={router}>
        <div onClick={(event) => clickTrace.push({ phase: "popup-parent", defaultPrevented: event.defaultPrevented })}>
          <ActionPopupContentBody
            wasteKg={0} butts={0} volunteers={null} durationMinutes={0} operationalEngagementHours={null}
            associationName={null} departure={null} arrival={null} notes={null} observedAt="Aujourd’hui"
            sourceLabel="Source: actions" updateHref="/actions/new?panel=itineraire&lat=48.8566&lng=2.3522"
            navigationLinks={null} hasPollution={false} isAction={false} compact={compact}
          />
        </div>
      </RouterContext.Provider>,
    ));
    const link = host.querySelector<HTMLAnchorElement>('a[href^="/actions/new"]');
    expect(link?.getAttribute("href")).toBe("/actions/new?panel=itineraire&lat=48.8566&lng=2.3522");
    if (activation === "keyboard") {
      link?.focus();
      act(() => link?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    }
    await act(async () => { link?.click(); await Promise.resolve(); });

    expect(router.push).toHaveBeenCalledTimes(1);
    expect(navigation).toEqual(["/actions/new?panel=itineraire&lat=48.8566&lng=2.3522"]);
    expect(clickTrace).toEqual([{ phase: "popup-parent", defaultPrevented: true }]);
    act(() => root.unmount());
    host.remove();
  });
});
