/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoalAdoption, GoalBalance } from "./environmental-goal-workspace";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const id = "00000000-0000-4000-8000-000000000001";
const data = {
  goals: [{ id, version: 1, title: "Plan", targets: { wasteKg: 5405000000, butts: 216000, personHours: null, carbonKg: 6740 },
    source: { kind: "declaration", id, version: null }, methodology: {}, published: false,
    progress: { wasteKg: 0, butts: 0 }, allocations: [], events: [] }],
  sources: [{ state: "active", metric: "wasteKg", quantity: 60000000 }, { state: "active", metric: "butts", quantity: null }], legacy: [],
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
  it("opens scoped contributions and displays conventional progress and unavailable projections", async () => {
    const org = "00000000-0000-4000-8000-000000000002";
    const fetch = vi.fn(async (url: string) => url.includes("view=contributions") ? Response.json({ contributions: [] })
      : Response.json({ ...data, goals: [{ ...data.goals[0], footprintProjectionStatus: "available",
        footprintProgress: { carbon: { target: 50, collection: 0, funding: 10, remaining: 40, surplus: 0 },
          conditional: { carbonKg: 3, waterLiters: 0 }, payments: { EUR: 5, USD: 0 }, water: null, budgets: [] } }] }));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<GoalBalance scope={{ kind: "organization", id: org }} locale="en" />); });
    expect(host.textContent).toContain("Conventional funding");
    const details = [...host.querySelectorAll("details")].find(node => node.textContent?.includes("Record and manage contributions"))!;
    await act(async () => { details.open = true; details.dispatchEvent(new Event("toggle")); });
    expect(fetch.mock.calls.some(([url]) => url.includes("view=contributions") && url.includes(org))).toBe(true);
    expect(host.textContent).toContain("Environmental contributions");
    await act(async () => { details.open = false; details.dispatchEvent(new Event("toggle")); });
    expect(host.textContent).not.toContain("I made a contribution");
  });
  it("uses the entered quantity for a partial allocation and cancels its confirmation", async () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => Response.json(data));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<GoalBalance scope={{ kind: "personal" }} locale="en" />); });
    const quantity = host.querySelector<HTMLInputElement>('input[type="number"]')!;
    const reason = host.querySelector<HTMLInputElement>('input[maxlength="500"]')!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(quantity, "2"); quantity.dispatchEvent(new Event("input", { bubbles: true }));
      set.call(reason, "Partial collection"); reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Allocate contribution")!.click(); });
    expect(host.querySelector('[role="alertdialog"]')).not.toBeNull();
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Cancel")!.click(); });
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(fetch.mock.calls.every(([, init]) => init?.method !== "POST")).toBe(true);
  });
  it("loads scientific revisions when revising a personal plan", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ items: [
      { id, methodology_version: "method-1", factor_version: "factor-1" },
    ] })));
    await act(async () => { root.render(<GoalAdoption scope={{ kind: "personal" }} locale="en"
      source={{ kind: "declaration", id, version: null }} revision={{ id, version: 1, title: "Plan" }} />); });
    const details = host.querySelector("details")!;
    await act(async () => { details.open = true; details.dispatchEvent(new Event("toggle")); });
    expect(host.textContent).toContain("method-1");
    const select = host.querySelector("select")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, id);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(select.value).toBe(id);
  });
  it("renders only the supplied estimated allocation breakdown", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...data, goals: [{ ...data.goals[0],
      allocations: [{ id, metric: "wasteKg", quantity: 2_000_000, massBreakdown: { "material:glass": 2_000_000 } }] }] })));
    await act(async () => { root.render(<GoalBalance scope={{ kind: "personal" }} locale="en" />); });
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).toContain("Estimated allocation breakdown");
    expect(host.textContent).toContain("glass · 2 kg");
  });

  it("keeps a successful allocation visible when its optional breakdown is unavailable", async () => {
    const updated = { ...data, availableMasses: null, massProjectionStatus: "unavailable", goals: [{ ...data.goals[0],
      progress: { wasteKg: 20_000_000, butts: 0 }, allocations: [{ id, metric: "wasteKg", quantity: 20_000_000, massBreakdown: null }] }] };
    let committed = false;
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") { committed = true; return Response.json(updated); }
      return Response.json(committed ? updated : data);
    });
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<GoalBalance scope={{ kind: "personal" }} locale="fr" />); });
    await act(async () => { await Promise.resolve(); });
    const reason = host.querySelector<HTMLInputElement>('input[maxlength="500"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(reason, "Reviewed");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent?.includes("Mobiliser tout"))!.click(); });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Confirmer")!.click(); });
    await act(async () => { await Promise.resolve(); });
    expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).toContain("Ventilation estimée de l’affectationNA");
    expect(host.textContent).toContain("Révoquer");
  });

  it("shows footprint budgets and permits voluntary allocation of known physical balances", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...data, goals: [{
      ...data.goals[0], targets: { contract: "ai-environmental-goal-v2", scope: "operational", carbonKg: 50, waterLiters: null },
      footprintProgress: { carbon: { target: 50, collection: 10, funding: 5, remaining: 35, surplus: 0 },
        water: null, budgets: [{ id: "project-a", currency: "EUR", amount: 0.98 }, { id: "project-b", currency: "USD", amount: null }] },
    }] })));
    await act(async () => { root.render(<GoalBalance scope={{ kind: "personal" }} locale="en" />); });
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).toContain("35 kg");
    expect(host.textContent).toContain("project-a");
    expect(host.textContent).toContain("project-b");
    expect(host.textContent).toContain("NA");
    const allocate = [...host.querySelectorAll("button")].filter(b => b.textContent?.includes("Allocate entire balance"));
    expect(allocate.map(b => b.disabled)).toEqual([false, true]);
    expect(host.textContent).toContain("Collection quantities are forecast scenarios");
  });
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
        { state: "active", metric: "wasteKg", quantity: 60000000 },
        { state: "active", metric: "wasteKg", quantity: null },
        { state: "active", metric: "butts", quantity: null },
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

  it("does not offer historical ineligible quantities as available or unknown", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...data, sources: [
      { metric: "wasteKg", quantity: 0, state: "ineligible" },
      { metric: "butts", quantity: null, state: "active" },
    ] })));
    await act(async () => { root.render(<GoalBalance scope={{ kind: "personal" }} locale="fr" />); });
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).toContain("Solde mobilisable NA");
    expect(host.textContent?.match(/action\(s\) inconnue\(s\)/g)).toHaveLength(1);
    expect([...host.querySelectorAll("button")].filter(b => b.textContent?.includes("Mobiliser tout")).every(b => b.disabled)).toBe(true);
  });

  it("confirms a bounded revocation and preserves the allocation identity", async () => {
    const allocationId = "00000000-0000-4000-8000-000000000002";
    const allocated = { ...data, goals: [{ ...data.goals[0], progress: { wasteKg: 20_000_000, butts: 0 },
      allocations: [{ id: allocationId, metric: "wasteKg", quantity: 20_000_000 }] }] };
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => Response.json(init?.method === "POST" ? { ok: true } : allocated));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<GoalBalance scope={{ kind: "personal" }} locale="fr" />); });
    await act(async () => { await Promise.resolve(); });
    const reason = host.querySelector<HTMLInputElement>('input[maxlength="500"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(reason, "Correction");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent?.includes("Révoquer"))!.click(); });
    expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Confirmer")!.click(); });
    const write = fetch.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(write?.[1]?.body))).toMatchObject({ command: {
      operation: "revoke", goalId: id, allocationId, metric: "wasteKg", quantity: 20_000_000, reason: "Correction",
    } });
  });

  it("reuses the adoption request id after a failed response", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({}, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ id }));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<GoalAdoption scope={{ kind: "personal" }} locale="en"
      source={{ kind: "declaration", id, version: null }} revision={{ id, version: 1, title: "Plan" }} />); });
    const reason = host.querySelector<HTMLInputElement>('input[maxlength="500"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(reason, "Updated evidence");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
      const select = host.querySelector("select")!;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "operational");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const submit = async () => { await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }); };
    await submit();
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    await submit();
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Goal created");
    const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
    expect(bodies[0].requestId).toBe(bodies[1].requestId);
  });

  it("publishes organization aggregates and reports a refused publication", async () => {
    const org = "00000000-0000-4000-8000-000000000003";
    const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? Response.json({}, { status: 403 }) : Response.json(data));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<GoalBalance scope={{ kind: "organization", id: org }} locale="en" />); });
    await act(async () => { await Promise.resolve(); });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Publish goal aggregates")!.click(); });
    expect(fetch.mock.calls[0][0]).toContain("organizationId=" + org);
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({ operation: "publication", goalId: id, version: 1 });
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
  });

  it("requires a reason to resolve historical ownership and sends the selected organization", async () => {
    const org = "00000000-0000-4000-8000-000000000003";
    const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
      Response.json(init?.method === "POST" ? { ok: true } : { goals: [], sources: [], legacy: [{ id, organizations: [org] }] }));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<GoalBalance scope={{ kind: "personal" }} locale="en" />); });
    await act(async () => { await Promise.resolve(); });
    const button = () => [...host.querySelectorAll("button")].find(b => b.textContent?.includes(org))!;
    await act(async () => { button().click(); });
    expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
    const reason = host.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(reason, "Ownership reviewed");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { button().click(); });
    const write = fetch.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(write?.[1]?.body))).toEqual({
      operation: "resolve_legacy", declarationId: id, organizationId: org, reason: "Ownership reviewed",
    });
  });

  it("rejects malformed balance responses and allows cancelling a pending allocation", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ ...data, sources: [{ metric: "butts", quantity: 0 }] }))
      .mockResolvedValueOnce(Response.json(data));
    vi.stubGlobal("fetch", fetch);
    await act(async () => { root.render(<GoalBalance scope={{ kind: "personal" }} locale="en" />); });
    await act(async () => { await Promise.resolve(); });
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    await act(async () => { window.dispatchEvent(new Event("environmental-goals-updated")); });
    await act(async () => { await Promise.resolve(); });
    const reason = host.querySelector<HTMLInputElement>('input[maxlength="500"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(reason, "Reviewed");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Allocate entire balance")!.click(); });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Cancel")!.click(); });
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  });
});
