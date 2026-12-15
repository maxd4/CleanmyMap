/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PersonalAiQuickScenarioClient } from "./personal-ai-quick-scenario-client";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("./personal-ai-model-selection", () => ({
  PersonalAiModelSelection: () => null,
  compatibleAiPublisher: () => "",
  aiProviderForPublisher: () => "OTHER",
}));

it("keeps dates and optional settings collapsed in the unified English form", async () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<PersonalAiQuickScenarioClient isSignedIn={false} isLoaded isFrench={false} unifiedAction />));
    const dates = container.querySelector<HTMLInputElement>('input[type="date"]');
    expect(dates?.closest("details")?.open).toBe(false);
    expect(container.textContent).toContain("Period and advanced settings");
    expect(container.textContent).toContain("Approximate frequency");
    expect(container.querySelector("button")?.textContent).toBe("Calculate my footprint");
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
