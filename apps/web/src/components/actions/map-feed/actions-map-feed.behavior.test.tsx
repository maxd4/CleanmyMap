// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionsMapFeedContent } from "./actions-map-feed";

vi.mock("@/components/actions/map/scores/action-pollution-score-references-context", () => ({
  ActionPollutionScoreReferencesProvider: ({ children }: { children?: React.ReactNode }) => children,
}));

vi.mock("./use-map-feed-data", () => ({ useMapFeedData: vi.fn() }));

vi.mock("@/components/actions/actions-map-canvas", () => ({
  ActionsMapCanvas: ({ items }: { items: unknown[] }) =>
    React.createElement("div", { "data-testid": "loaded-map-canvas" }, String(items.length)),
}));

describe("ActionsMapFeedContent lazy canvas", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  afterEach(() => {
    if (root) act(() => root?.unmount());
    root = null;
    container?.remove();
    container = null;
  });

  it("loads the visible canvas and routes refresh through the existing reload action", async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    const reload = vi.fn();
    const feedData = {
      items: [], allItems: [], sourceCompleteness: "complete", hasPartialSource: false,
      isTruncated: false, partialSourcesLabel: "inconnues", freshnessLabel: null,
      isLoading: false, isValidating: false, error: null, reload,
    } as never;

    act(() => root?.render(React.createElement(ActionsMapFeedContent, {
      feedData,
      presentation: "immersive",
      fullViewport: true,
    })));
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 0)));

    expect(container.querySelector('[data-testid="loaded-map-canvas"]')?.textContent).toBe("0");
    const refresh = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("Rafraîchir les données"),
    );
    expect(refresh).toBeDefined();
    act(() => refresh?.click());
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
