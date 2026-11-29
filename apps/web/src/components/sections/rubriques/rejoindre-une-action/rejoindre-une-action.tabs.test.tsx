// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getNextActionTabId, JoinActionTabs } from "./rejoindre-une-action.tabs";

describe("JoinActionTabs", () => {
  let host: HTMLDivElement;
  let root: Root;

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
  });
  it("exposes URL-driven accessible tab semantics and preserves the target", () => {
    const markup = renderToStaticMarkup(
      <JoinActionTabs activeTab="past" focusActionId="a-target" fr />,
    );

    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('id="join-action-tab-future"');
    expect(markup).toContain('id="join-action-tab-past"');
    expect(markup).toContain('id="join-action-tab-needs"');
    expect(markup).toContain('role="tab"');
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain('aria-selected="false"');
    expect(markup).toContain('aria-controls="join-action-panel-future"');
    expect(markup).toContain('aria-controls="join-action-panel-past"');
    expect(markup).toContain('aria-controls="join-action-panel-needs"');
    expect(markup).toContain('tabindex="0"');
    expect(markup).toContain('tabindex="-1"');
    expect(markup).toContain("/sections/rejoindre-une-action?tab=past&amp;actionId=a-target");
  });

  it("uses the shared roving-tab keyboard order", () => {
    const tabs = [
      { id: "before", label: "Pré-formulaire" },
      { id: "after", label: "Formulaire" },
    ];

    expect(getNextActionTabId(tabs, "before", "ArrowRight")).toBe("after");
    expect(getNextActionTabId(tabs, "after", "ArrowLeft")).toBe("before");
    expect(getNextActionTabId(tabs, "after", "Home")).toBe("before");
    expect(getNextActionTabId(tabs, "before", "End")).toBe("after");
    expect(getNextActionTabId(tabs, "before", "PageDown")).toBeNull();
  });

  it("supports a second page without a second tab implementation", () => {
    const markup = renderToStaticMarkup(
      <JoinActionTabs
        activeTab="after"
        idPrefix="action-creation-tab"
        tabs={[
          { id: "before", label: "Pré-formulaire", panelId: "action-creation-tabpanel-before" },
          { id: "after", label: "Formulaire", panelId: "action-creation-tabpanel-after" },
        ]}
        buildHref={(tab) => `/actions/new?tab=${tab}&panel=meteo&actionId=action-42`}
      />,
    );

    expect(markup).toContain('id="action-creation-tab-after"');
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain('aria-controls="action-creation-tabpanel-after"');
    expect(markup).toContain("/actions/new?tab=before&amp;panel=meteo&amp;actionId=action-42");
  });

  it("moves focus and selects the next tab for keyboard and click interactions", async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const selected: string[] = [];
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root.render(<JoinActionTabs activeTab="before" idPrefix="flow" tabs={[
      { id: "before", label: "Prepare" }, { id: "after", label: "Review" },
    ]} onSelect={(tab) => selected.push(tab)} />));
    const before = host.querySelector<HTMLButtonElement>("#flow-before")!;
    const after = host.querySelector<HTMLButtonElement>("#flow-after")!;
    const keyboardEvent = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    await act(async () => before.dispatchEvent(keyboardEvent));
    expect(keyboardEvent.defaultPrevented).toBe(true);
    expect(selected).toEqual(["after"]);
    expect(after.tabIndex).toBe(-1);
    await act(async () => after.click());
    expect(selected).toEqual(["after", "after"]);
  });

  it("schedules route navigation when keyboard focus moves between URL-driven tabs", async () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const timer = vi.spyOn(window, "setTimeout").mockImplementation(() => 1 as unknown as ReturnType<typeof window.setTimeout>);
    act(() => root.render(<JoinActionTabs activeTab="before" idPrefix="route-tab" tabs={[
      { id: "before", label: "Prepare" }, { id: "after", label: "Review" },
    ]} buildHref={(tab) => `/actions/new?tab=${tab}`} />));
    const before = host.querySelector<HTMLAnchorElement>("#route-tab-before")!;
    const after = host.querySelector<HTMLAnchorElement>("#route-tab-after")!;
    const keyboardEvent = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    await act(async () => before.dispatchEvent(keyboardEvent));
    expect(keyboardEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(after);
    expect(timer.mock.calls.some(([handler, delay]) => typeof handler === "function" && delay === 0)).toBe(true);
    timer.mockRestore();
  });
});
