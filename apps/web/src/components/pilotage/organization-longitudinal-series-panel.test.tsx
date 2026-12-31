// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrganizationLongitudinalSeriesPanel } from "./organization-longitudinal-series-panel";

vi.mock("recharts", () => ({
  CartesianGrid: () => null,
  Line: () => null,
  LineChart: ({ children }: { children: React.ReactNode }) => <div data-testid="line-chart">{children}</div>,
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

const orgId = "00000000-0000-4000-8000-000000000001";
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("organization longitudinal series panel", () => {
  it("shows filtered series values, missing data, comparability alerts, and interpretation limits", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ longitudinalSeries: [{
      seriesKey: "organization-report-scope",
      collections: [{ id: "collection-1", date: "2026-03-01", measures: {
        massKg: { value: 4, status: "estimated" }, wasteCount: { value: null, status: "missing" },
        massPerKm: { value: null, status: "missing" }, categoryShares: {},
      }, comparisonToPrevious: null }],
      breaks: [], interpretationLimits: ["Aucune baisse des collectes ne prouve une baisse de la pollution présente."],
    }], comparison: {
      status: "unavailable",
      period: {
        current: { from: "2026-03-01", to: "2026-03-30", durationDays: 30 },
        previous: { from: "2026-01-30", to: "2026-02-28", durationDays: 30 },
      },
      scope: { current: {}, previous: {} }, interpretationLimits: ["Les variations entre périodes ne démontrent aucun lien causal."],
      metrics: {
        massDeclaredKg: {
          assessment: { status: "unavailable", reasons: ["coverage_insufficient"] },
          current: null, previous: null,
          coverage: { current: { known: 0, total: 1 }, previous: { known: 1, total: 1 } },
          provenance: { current: [], previous: ["declared"] },
        },
        butts: {
          assessment: { status: "unavailable", reasons: ["value_unavailable"] },
          current: null, previous: null,
          coverage: { current: { known: 0, total: 1 }, previous: { known: 1, total: 1 } },
          provenance: { current: [], previous: ["canonical_impact_projection"] },
        },
      },
    } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => root.render(<OrganizationLongitudinalSeriesPanel organizationId={orgId} locale="fr" />));
    expect(fetchMock).toHaveBeenCalled();
    expect(host.querySelector("[data-testid=line-chart]")).not.toBeNull();
    expect(host.textContent).toContain("Masse collectée (kg)");
    expect(host.textContent).toContain("4");
    expect(host.textContent).toContain("Sans référence");
    expect(host.textContent).toContain("Aucune baisse des collectes ne prouve");
    expect(host.textContent).toContain("Comparaison de périodes");
    expect(host.textContent).toContain("couverture incomplète");
  });

  it("distinguishes refused access from an empty authorized period", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 403 })));
    await act(async () => root.render(<OrganizationLongitudinalSeriesPanel organizationId={orgId} />));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Accès refusé");
    expect(host.textContent).not.toContain("Aucune collecte");
  });
});
