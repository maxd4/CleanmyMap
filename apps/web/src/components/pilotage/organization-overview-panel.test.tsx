// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizationWorkspace } from "@/lib/organizations/contracts";
import { OrganizationOverviewPanel } from "./organization-overview-panel";

const orgId = "00000000-0000-4000-8000-000000000001";
const siteId = "00000000-0000-4000-8000-000000000011";
const actionId = "00000000-0000-4000-8000-000000000021";
const base: OrganizationWorkspace = {
  id: orgId, name: "Alpha", role: "owner", site_id: null, members: [],
  sites: [{ id: siteId, name: "Nord", archived_at: null }], actions: [
    { id: actionId, title: "Demain", action_date: "2099-01-01", action_phase: "pre_action", status: "approved", site_id: siteId, can_manage: true },
  ], actions_has_more: false, collections_available: true, link_candidates: [], candidates_has_more: false,
  campaigns: [{ id: "00000000-0000-4000-8000-000000000031", title: "Campagne", starts_on: "2026-01-01", ends_on: "2026-12-31", target_actions: 2, state: "active", completed_actions: 1, actions: [], actions_has_more: false }],
};
let root: Root;
let host: HTMLDivElement;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("organization overview", () => {
  it("loads canonical report projections only while active and presents shortcuts and progress accessibly", async () => {
    const fetchMock = vi.fn(async (...args: Parameters<typeof fetch>) => {
      expect(args[1]?.cache).toBe("no-store");
      return new Response(JSON.stringify({
        actions: 1,
        massDeclaredKg: { value: 4, known: 1, total: 1, coverage: 1 },
        participationsCumulative: { value: 3 },
        annual: { "2026": { actions: 1 } },
        provenance: { massDeclaredKg: { counts: { measured: 1 } } },
      }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const onOpen = vi.fn();
    await act(async () => root.render(<OrganizationOverviewPanel active locale="fr" organizationId={orgId} workspace={base} onOpen={onOpen} />));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const request = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(request.scope).toMatchObject({ organizationId: orgId, siteId: null, campaignId: null });
    expect(request.scope.from).toMatch(/^\d{4}-01-01$/);
    expect(host.textContent).toContain("Demain");
    expect(host.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("50");
    expect(host.textContent).toContain("Participations cumulées (pas des personnes uniques)");
    expect(host.textContent).toContain("Tableau de bord RSE");
    expect(host.textContent).toContain("Couverture: 100% · 1/1");
    expect(host.textContent).toContain("massDeclaredKg: measured (1)");
    expect(host.textContent).toContain("Collectes terminées par année");
    expect(host.textContent).toContain("2026");
    await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Suivre campagnes et soutien")?.click());
    expect(onOpen).toHaveBeenCalledWith("campaigns");
    const dates = [...host.querySelectorAll<HTMLInputElement>('input[type="date"]')];
    expect(dates).toHaveLength(2);
    await act(async () => {
      const endInput = dates[1];
      if (!endInput) throw Error("end date missing");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(endInput, "2026-06-30");
      endInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const latestRequest = JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body)) as { scope: { to: string } };
    expect(latestRequest.scope.to).toBe("2026-06-30");
  });

  it("does not request private reports while the overview is inactive and shows a safe failure", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(<OrganizationOverviewPanel active={false} locale="en" organizationId={orgId} workspace={base} onOpen={() => undefined} />));
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => root.render(<OrganizationOverviewPanel active locale="en" organizationId={orgId} workspace={base} onOpen={() => undefined} />));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Organization results are unavailable.");
  });
});

  it("shows empty states, unknown values, no-target campaigns, and hides site comparison from members", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      actions: 0,
      annual: {},
      massDeclaredKg: null,
      participationsCumulative: { value: null },
      butts: { value: null, known: 0, total: 0, coverage: null },
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const workspace: OrganizationWorkspace = {
      ...base, role: "member", actions: [], sites: [{ id: siteId, name: "Nord", archived_at: null }],
      campaigns: [{ ...base.campaigns[0]!, target_actions: null, completed_actions: 2 }],
    };
    await act(async () => root.render(<OrganizationOverviewPanel active locale="fr" organizationId={orgId} workspace={workspace} onOpen={() => undefined} />));
    expect(host.textContent).toContain("Aucune prochaine collecte sur cette page.");
    expect(host.textContent).toContain("Aucune collecte terminée admissible sur cette période.");
    expect(host.textContent).toContain("Inconnu");
    expect(host.textContent).toContain("Mégots");
    expect(host.textContent).not.toContain("Mégots0");
    expect(host.querySelector('[role="progressbar"]')).toBeNull();
    expect(host.querySelector("select")).toBeNull();
    expect(host.textContent).toContain("2 collectes terminées admissibles");
  });

  it("compares an explicitly selected active site and renders both sides of the comparison", async () => {
    const otherSite = "00000000-0000-4000-8000-000000000012";
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const request = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({
        actions: 2, massDeclaredKg: { value: 1.5 }, participationsCumulative: { value: 4 }, annual: { "2025": { actions: 2 } },
        ...(request.comparisonScope ? { comparison: { actions: 1, massDeclaredKg: { value: 3 }, participationsCumulative: { value: 5 } } } : {}),
      }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const workspace: OrganizationWorkspace = { ...base, site_id: siteId, sites: [
      { id: siteId, name: "Nord", archived_at: null }, { id: otherSite, name: "Sud", archived_at: null },
      { id: "00000000-0000-4000-8000-000000000013", name: "Archivé", archived_at: "2026-01-01" },
    ] };
    await act(async () => root.render(<OrganizationOverviewPanel active locale="en" organizationId={orgId} workspace={workspace} onOpen={() => undefined} />));
    const select = host.querySelector("select");
    expect(select?.querySelectorAll("option")).toHaveLength(2);
    await act(async () => { (select as HTMLSelectElement).value = otherSite; select?.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)).comparisonScope.siteId).toBe(otherSite);
    const rows = [...host.querySelectorAll("tbody tr")];
    expect(rows.map(row => row.textContent)).toEqual(["20252", "Nord241.5", "Sud153"]);
    expect(host.textContent).toContain("Annual completed collections");
  });

  it("treats a successful but malformed report projection as unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ actions: "invalid" }), { status: 200 })));
    await act(async () => root.render(<OrganizationOverviewPanel active locale="en" organizationId={orgId} workspace={base} onOpen={() => undefined} />));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Organization results are unavailable.");
  });
