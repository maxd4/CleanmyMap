// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildBeforeActionFallbackForm } from "./before/before-action-form-conversions";
import { useBeforeActionFieldUpdates } from "./before/use-before-action-workflow";
import type { BeforeActionPersistenceStatus } from "./before/persistence-status";
import { loadDraftSnapshot } from "./draft-storage";
import { RouteTopologyFieldset } from "./action-location-inputs";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock("@/lib/analytics/funnel-client", () => ({ trackFunnel: vi.fn().mockResolvedValue(undefined) }));

function TopologyHarness({ compact, minimal }: { compact: boolean; minimal: boolean }) {
  const [form, setForm] = useState(() => buildBeforeActionFallbackForm(["Test"], "Test", "action"));
  const [persistenceStatus, setPersistenceStatus] = useState<BeforeActionPersistenceStatus>("clean");
  const updates = useBeforeActionFieldUpdates({
    form,
    creationRequestId: "route-topology-interaction",
    submissionState: "idle",
    persistenceStatus,
    isAuthenticated: false,
    setForm,
    setPersistenceStatus,
    setSubmissionState: () => undefined,
    setErrorMessage: () => undefined,
    setValidationIssues: () => undefined,
    setValidationIssueFields: () => undefined,
  });
  return <>
    <output data-testid="react-topology">{form.routeTopology}</output>
    <RouteTopologyFieldset form={form} updateField={updates.updateField} compact={compact} minimal={minimal} />
  </>;
}

function mount(compact: boolean, minimal: boolean) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(<TopologyHarness compact={compact} minimal={minimal} />));
  return { host, root };
}

function recordEvents(host: HTMLElement) {
  const events: Array<{ phase: string; type: string; target: string; defaultPrevented: boolean }> = [];
  for (const phase of ["capture", "bubble"] as const) {
    for (const type of ["click", "input", "change"] as const) {
      host.addEventListener(type, (event) => {
        const target = event.target instanceof HTMLInputElement ? event.target.id : "other";
        events.push({ phase, type, target, defaultPrevented: event.defaultPrevented });
      }, phase === "capture");
    }
  }
  return events;
}

afterEach(() => {
  window.localStorage.clear();
  document.body.replaceChildren();
});

describe("route topology activation diagnostics", () => {
  it.each([
    { presentation: "desktop", compact: false, minimal: false, activation: "mouse" },
    { presentation: "mobile", compact: true, minimal: true, activation: "keyboard" },
  ])("keeps controlled state, DOM node and persisted draft aligned for $presentation $activation activation", ({ compact, minimal, activation }) => {
    const { host, root }: { host: HTMLElement; root: Root } = mount(compact, minimal);
    const events = recordEvents(host);
    const target = host.querySelector<HTMLInputElement>("#route-topology-point_to_point")!;
    const identityBefore = target;
    if (activation === "keyboard") {
      target.focus();
      act(() => target.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true })));
      act(() => target.click());
      act(() => target.dispatchEvent(new KeyboardEvent("keyup", { key: " ", bubbles: true })));
    } else {
      act(() => target.click());
    }

    const identityAfter = host.querySelector<HTMLInputElement>("#route-topology-point_to_point")!;
    const storedDraft = loadDraftSnapshot(buildBeforeActionFallbackForm(["Test"], "Test", "action"), "action");
    expect({
      reactValue: host.querySelector("[data-testid=react-topology]")?.textContent,
      domChecked: identityAfter.checked,
      sameNode: identityBefore === identityAfter,
      draftValue: storedDraft?.form.routeTopology,
      rawDraft: window.localStorage.getItem("cmm_action_draft"),
      events: events.map(({ phase, type, defaultPrevented }) => ({ phase, type, defaultPrevented })),
    }, JSON.stringify(events)).toMatchObject({
      reactValue: "point_to_point",
      domChecked: true,
      sameNode: true,
      draftValue: "point_to_point",
    });
    expect(events.map(({ phase, type }) => `${phase}:${type}`)).toEqual([
      "capture:click", "bubble:click", "capture:input", "bubble:input", "capture:change", "bubble:change",
    ]);
    expect(events.every((event) => !event.defaultPrevented)).toBe(true);
    expect(events.some((event) => event.phase === "bubble" && event.type === "click" && event.defaultPrevented)).toBe(false);
    act(() => root.unmount());
    host.remove();
  });
});
