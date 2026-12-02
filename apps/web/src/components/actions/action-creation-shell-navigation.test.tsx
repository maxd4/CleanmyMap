// @vitest-environment jsdom

import { renderToStaticMarkup } from "react-dom/server";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { ActionCreationSectionNavigation, ActionLifecycleNavigation, WorkflowStepper } from "./action-creation-shell-navigation";
import { createActionWorkflowState, markActionWorkflowStep } from "@/lib/actions/action-workflow";
import { createActionCreationSectionState } from "@/lib/actions/action-creation-sections";

describe("WorkflowStepper", () => {
  it("announces progress, label, and status for all four French steps", () => {
    const state = markActionWorkflowStep(createActionWorkflowState("action-42"), "itineraire");
    const markup = renderToStaticMarkup(<WorkflowStepper state={state} onSelect={vi.fn()} />);

    expect(markup).toContain('aria-label="Étape 1 sur 4 — Itinéraire — Terminé"');
    expect(markup).toContain('aria-label="Étape 2 sur 4 — Formalités locales — En cours"');
    expect(markup).toContain('aria-label="Étape 3 sur 4 — Préparation — À faire"');
    expect(markup).toContain('aria-label="Étape 4 sur 4 — Préformulaire — À faire"');
    expect(markup).toContain("Étape 2 sur 4");
    expect(markup).toContain('aria-current="step"');
  });

  it("announces the same complete contract in English", () => {
    const state = markActionWorkflowStep(createActionWorkflowState("action-42"), "itineraire");
    const markup = renderToStaticMarkup(<WorkflowStepper state={state} onSelect={vi.fn()} fr={false} />);

    expect(markup).toContain('aria-label="Step 1 of 4 — Route — Done"');
    expect(markup).toContain('aria-label="Step 2 of 4 — Local formalities — In progress"');
    expect(markup).toContain('aria-label="Step 3 of 4 — Preparation — To do"');
    expect(markup).toContain('aria-label="Step 4 of 4 — Pre-form — To do"');
  });
});

describe("action creation navigation interactions", () => {
  it("marks the active before or after declaration tab from the current route state", () => {
    const before = renderToStaticMarkup(<ActionLifecycleNavigation actionId={null} activeSpace="prepare" activeTab="before" fr />);
    const after = renderToStaticMarkup(<ActionLifecycleNavigation actionId={null} activeSpace="prepare" activeTab="after" fr />);
    expect(before).toContain('id="action-creation-tab-before"');
    expect(before).toContain('aria-selected="true"');
    expect(after).toContain('id="action-creation-tab-after"');
    expect(after).toContain('aria-selected="true"');
    expect(after).toContain("Déclarer une action réalisée");
    expect(after).toMatch(/id="action-creation-tab-after"[^>]*aria-selected="true"[^>]*class="[^"]*bg-emerald-700 text-white/);
  });

  it("selects a route-less action space and section through their accessible controls", async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const selectedSpaces: string[] = [];
    const selectedSections: string[] = [];
    await act(async () => root.render(<>
      <ActionLifecycleNavigation actionId="action-1" activeSpace="prepare" fr={false} onSelectSpace={(space) => selectedSpaces.push(space)} />
      <ActionCreationSectionNavigation state={createActionCreationSectionState("action-1", "definir")} fr={false} onSelect={(section) => selectedSections.push(section)} />
    </>));
    await act(async () => host.querySelector<HTMLButtonElement>("#action-creation-space-day")?.click());
    await act(async () => host.querySelector<HTMLButtonElement>("[aria-describedby='action-creation-section-description-preparer']")?.click());
    expect(selectedSpaces).toEqual(["day"]);
    expect(selectedSections).toEqual(["preparer"]);
    await act(async () => root.unmount());
    host.remove();
  });
});
