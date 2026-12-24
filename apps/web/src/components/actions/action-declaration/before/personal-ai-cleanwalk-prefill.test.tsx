/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PersonalAiCleanwalkPrefill } from "./personal-ai-cleanwalk-prefill";
import { buildBeforeActionFallbackForm } from "./before-action-form-conversions";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let host: HTMLDivElement;
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  host?.remove(); history.replaceState(null, "", "/"); vi.unstubAllGlobals();
});
describe("private AI Cleanwalk handoff", () => {
  it("prefills a planned objective and shares quantities only on explicit request", async () => {
    history.replaceState(null, "", "/actions/new?aiBilan=00000000-0000-4000-8000-000000000001");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ projection: {
      status: "UNKNOWN", method: "method", collectionMethod: "v2",
      goals: { buttsCount: 10, wasteKg: 2, personHours: 3 },
    } }))));
    const form = buildBeforeActionFallbackForm(["Alice"], "Alice", "action");
    const updateFields = vi.fn();
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => root.render(<PersonalAiCleanwalkPrefill form={form} updateFields={updateFields} enabled />));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(updateFields).toHaveBeenCalledWith({ plannedObjective: "nettoyage" });
    expect(host.textContent).toContain("10 mégots");
    expect(updateFields).toHaveBeenCalledTimes(1);
    await act(async () => { host.querySelector("button")!.click(); });
    expect(updateFields).toHaveBeenLastCalledWith({ shortDescription: expect.stringContaining("2 kg") });
    expect(updateFields.mock.calls.flat().every(value => !("wasteKg" in value) && !("cigaretteButtsCount" in value))).toBe(true);
  });
  it("does not fetch or expose an inaccessible report", async () => {
    history.replaceState(null, "", "/actions/new?aiBilan=00000000-0000-4000-8000-000000000001");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => root.render(<PersonalAiCleanwalkPrefill form={buildBeforeActionFallbackForm(["Alice"], "Alice", "action")} updateFields={vi.fn()} enabled />));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(host.querySelector('[role="status"]')).not.toBeNull();
    expect(host.querySelector("button")).toBeNull();
  });
});
