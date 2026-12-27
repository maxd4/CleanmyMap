import { renderToStaticMarkup } from "react-dom/server";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import type { RouteResponse } from "@/lib/route/route-response-contract";
import { RoutePdfExport } from "./route-pdf-export";

const stop = { id: "stop-1", label: "Parc", latitude: 48.85, longitude: 2.35 };

const multiRouteData = {
  stops: [stop],
  groupRoutes: [{ groupIndex: 1, stops: [stop] }, { groupIndex: 2, stops: [stop] }],
} as unknown as RouteResponse;

const singleRouteData = {
  stops: [stop],
  groupRoutes: [{ groupIndex: 1, stops: [stop] }],
} as unknown as RouteResponse;

const emptyRouteData = {
  stops: [],
  groupRoutes: [{ groupIndex: 1, stops: [], plannedWaypoints: [] }],
} as unknown as RouteResponse;

describe("RoutePdfExport", () => {
  it("warns before a color export when several loops may be printed in black and white", () => {
    const markup = renderToStaticMarkup(
      <RoutePdfExport
        data={multiRouteData}
        displayMode="colors"
        onUsePatterns={() => undefined}
      />,
    );

    expect(markup).toContain("Imprimer / exporter en PDF");
    expect(markup).toContain(
      "A4 paysage · traits et motifs différencient les groupes",
    );
    expect(markup).toContain("Vous prévoyez une impression en noir et blanc ?");
    expect(markup).toContain("Utiliser des formes différentes");
  });

  it("keeps the monochrome warning absent for a single group or pattern mode", () => {
    const singleMarkup = renderToStaticMarkup(
      <RoutePdfExport
        data={singleRouteData}
        displayMode="colors"
        onUsePatterns={() => undefined}
      />,
    );
    const patternMarkup = renderToStaticMarkup(
      <RoutePdfExport
        data={multiRouteData}
        displayMode="patterns"
        onUsePatterns={() => undefined}
      />,
    );

    expect(singleMarkup).not.toContain("Vous prévoyez une impression en noir et blanc ?");
    expect(patternMarkup).not.toContain("Vous prévoyez une impression en noir et blanc ?");
  });

  it("hands the pattern choice to the existing callback", () => {
    const onUsePatterns = vi.fn();
    let tree: ReturnType<typeof create> | undefined;
    act(() => {
      tree = create(<RoutePdfExport data={multiRouteData} displayMode="colors" onUsePatterns={onUsePatterns} />);
    });
    const usePatterns = tree!.root.findAllByType("button").find((button) =>
      button.children.join("").includes("Utiliser des formes différentes"),
    );

    expect(usePatterns).toBeDefined();
    act(() => usePatterns!.props.onClick());
    expect(onUsePatterns).toHaveBeenCalledOnce();
    act(() => tree?.unmount());
  });

  it("disables export and explains an empty route", () => {
    const markup = renderToStaticMarkup(
      <RoutePdfExport data={emptyRouteData} displayMode="patterns" onUsePatterns={() => undefined} />,
    );

    expect(markup).toContain("Aucune étape disponible à exporter.");
    expect(markup).toContain('disabled=""');
  });
});
