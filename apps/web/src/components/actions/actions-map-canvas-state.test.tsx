// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useActionsMapCanvasState } from "./actions-map-canvas-state";

vi.mock("./map/scores/action-pollution-score-references-context", () => ({
  useActionPollutionScoreReferences: () => ({ references: null, isLoading: false }),
}));

vi.mock("@/lib/plastic-origins/use-plastic-origins-data", () => ({
  usePlasticOriginsData: () => ({ data: null, error: null, isLoading: false, reload: vi.fn() }),
}));

const hookProps = {
  items: [],
  selectedActionId: null,
  compact: false,
  presentation: "default" as const,
  initialViewport: null,
  recenterViewport: null,
  sourceItems: [],
  sourceCompleteness: "complete" as const,
};

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function HookHarness() {
  const state = useActionsMapCanvasState(hookProps);
  return (
    <div>
      <output data-testid="infrastructure">{String(state.visibleLayers.infrastructure)}</output>
      <output data-testid="points">{String(state.visibleLayers.points)}</output>
      <output data-testid="shapes">{String(state.visibleLayers.shapes)}</output>
      <output data-testid="trash">{String(state.visibleLayers.trashSpotter)}</output>
      <button type="button" onClick={() => state.toggleLayer("infrastructure")}>Toggle infrastructure</button>
      <button type="button" onClick={state.resetLayers}>Reset layers</button>
    </div>
  );
}

afterEach(() => {
  if (root) act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe("useActionsMapCanvasState infrastructure layer", () => {
  it("starts with infrastructures hidden and restores the defaults on map reset", () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => root?.render(<HookHarness />));

    const infrastructure = host.querySelector('[data-testid="infrastructure"]');
    expect(infrastructure?.textContent).toBe("false");
    act(() => host?.querySelector("button")?.click());
    expect(infrastructure?.textContent).toBe("true");

    act(() => host?.querySelectorAll("button")[1]?.click());
    expect(infrastructure?.textContent).toBe("false");
    expect(host.querySelector('[data-testid="points"]')?.textContent).toBe("true");
    expect(host.querySelector('[data-testid="shapes"]')?.textContent).toBe("true");
    expect(host.querySelector('[data-testid="trash"]')?.textContent).toBe("true");
  });
});
