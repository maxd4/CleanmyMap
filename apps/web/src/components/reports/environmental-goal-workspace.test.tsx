/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoalBalance } from "./environmental-goal-workspace";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const id = "00000000-0000-4000-8000-000000000001";
const data = {
  goals: [{ id, version: 1, title: "Plan", targets: { wasteKg: 5405000000, butts: 216000, personHours: null, carbonKg: 6740 },
    source: { kind: "declaration", id, version: null }, methodology: {}, published: false,
    progress: { wasteKg: 0, butts: 0 }, allocations: [], events: [] }],
  sources: [{ metric: "wasteKg", quantity: 60000000 }, { metric: "butts", quantity: null }], legacy: [],
};
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("environmental goal balance", () => {
  it("requires confirmation before allocating and keeps unknown quantities unavailable", async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      new Response(JSON.stringify(init?.method === "POST" ? { ok: true } : data)));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => { root.render(<GoalBalance scope={{ kind: "personal" }} locale="fr" />); });
    await act(async () => { await Promise.resolve(); });
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons.find(b => b.textContent?.includes("Mobiliser tout"))?.disabled).toBe(false);
    expect(buttons.filter(b => b.textContent?.includes("Mobiliser tout"))[1]?.disabled).toBe(true);
    const reason = host.querySelector<HTMLInputElement>('input[maxlength="500"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(reason, "Collecte validée");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { buttons.find(b => b.textContent?.includes("Mobiliser tout"))!.click(); });
    expect(host.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Confirmer")!.click(); });
    const writes = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(writes).toHaveLength(1);
    expect(JSON.parse(String(writes[0][1]?.body))).toMatchObject({
      operation: "mobilize", scope: { kind: "personal" },
      command: { operation: "allocate", goalId: id, metric: "wasteKg", quantity: "all", reason: "Collecte validée" },
    });
  });

  it("allows mobilizing known quantities while surfacing unknown actions", async () => {
    const partialData = {
      ...data,
      sources: [
        { metric: "wasteKg", quantity: 60000000 },
        { metric: "wasteKg", quantity: null },
        { metric: "butts", quantity: null },
      ],
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(partialData)));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => { root.render(<GoalBalance scope={{ kind: "personal" }} locale="fr" />); });
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).toContain("60 (hors 1 action(s) inconnue(s))");
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons.find(b => b.textContent?.includes("Mobiliser tout"))?.disabled).toBe(false);
    expect(buttons.filter(b => b.textContent?.includes("Mobiliser tout"))[1]?.disabled).toBe(true);
  });
});
