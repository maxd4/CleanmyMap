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
  const action = { id: "action-1", created_at: "2026-04-01T10:00:00.000Z", actor_name: "Association observée", action_date: "2026-04-01", location_label: "Lyon 10e", latitude: 48.87, longitude: 2.36, waste_kg: 10, cigarette_butts: 100, volunteers_count: 3, duration_minutes: 60, notes: null, status: "approved", quality_score: 83, contract: { type: "action", location: { label: "Lyon 10e" }, geometry: { kind: "point", coordinates: [[2.36, 48.87]], geojson: null }, metadata: { actionPhase: "post_action_complete" } } };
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

  it("does not report no activity when empty data is partial or truncated", () => {
    const incompleteStates = [
      { partialSource: true },
      { sourceHealth: { partial: true } },
      { isTruncated: true },
    ];
    for (const state of incompleteStates) {
      const markup = render(
        { data: { items: [], ...state }, isLoading: false },
        { data: { items: [], count: 0, ...state }, isLoading: false },
      );
      expect(markup).toContain("Aucune action exploitable dans cet échantillon incomplet.");
      expect(markup).toContain("Aucun acteur exploitable dans cet échantillon incomplet.");
      expect(markup).not.toContain("Aucune action sur cette période.");
      expect(markup).not.toContain("Aucun acteur nommé n'est encore présent");
    }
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

  it("counts only completed actions and excludes same-day and past pre-actions", () => {
    const startsLaterToday = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const preAction = (id: string, date: string) => ({
      ...action,
      id,
      actor_name: `Pré-action ${id}`,
      action_date: date,
      location_label: id === "same-day" ? "Lyon 11e" : "Lyon 12e",
      contract: {
        ...action.contract,
        metadata: { actionPhase: "pre_action" },
        dates: { observedAt: date, eventStartAt: id === "same-day" ? startsLaterToday : null },
      },
    });
    const markup = render({ data: { items: [
      { record_type: "spot", action_date: "2026-04-01", location_label: "Lyon 13e" },
      { record_type: "action", status: "approved", action_date: "2026-04-01", location_label: "Lyon 14e", contract: { type: "action", location: { label: "Lyon 14e" }, geometry: { kind: "point", coordinates: [[2.36, 48.87]], geojson: null }, metadata: { actionPhase: "pre_action" } } },
      { record_type: "action", ...action, location_label: "Lyon 10e" },
    ] } }, { data: { items: [action, preAction("same-day", new Date().toISOString().slice(0, 10)), preAction("past", "2020-01-01")], count: 3 } });
    expect(markup).toContain("10e");
    expect(markup).not.toContain("11e");
    expect(markup).not.toContain("12e");
    expect(markup).not.toContain("13e");
    expect(markup).not.toContain("14e");
    expect(markup).not.toContain("Pré-action same-day");
    expect(markup).not.toContain("Pré-action past");
  });
});
