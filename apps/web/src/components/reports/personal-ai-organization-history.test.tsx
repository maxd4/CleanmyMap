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
  it("drops a previously authorized result on revalidation and rejects late responses after reopening", async () => {
    window.history.replaceState(null, "", "/?aiOrganization=" + org);
    let resolveOld: (response: Response) => void = () => { throw new Error("Missing request"); };
    const old = new Promise<Response>(resolve => { resolveOld = resolve; });
    let reads = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("organization=")) {
        reads++;
        if (reads === 1) return Response.json({ footprint: { status: "DERIVED", carbonKg: 12, waterLiters: 1, periodStart: null, periodEnd: null } });
        if (reads === 2) return old;
        return new Response(null, { status: 403 });
      }
      return Response.json(url.includes("mine=1") ? { shares: [] } : { organizations: [{ id: org, name: "Company", canManage: true }] });
    }));
    await act(async () => { root.render(<PersonalAiOrganizationHistory isFrench={false} />); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(host.textContent).toContain("12 kg CO₂e");
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(host.textContent).not.toContain("12 kg CO₂e");
    const details = host.querySelector("details")!;
    await act(async () => { details.open = false; details.dispatchEvent(new Event("toggle")); });
    await act(async () => { details.open = true; details.dispatchEvent(new Event("toggle")); });
    await act(async () => { resolveOld(Response.json({ footprint: { status: "DERIVED", carbonKg: 99, waterLiters: 1, periodStart: null, periodEnd: null } })); });
    expect(host.textContent).not.toContain("99 kg CO₂e");
    expect(host.textContent).not.toContain("12 kg CO₂e");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Report access unavailable");
  });

  it("does not restore a previous organization or account response after a scope switch", async () => {
    const second = "00000000-0000-4000-8000-000000000003";
    let finish: (response: Response) => void = () => { throw new Error("Missing request"); };
    const delayed = new Promise<Response>(resolve => { finish = resolve; });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("organization=" + org)) return delayed;
      if (url.includes("organization=")) return new Response(null, { status: 403 });
      return Response.json(url.includes("mine=1") ? { shares: [] } : { organizations: [
        { id: org, name: "A", canManage: true }, { id: second, name: "B", canManage: true },
      ] });
    }));
    await act(async () => { root.render(<PersonalAiOrganizationHistory key="account-a" isFrench={false} />); });
    const details = host.querySelector("details")!;
    await act(async () => { details.open = true; details.dispatchEvent(new Event("toggle")); });
    const select = host.querySelector("select")!;
    await act(async () => { select.value = org; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => { select.value = second; select.dispatchEvent(new Event("change", { bubbles: true })); });
    await act(async () => { root.render(<PersonalAiOrganizationHistory key="account-b" isFrench={false} />); });
    await act(async () => { finish(Response.json({ footprint: { status: "DERIVED", carbonKg: 99, waterLiters: null, periodStart: null, periodEnd: null } })); });
    expect(host.textContent).not.toContain("99 kg CO₂e");
    expect(host.querySelector("select")).toBeNull();
  });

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
    let revoked = false;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        if (fail) return new Response(null, { status: 403 });
        revoked = true;
        return Response.json({ revoked: true });
      }
      if (url.includes("mine=1")) return Response.json({ shares: revoked ? [] : [{ declaration_id: declaration, organization_id: org }] });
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
