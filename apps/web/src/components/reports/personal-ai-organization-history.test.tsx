/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonalAiOrganizationHistory } from "./personal-ai-organization-history";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const org = "00000000-0000-4000-8000-000000000001";
const declaration = "00000000-0000-4000-8000-000000000002";
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

describe("organization AI history", () => {
  it("renders only the authorized aggregate and allows the author to return a share to personal scope", async () => {
    window.history.replaceState(null, "", "/?aiOrganization=" + org);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return Response.json({ changed: true });
      if (url.includes("mine=1")) return Response.json({ shares: [{ declaration_id: declaration, organization_id: org }] });
      if (url.includes("organization=")) return Response.json({ footprint: {
        status: "DERIVED", carbonKg: 12, waterLiters: null, periodStart: "2026-01-01", periodEnd: "2026-02-01",
      } });
      return Response.json({ organizations: [{ id: org, name: "Entreprise", canManage: true }] });
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => { root.render(<PersonalAiOrganizationHistory isFrench />); });
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).toContain("12 kg CO₂e");
    expect(host.textContent).toContain("NA L");
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Réaffecter")!.click(); });
    const select = host.querySelector<HTMLSelectElement>("form select")!;
    const reason = host.querySelector<HTMLInputElement>("form input")!;
    await act(async () => {
      select.value = "personal";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(reason, "Correction");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    const write = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(JSON.parse(String(write?.[1]?.body))).toEqual({
      declarationId: declaration, expectedOrganizationId: org, organizationId: null, reason: "Correction",
    });
    expect(host.textContent).not.toContain("12 kg CO₂e");
  });

  it("surfaces denied aggregate access without displaying individual data", async () => {
    window.history.replaceState(null, "", "/?aiOrganization=" + org);
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("organization=")
      ? new Response(null, { status: 403 })
      : Response.json(url.includes("mine=1") ? { shares: [] } : { organizations: [] })));
    await act(async () => { root.render(<PersonalAiOrganizationHistory isFrench={false} />); });
    await act(async () => { await Promise.resolve(); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Report access unavailable");
    expect(host.textContent).not.toContain("Aggregate footprint");
  });

  it("revokes a share without retaining its aggregate and reports failed revocation", async () => {
    window.history.replaceState(null, "", "/?aiOrganization=" + org);
    let fail = true;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") return fail ? new Response(null, { status: 403 }) : Response.json({ revoked: true });
      if (url.includes("mine=1")) return Response.json({ shares: [{ declaration_id: declaration, organization_id: org }] });
      if (url.includes("organization=")) return Response.json({ footprint: {
        status: "DERIVED", carbonKg: 12, waterLiters: 2, periodStart: null, periodEnd: null,
      } });
      return Response.json({ organizations: [{ id: org, name: "Company", canManage: true }] });
    });
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => { root.render(<PersonalAiOrganizationHistory isFrench={false} />); });
    await act(async () => { await Promise.resolve(); });
    const revoke = () => [...host.querySelectorAll("button")].find(b => b.textContent === "Revoke share")!.click();
    await act(async () => { revoke(); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Revocation unavailable");
    fail = false;
    await act(async () => { revoke(); });
    expect(host.textContent).not.toContain("12 kg CO₂e");
    expect(host.textContent).not.toContain("Revoke share");
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(2);
  });

  it("keeps the share when reassignment fails and permits cancelling the form", async () => {
    window.history.replaceState(null, "", "/?aiOrganization=" + org);
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") return new Response(null, { status: 409 });
      if (url.includes("mine=1")) return Response.json({ shares: [{ declaration_id: declaration, organization_id: org }] });
      if (url.includes("organization=")) return Response.json({ footprint: {
        status: "UNAVAILABLE", carbonKg: null, waterLiters: null, periodStart: null, periodEnd: null,
      } });
      return Response.json({ organizations: [{ id: org, name: "Company", canManage: true }] });
    }));
    await act(async () => { root.render(<PersonalAiOrganizationHistory isFrench={false} />); });
    await act(async () => { await Promise.resolve(); });
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Reassign")!.click(); });
    const select = host.querySelector<HTMLSelectElement>("form select")!;
    const reason = host.querySelector<HTMLInputElement>("form input")!;
    await act(async () => {
      select.value = "personal"; select.dispatchEvent(new Event("change", { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(reason, "Correction");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Reassignment refused");
    await act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === "Cancel")!.click(); });
    expect(host.querySelector("form")).toBeNull();
    expect(host.textContent).toContain("Revoke share");
  });
});
