import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const swrState = vi.hoisted(() => ({ map: {} as Record<string, unknown>, actions: {} as Record<string, unknown> }));

vi.mock("@/components/ui/site-preferences-provider", () => ({
  useSitePreferences: () => ({ locale: "fr" }),
}));

vi.mock("swr", () => ({
  default: (key: unknown[]) => key[0] === "section-actors-map" ? swrState.map : swrState.actions,
}));

vi.mock("@/components/sections/rubriques/shared", () => ({
  SectionShell: ({
    children,
    title,
    subtitle,
  }: {
    children: React.ReactNode;
    title: React.ReactNode;
    subtitle: React.ReactNode;
  }) => React.createElement("section", null, title, subtitle, children),
}));

vi.mock("@/components/ui/cmm-feedback", () => ({
  CmmFeedback: ({ children, title }: { children: React.ReactNode; title?: React.ReactNode }) => React.createElement("div", null, title, children),
}));

vi.mock("@/components/ui/cmm-skeleton", () => ({
  CmmSkeleton: () => React.createElement("div"),
}));

vi.mock("@/components/ui/rubrique-card", () => ({
  RubriqueCard: ({ children }: { children: React.ReactNode }) =>
    React.createElement("article", null, children),
}));

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
  motion: {
    div: ({ children }: { children: React.ReactNode }) =>
      React.createElement("div", null, children),
    li: ({ children }: { children: React.ReactNode }) =>
      React.createElement("li", null, children),
  },
}));

vi.mock("lucide-react", () => ({
  Gauge: () => React.createElement("span"),
  ListChecks: () => React.createElement("span"),
  MapPin: () => React.createElement("span"),
  Target: () => React.createElement("span"),
  TrendingUp: () => React.createElement("span"),
  Users: () => React.createElement("span"),
}));

import { ActorsSection } from "./actors-section";

describe("ActorsSection data contract", () => {
  const action = { id: "action-1", created_at: "2026-04-01T10:00:00.000Z", actor_name: "Association observée", action_date: "2026-04-01", location_label: "Lyon 10e", latitude: 48.87, longitude: 2.36, waste_kg: 10, cigarette_butts: 100, volunteers_count: 3, duration_minutes: 60, notes: null, status: "approved", quality_score: 83, contract: { type: "action", location: { label: "Lyon 10e" }, geometry: { kind: "point", coordinates: [[2.36, 48.87]], geojson: null } } };
  const render = (map: Record<string, unknown>, actions: Record<string, unknown>) => {
    swrState.map = map;
    swrState.actions = actions;
    return renderToStaticMarkup(<ActorsSection />);
  };

  it("renders observed action activity without partner claims or prescriptions", () => {
    const markup = render({ data: { items: [{ record_type: "action", action_date: "2026-04-01", location_label: "Lyon 10e" }] }, isLoading: false }, { data: { items: [action], count: 1 }, isLoading: false });

    expect(markup).toContain("Activité des acteurs");
    expect(markup).toContain("Association observée");
    expect(markup).toContain("Qualité des actions");
    expect(markup).toContain("Acteurs observés dans les actions");
    expect(markup).not.toContain("Fiches Partenaires");
    expect(markup).not.toContain("Capacité");
    expect(markup).not.toContain("Prochaine Action");
    expect(markup).not.toContain("Prioritaire");
    expect(markup).not.toContain("Coordinateur terrain");
    expect(markup).toContain("83%");
  });

  it("distinguishes initial failure from an actual empty response", () => {
    expect(render({ error: new Error("offline"), isLoading: false }, { error: new Error("offline"), isLoading: false })).toContain("indisponibles");
    const empty = render({ data: { items: [] }, isLoading: false }, { data: { items: [], count: 0 }, isLoading: false });
    expect(empty).toContain("Aucune action sur cette période.");
    expect(empty).not.toContain("indisponibles");
  });

  it("reports initial loading without rendering an empty result", () => {
    const markup = render({ isLoading: true }, { isLoading: true });
    expect(markup).toContain("Chargement de l’activité");
    expect(markup).not.toContain("Aucune action sur cette période.");
    expect(markup).not.toContain("Aucun acteur nommé");
  });

  it("shows stale, partial and truncated states", () => {
    const markup = render({ data: { items: [], isTruncated: true, partialSource: true, sourceHealth: { partial: true } }, error: new Error("offline") }, { data: { items: [action], count: 200, isTruncated: true, partialSource: true }, error: new Error("offline") });
    expect(markup).toContain("Données périmées");
    expect(markup).toContain("Sources partielles");
    expect(markup).toContain("Résultats tronqués");
  });

  it("keeps canonical quality unavailable when the API did not provide it", () => {
    const noQuality = { ...action, quality_score: undefined };
    const markup = render({ data: { items: [] } }, { data: { items: [noQuality], count: 1 } });
    expect(markup).toContain("Indisponible");
    expect(markup).not.toContain("0%");
  });

  it("excludes non-action map records and future dates", () => {
    const markup = render({ data: { items: [
      { record_type: "spot", action_date: "2026-04-01", location_label: "Lyon 10e" },
      { record_type: "action", action_date: "2999-04-01", location_label: "Lyon 11e" },
    ] } }, { data: { items: [action], count: 1 } });
    expect(markup).not.toContain("Lyon 10e");
    expect(markup).not.toContain("Lyon 11e");
  });
});
