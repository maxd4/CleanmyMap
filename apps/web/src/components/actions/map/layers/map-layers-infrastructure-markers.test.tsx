import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ActionMapItem } from "@/lib/actions/types";
import { DEFAULT_VISIBLE_CATEGORIES } from "@/components/actions/map-marker-categories";

vi.mock("react-leaflet", () => ({
  Marker: ({ children, position, icon, interactive }: {
    children?: React.ReactNode;
    position?: [number, number];
    icon?: { html?: string };
    interactive?: boolean;
  }) => (
    <div
      data-testid="infrastructure-marker"
      data-position={position?.join(",")}
      data-icon={icon?.html}
      data-interactive={interactive}
    >
      {children}
    </div>
  ),
  Popup: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("leaflet", () => ({ divIcon: (options: unknown) => options }));
vi.mock("../scores/action-pollution-score-references-context", () => ({
  useActionPollutionScoreReferences: () => ({
    references: {
      global: {
        wastePerVolunteer: 20,
        buttsPerVolunteer: 400,
        wasteSourceCount: 1,
        buttsSourceCount: 1,
      },
    },
  }),
}));

import { InfrastructureMarkers } from "./map-layers-infrastructure-markers";

function buildAction(partial: Partial<ActionMapItem> = {}): ActionMapItem {
  return {
    id: "action-1",
    action_date: "2026-06-01",
    location_label: "Quai de test",
    latitude: 48.8566,
    longitude: 2.3522,
    waste_kg: null,
    cigarette_butts: null,
    status: "approved",
    ...partial,
  };
}

describe("InfrastructureMarkers", () => {
  it("stays off by default and ignores unavailable collection values", () => {
    const markup = renderToStaticMarkup(
      <InfrastructureMarkers items={[buildAction({ waste_kg: 20 })]} />,
    );

    expect(markup).toBe("");
  });

  it("shows only the enabled estimated-need subcategory and preserves missing values", () => {
    const bin = buildAction({ id: "bin-need", waste_kg: 20, cigarette_butts: null });
    const ashtray = buildAction({ id: "ashtray-need", waste_kg: null, cigarette_butts: 400 });
    const markup = renderToStaticMarkup(
      <InfrastructureMarkers
        items={[bin, ashtray]}
        visible
        selectedActionId="bin-need"
        visibleCategories={{ ...DEFAULT_VISIBLE_CATEGORIES, ashtray: false }}
      />,
    );

    expect(markup.match(/data-testid="infrastructure-marker"/g)).toHaveLength(1);
    expect(markup).toContain('data-position="48.8566,2.3522"');
    expect(markup).toContain("Besoin estimé");
    expect(markup).toContain("Bac estimé");
    expect(markup).toContain("Indisponible");
    expect(markup).not.toContain("0 collectés");
    expect(markup).not.toContain("Cendrier estimé");
    expect(markup).toContain("cmm-infrastructure-marker__inner--selected");
    expect(markup).toContain("ne confirme ni la présence ni l’absence d’un équipement recensé");
  });
});
