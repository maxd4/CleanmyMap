// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { RouteRiskHeatmapControls } from "./route-map-risk-layer";
import type { RouteRiskHeatmap } from "@/lib/route/route-risk-heatmap-contract";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const heatmap = {
  counts: { predictedSegments: 2, unavailableSegments: 1 },
  sourceVersions: { riskModelVersion: "risk-v3", pressureRefreshedAt: "2026-11-04T09:00:00.000Z" },
} as RouteRiskHeatmap;

afterEach(() => document.body.replaceChildren());

describe("RouteRiskHeatmapControls", () => {
  it.each([
    { activation: "pointer", activate: (button: HTMLButtonElement) => button.click() },
    { activation: "keyboard", activate: (button: HTMLButtonElement) => {
      button.focus();
      button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      button.click();
    } },
  ])("changes only local layer controls with $activation", ({ activate }) => {
    const host = document.createElement("div");
    document.body.append(host);
    const root: Root = createRoot(host);

    function Harness() {
      const [category, setCategory] = useState<"mixed" | "waste">("mixed");
      const [visible, setVisible] = useState(true);
      return <RouteRiskHeatmapControls
        heatmap={heatmap}
        category={category}
        onChange={(nextCategory) => setCategory(nextCategory)}
        visible={visible}
        onToggleVisibility={() => setVisible((current) => !current)}
        fr
      />;
    }

    act(() => root.render(<Harness />));

    const wasteButton = Array.from(host.querySelectorAll("button")).find((button) => button.textContent?.includes("Déchets"));
    const visibilityButton = Array.from(host.querySelectorAll("button")).find((button) => button.textContent?.includes("Masquer la projection"));
    expect(wasteButton?.getAttribute("aria-pressed")).toBe("false");
    expect(visibilityButton?.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      if (wasteButton) activate(wasteButton);
      if (visibilityButton) activate(visibilityButton);
    });

    expect(host.querySelector('button[aria-pressed="true"]')?.textContent).toContain("Déchets");
    expect(Array.from(host.querySelectorAll("button")).find((button) => button.textContent?.includes("Afficher la projection"))?.getAttribute("aria-pressed")).toBe("false");
    expect(host.querySelector('[role="group"][aria-label="Filtrer la couche de risque"]')).not.toBeNull();
    act(() => root.unmount());
    host.remove();
  });
});
